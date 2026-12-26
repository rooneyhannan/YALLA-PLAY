"""Yalla Studio's transcriber: MuScriptor (Kyutai x Mirelo) behind a small job API.

Runs as a Hugging Face Space (Docker, see Dockerfile and README.md). The
Studio sends a recording's sound and gets its notes back:

  POST /jobs?instruments=a,b   body: 16 kHz mono 16-bit PCM (little endian)
       → {"id": "..."}
  GET  /jobs/<id>              → {"state": "queued"|"running"|"done"|"error",
                                  "progress": 0..1, "ahead": jobs before it,
                                  "notes": [...], "grid": {...}, "error": "..."}
  GET  /health

Notes are {"start", "duration" (s), "midi", "instrument"}; the grid is
MuScriptor's beat tracking (beat_this): {"bpm", "beatsPerBar",
"firstDownbeat", "beats"}. One recording is transcribed at a time, the
others wait their turn. Nothing is kept: the sound lives in memory only, a
result is dropped once fetched or after RESULT_SECONDS.

The model weights are CC BY-NC 4.0 (non-commercial use only): the Space's
owner accepts the license on Hugging Face and gives the Space a token as
the secret HF_TOKEN. MUSCRIPTOR_MODEL picks small, medium (default) or large.

ACCESS_CODE (a Space secret) is what the Studio must send in X-Access-Code,
URL-encoded, with a recording: the graphics card costs its owner money. A
Space without one takes no recordings; elsewhere (one's own Mac) none is needed.

MUSCRIPTOR_BATCH is how many 5-second pieces are transcribed at once (default
8). 1 is several times slower, but hands each piece the notes still sounding
at the end of the one before (MuScriptor's "prelude forcing").
"""

import hmac
import json
import os
import re
import threading
import time
import uuid
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

RATE = 16000
MAX_SECONDS = 6 * 60
MAX_WAITING = 6
RESULT_SECONDS = 15 * 60
NAME = re.compile(r"^[a-z_]{2,40}$")


def allowed_origins():
    value = os.environ.get("ALLOWED_ORIGINS", "https://rooneyhannan.github.io")
    return {o.strip().rstrip("/") for o in value.split(",") if o.strip()}


def cpus():
    """The processors this container may use: its CPU quota (cgroup), not the machine's count.

    A Space sees every processor of the machine under it; more threads than
    the quota allows make the model much slower, not faster.
    """
    if os.environ.get("THREADS", "").isdigit():
        return max(1, int(os.environ["THREADS"]))
    count = len(os.sched_getaffinity(0)) if hasattr(os, "sched_getaffinity") else (os.cpu_count() or 1)
    try:
        quota, period = open("/sys/fs/cgroup/cpu.max").read().split()[:2]
        if quota != "max":
            count = min(count, max(1, round(int(quota) / int(period))))
    except (OSError, ValueError):
        pass
    return max(1, count)


def refusal(sent):
    """Why a recording with the access code [sent] is not taken: (status, reason), or None."""
    code = os.environ.get("ACCESS_CODE", "").strip()
    if not code:
        if os.environ.get("SPACE_ID"):  # set by Hugging Face
            return 403, "Auf dem MuScriptor-Server ist noch kein Zugangscode eingerichtet (ACCESS_CODE)."
        return None
    if hmac.compare_digest(unquote(sent or "").strip().encode(), code.encode()):
        return None
    return 401, "Der Zugangscode stimmt nicht."


def batch():
    value = os.environ.get("MUSCRIPTOR_BATCH", "")
    return min(32, max(1, int(value))) if value.isdigit() else 8


class MuScriptor:
    """The model, loaded once (1.2 GB for medium, from Hugging Face)."""

    def __init__(self):
        self.model = None
        self.device = None  # "cuda", "mps" or "cpu", once loaded
        self.lock = threading.Lock()

    def load(self):
        with self.lock:
            if self.model is None:
                import torch
                from muscriptor.transcription_model import TranscriptionModel

                torch.set_num_threads(cpus())
                model = TranscriptionModel.load_model(os.environ.get("MUSCRIPTOR_MODEL", "medium"))
                self.device = model._device.type
                self.model = model
        return self.model

    def preload(self):
        """Loads the model while nobody waits yet; a recording tries again if this fails."""
        try:
            self.load()
            print(f"Das Modell ist bereit ({self.device}).", flush=True)
        except Exception as error:
            print(f"Das Modell konnte nicht geladen werden: {error}", flush=True)

    def __call__(self, samples, instruments, progress):
        """samples: float32 numpy array at 16 kHz. Returns (notes, grid)."""
        import torch
        from muscriptor.events import NoteEndEvent, ProgressEvent

        model = self.load()
        began = time.time()
        audio = (torch.from_numpy(samples).unsqueeze(0), RATE)
        grid = model.detect_beat_grid_for(audio, "best-effort")
        notes = []
        size = batch()
        for event in model.transcribe(audio, instruments=instruments or None, batch_size=size, prelude_forcing=size == 1):
            if isinstance(event, ProgressEvent):
                progress(event.completed / max(1, event.total))
            elif isinstance(event, NoteEndEvent):
                start = event.start_event
                notes.append({"start": start.start_time, "duration": max(0.01, event.end_time - start.start_time),
                              "midi": start.pitch, "instrument": start.instrument})
        out = None
        if grid is not None:
            # The transcription runs a little late against the tracked beats:
            # measured once, taken off every note.
            grid = grid.with_onset_delay([n["start"] for n in notes])
            delay = grid.onset_delay or 0.0
            for n in notes:
                n["start"] = max(0.0, n["start"] - delay)
            beats = [] if grid.beats is None else [round(float(b), 4) for b in grid.beats]
            out = {"bpm": round(float(grid.bpm), 2), "beatsPerBar": grid.beats_per_bar,
                   "firstDownbeat": round(float(grid.first_downbeat), 4), "beats": beats}
        notes.sort(key=lambda n: (n["start"], -n["midi"]))
        for n in notes:
            n["start"], n["duration"] = round(n["start"], 4), round(n["duration"], 4)
        print(f"Fertig: {len(samples) / RATE:.0f} s Aufnahme in {time.time() - began:.0f} s erkannt "
              f"({size} Stücke gleichzeitig).", flush=True)
        return notes, out


