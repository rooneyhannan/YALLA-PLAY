"""Tests for the YouTube helper, without YouTube: the download is faked."""

import io
import json
import os
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

import server

ORIGIN = "https://rooneyhannan.github.io"
folders = []


def gone(path, wait=2.0):
    """Whether [path] is gone, given the server a moment to clear up after sending."""
    import time

    end = time.monotonic() + wait
    while os.path.exists(path) and time.monotonic() < end:
        time.sleep(0.02)
    return not os.path.exists(path)


def fake_fetch(video_id, folder, site="youtube"):
    folders.append(folder)
    if site == "instagram":
        path = os.path.join(folder, "audio.mp4")
        with open(path, "wb") as f:
            f.write(b"reel " + video_id.encode())
        return path
    if video_id == "privateVid1":
        raise server.Refused(404, "Dieses Video gibt es nicht oder es ist privat.")
    path = os.path.join(folder, "audio.m4a")
    with open(path, "wb") as f:
        f.write(b"sound of " + video_id.encode())
    return path


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.Handler.fetch = staticmethod(fake_fetch)
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()

    def get(self, path, origin=ORIGIN):
        request = urllib.request.Request(self.base + path, headers={"Origin": origin} if origin else {})
        try:
            with urllib.request.urlopen(request) as response:
                return response.status, dict(response.headers), response.read()
        except urllib.error.HTTPError as error:
            return error.code, dict(error.headers), error.read()

    def test_the_sound_is_sent_and_then_deleted(self):
        status, headers, body = self.get("/audio?v=dQw4w9WgXcQ")
        self.assertEqual(status, 200)
        self.assertEqual(body, b"sound of dQw4w9WgXcQ")
        self.assertEqual(headers["Content-Type"], "audio/mp4")
        self.assertEqual(headers["Access-Control-Allow-Origin"], ORIGIN)
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertTrue(gone(folders[-1]))

    def test_what_is_not_a_video_id_is_refused(self):
        for bad in ["", "short", "dQw4w9WgXcQx", "../../etc/pa", "a%20b%20c%20d"]:
            status, _, body = self.get("/audio?v=" + bad)
            self.assertEqual(status, 400, bad)
            self.assertIn("error", json.loads(body))

    def test_a_refusal_says_why_and_leaves_nothing(self):
        status, _, body = self.get("/audio?v=privateVid1")
        self.assertEqual(status, 404)
        self.assertIn("privat", json.loads(body)["error"])
        self.assertTrue(gone(folders[-1]))

    def test_only_the_yalla_pages_may_ask(self):
        status, headers, _ = self.get("/audio?v=dQw4w9WgXcQ", origin="https://evil.example")
        self.assertEqual(status, 403)
        self.assertNotIn("Access-Control-Allow-Origin", headers)

    def test_a_share_link_leads_to_its_reel(self):
        asked = []

        class Page(io.BytesIO):
            def __init__(self, url):
                super().__init__()
                self.url = url

            def geturl(self):
                return self.url

        def opened(to):
            return lambda url, timeout: asked.append(url) or Page(to)

        self.assertEqual(server.shared("BAbc123", opened("https://www.instagram.com/someone/reel/DhYEQEjCvNF/?x=1")), "DhYEQEjCvNF")
        self.assertEqual(asked, ["https://www.instagram.com/share/reel/BAbc123"])
        for nowhere in ("https://www.instagram.com/accounts/login/", "https://www.instagram.com/share/reel/BAbc123"):
            with self.assertRaises(server.Refused):
                server.shared("BAbc123", opened(nowhere))
        self.assertFalse(server.is_instagram("https://instagram.com.evil.example/reel/x"))
        server.Handler.find = staticmethod(lambda code: "DhYEQEjCvNF")
        try:
            status, _, body = self.get("/audio?share=BAbc123")
        finally:
            server.Handler.find = staticmethod(server.shared)
        self.assertEqual((status, body), (200, b"reel DhYEQEjCvNF"))
        self.assertEqual(self.get("/audio?share=../x")[0], 400)

    def test_the_window_hands_the_sound_to_the_studio_only(self):
        status, headers, body = self.get("/fenster?ig=DhYEQEjCvNF", origin=None)
        self.assertEqual(status, 200)
        self.assertIn("text/html", headers["Content-Type"])
        self.assertIn(json.dumps(server.ORIGINS).encode(), body)
        self.assertNotIn(b"DhYEQEjCvNF", body)
        self.assertNotIn(b"'*'", body)

    def test_an_instagram_reel(self):
        status, headers, body = self.get("/audio?ig=C9xYz_Ab-12")
        self.assertEqual((status, body), (200, b"reel C9xYz_Ab-12"))
        self.assertEqual(headers["Content-Type"], "audio/mp4")
        self.assertTrue(gone(folders[-1]))
        for bad in ["", "abc", "../../etc", "a%20b%20c%20d"]:
            status, _, _ = self.get("/audio?ig=" + bad)
            self.assertEqual(status, 400, bad)

    def test_health(self):
        status, _, body = self.get("/health", origin=None)
        self.assertEqual((status, json.loads(body)), (200, {"ok": True}))


if __name__ == "__main__":
    unittest.main()
