"""Tests for the transcriber's job API, without the model: it is faked."""

import json
import threading
import time
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from unittest import mock

import numpy as np

import app


def fake(samples, instruments, progress):
    progress(0.5)
    if instruments == ["voice"]:
        raise RuntimeError("kaputt")
    return [{"start": 0.1, "duration": 0.4, "midi": 60, "instrument": "acoustic_guitar"}], {
        "bpm": 120.0, "beatsPerBar": 4, "firstDownbeat": 0.1, "beats": [0.1, 0.6]}


class Batch(unittest.TestCase):
    def test_pieces_at_once(self):
        for value, size in (("", 8), ("1", 1), ("0", 1), ("99", 32), ("viele", 8)):
            with mock.patch.dict("os.environ", {"MUSCRIPTOR_BATCH": value}):
                self.assertEqual(app.batch(), size)


class AccessCode(unittest.TestCase):
    def test_who_may_send_recordings(self):
        for env, sent, status in (
            ({}, None, None),  # one's own computer
            ({"SPACE_ID": "a/b"}, None, 403),  # a Space nobody has locked
            ({"SPACE_ID": "a/b", "ACCESS_CODE": "Grüße 7"}, "Gr%C3%BC%C3%9Fe%207", None),
            ({"ACCESS_CODE": "geheim"}, "falsch", 401),
            ({"ACCESS_CODE": "geheim"}, None, 401),
        ):
            with mock.patch.dict("os.environ", {"SPACE_ID": "", "ACCESS_CODE": "", **env}):
                self.assertEqual((app.refusal(sent) or (None,))[0], status)


class Api(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        app.Handler.jobs = app.Jobs(fake)
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def call(self, method, path, body=None, origin="https://rooneyhannan.github.io"):
        c = HTTPConnection("127.0.0.1", self.server.server_address[1])
        c.request(method, path, body=body, headers={"Origin": origin})
        r = c.getresponse()
        data = r.read()
        return r.status, (json.loads(data) if data else None), r.getheader("Access-Control-Allow-Origin")

    def wait(self, key):
        for _ in range(100):
            status, body, _ = self.call("GET", f"/jobs/{key}")
            if body["state"] in ("done", "error"):
                return body
            time.sleep(0.02)
        self.fail("no result")

    def test_a_recording_becomes_notes(self):
        pcm = (np.sin(np.arange(16000) / 10) * 8000).astype("<i2").tobytes()
        status, body, cors = self.call("POST", "/jobs?instruments=acoustic_guitar", pcm)
        self.assertEqual((status, cors), (202, "https://rooneyhannan.github.io"))
        result = self.wait(body["id"])
        self.assertEqual(result["state"], "done")
        self.assertEqual(result["notes"][0]["midi"], 60)
        self.assertEqual(result["grid"]["bpm"], 120.0)
        # Fetched once, then gone.
        self.assertEqual(self.call("GET", f"/jobs/{body['id']}")[0], 404)

    def test_a_wrong_code_is_told(self):
        with mock.patch.dict("os.environ", {"ACCESS_CODE": "geheim"}):
            status, body, cors = self.call("POST", "/jobs", bytes(2_000_000))
        self.assertEqual((status, cors), (401, "https://rooneyhannan.github.io"))
        self.assertIn("Zugangscode", body["error"])

    def test_health_names_the_device(self):
        self.assertIsNone(self.call("GET", "/health")[1]["device"])
        with mock.patch.object(fake, "device", "cuda", create=True):
            self.assertEqual(self.call("GET", "/health")[1]["device"], "cuda")

    def test_a_failure_is_told(self):
        status, body, _ = self.call("POST", "/jobs?instruments=voice", b"\0\0" * 16000)
        result = self.wait(body["id"])
        self.assertEqual(result["state"], "error")
        self.assertIn("kaputt", result["error"])

    def test_bad_requests(self):
        self.assertEqual(self.call("POST", "/jobs", b"")[0], 400)
        self.assertEqual(self.call("POST", "/jobs?instruments=../x", b"\0\0" * 16000)[0], 400)
        self.assertEqual(self.call("GET", "/jobs/123")[0], 404)
        self.assertEqual(self.call("GET", "/jobs/" + "0" * 32)[0], 404)
        self.assertIsNone(self.call("GET", "/health", origin="https://evil.example")[2])
        self.assertEqual(self.call("GET", "/health")[0], 200)


if __name__ == "__main__":
    unittest.main()