class Jobs:
    """The waiting line: one worker thread transcribes, oldest first."""

    def __init__(self, transcribe):
        self.transcribe = transcribe
        self.jobs = OrderedDict()
        self.lock = threading.Condition()
        threading.Thread(target=self.work, daemon=True).start()

    def add(self, samples, instruments):
        with self.lock:
            self.forget()
            if sum(1 for j in self.jobs.values() if j["state"] in ("queued", "running")) >= MAX_WAITING:
                return None
            key = uuid.uuid4().hex
            self.jobs[key] = {"state": "queued", "progress": 0.0, "samples": samples,
                              "instruments": instruments, "time": time.time()}
            self.lock.notify()
            return key

    def status(self, key):
        with self.lock:
            job = self.jobs.get(key)
            if job is None:
                return None
            out = {k: v for k, v in job.items() if k not in ("samples", "instruments", "time")}
            if job["state"] == "queued":
                out["ahead"] = sum(1 for k, j in self.jobs.items()
                                   if j["state"] in ("queued", "running") and k != key and j["time"] <= job["time"])
            if job["state"] in ("done", "error"):
                del self.jobs[key]
            return out

    def forget(self):
        now = time.time()
        for key in [k for k, j in self.jobs.items() if j["state"] in ("done", "error") and now - j["time"] > RESULT_SECONDS]:
            del self.jobs[key]

    def work(self):
        while True:
            with self.lock:
                while not any(j["state"] == "queued" for j in self.jobs.values()):
                    self.lock.wait()
                key, job = next((k, j) for k, j in self.jobs.items() if j["state"] == "queued")
                job["state"] = "running"

            def progress(value, job=job):
                job["progress"] = round(min(1.0, max(0.0, value)), 3)

            try:
                notes, grid = self.transcribe(job.pop("samples"), job["instruments"], progress)
                result = {"state": "done", "progress": 1.0, "notes": notes, "grid": grid}
            except Exception as error:  # the Studio shows it
                result = {"state": "error", "error": f"Die Erkennung ist fehlgeschlagen: {error}"[:300]}
            with self.lock:
                job.update(result, time=time.time())


class Handler(BaseHTTPRequestHandler):
    jobs = None

    def cors(self):
        origin = (self.headers.get("Origin") or "").rstrip("/")
        if origin in allowed_origins() or origin.startswith(("http://localhost", "http://127.0.0.1")):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")

    def answer(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Access-Code")
        self.send_header("Access-Control-Max-Age", "86400")
        self.end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/", "/health"):
            return self.answer(200, {"ok": True, "model": os.environ.get("MUSCRIPTOR_MODEL", "medium"), "threads": cpus(),
                                     "device": getattr(self.jobs and self.jobs.transcribe, "device", None)})
        match = re.fullmatch(r"/jobs/([0-9a-f]{32})", path)
        if not match:
            return self.answer(404, {"error": "Unbekannte Adresse."})
        status = self.jobs.status(match.group(1))
        if status is None:
            return self.answer(404, {"error": "Diese Erkennung gibt es nicht (mehr)."})
        return self.answer(200, status)

    def do_POST(self):
        url = urlparse(self.path)
        if url.path != "/jobs":
            return self.answer(404, {"error": "Unbekannte Adresse."})
        import numpy as np

        names = [n for n in ",".join(parse_qs(url.query).get("instruments", [])).split(",") if n]
        if any(not NAME.match(n) for n in names):
            return self.answer(400, {"error": "Unbekanntes Instrument."})
        length = int(self.headers.get("Content-Length") or 0)
        refused = refusal(self.headers.get("X-Access-Code"))
        if refused:
            # Read what was sent: a connection closed early hides the answer.
            left = min(length, MAX_SECONDS * RATE * 2)
            while left > 0 and (part := self.rfile.read(min(left, 1 << 16))):
                left -= len(part)
            time.sleep(1)  # guessing is slow
            return self.answer(refused[0], {"error": refused[1]})
        if length < RATE // 2 or length % 2:
            return self.answer(400, {"error": "Es kam kein Ton an."})
        if length > MAX_SECONDS * RATE * 2:
            return self.answer(413, {"error": f"Die Aufnahme ist zu lang (höchstens {MAX_SECONDS // 60} Minuten)."})
        samples = np.frombuffer(self.rfile.read(length), dtype="<i2").astype(np.float32) / 32768.0
        key = self.jobs.add(samples, names)
        if key is None:
            return self.answer(429, {"error": "Gerade warten schon viele Aufnahmen. Bitte gleich noch einmal."})
        return self.answer(202, {"id": key})

    def log_message(self, format, *args):
        pass  # no addresses or songs in the logs


def main():
    model = MuScriptor()
    Handler.jobs = Jobs(model)
    threading.Thread(target=model.preload, daemon=True).start()
    port = int(os.environ.get("PORT", "7860"))
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"Der Server läuft: http://localhost:{port}/health - dieses Fenster offen lassen.", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
