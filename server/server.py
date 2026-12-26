"""The Yalla Studio's helper: gives the sound of a YouTube video or an Instagram reel.

The Studio is a static page, and a browser may not fetch a video's sound
from YouTube or Instagram itself. This small server does, with yt-dlp: GET
/audio?v=<YouTube video id> or /audio?ig=<Instagram shortcode> downloads the
best audio-only stream (AAC in M4A where there is one, which every browser
decodes) into a temporary folder, sends it, and deletes it right away.
Nothing is kept.

Instagram often asks a server for a login. If the environment variable
COOKIES_FILE names a cookies file (Netscape format), or a Render secret
file named cookies.txt exists (/etc/secrets/cookies.txt), yt-dlp sends it along.

Only the Yalla pages may call it (CORS), videos longer than MAX_SECONDS
are refused, and at most MAX_AT_ONCE downloads run at the same time.
"""

import json
import os
import re
import shutil
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
REEL_CODE = re.compile(r"^[A-Za-z0-9_-]{5,64}$")
MAX_SECONDS = 15 * 60
MAX_BYTES = 40 * 1024 * 1024
MAX_AT_ONCE = 2
ORIGINS = tuple(
    o.strip()
    for o in os.environ.get(
        "ALLOWED_ORIGINS",
        "https://rooneyhannan.github.io,http://localhost:8765",
    ).split(",")
    if o.strip()
)
TYPES = {"m4a": "audio/mp4", "mp4": "audio/mp4", "webm": "audio/webm", "opus": "audio/ogg", "mp3": "audio/mpeg"}

slots = threading.BoundedSemaphore(MAX_AT_ONCE)


class Refused(Exception):
    """A request the server will not serve, with the status and a German reason for the Studio."""

    def __init__(self, status, reason):
        super().__init__(reason)
        self.status = status
        self.reason = reason


def download(video_id, folder, site="youtube"):
    """Downloads the sound of [video_id] (a YouTube id, or for site
    "instagram" a reel's shortcode) into [folder]; returns the file's path."""
    import yt_dlp  # imported here so that the tests need no yt-dlp

    def too_long(info, *, incomplete=False):
        duration = info.get("duration")
        if info.get("is_live"):
            return "live"
        if duration and duration > MAX_SECONDS:
            return "too long"
        return None

    options = {
        # A reel may come only as one video file with its sound: then that.
        "format": "bestaudio[ext=m4a]/bestaudio/best[ext=mp4]/best",
        "outtmpl": os.path.join(folder, "audio.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "max_filesize": MAX_BYTES,
        "match_filter": too_long,
        "cachedir": False,
        # A site that does not answer must not keep one of the few places.
        "socket_timeout": 15,
        "retries": 2,
        "extractor_retries": 1,
    }
    # Render puts a secret file under /etc/secrets: cookies.txt there is used without more setup.
    cookies = os.environ.get("COOKIES_FILE") or "/etc/secrets/cookies.txt"
    if cookies and os.path.exists(cookies):
        # yt-dlp writes back to its cookie file: a copy, the secret stays as it is.
        options["cookiefile"] = shutil.copy(cookies, os.path.join(folder, "cookies.txt"))
    url = f"https://www.instagram.com/reel/{video_id}/" if site == "instagram" else f"https://www.youtube.com/watch?v={video_id}"
    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            ydl.download([url])
    except yt_dlp.utils.DownloadError as error:
        text = str(error)
        if site == "instagram":
            lower = text.lower()
            if "login" in lower or "rate" in lower or "cookies" in lower or "429" in lower or "too many" in lower:
                raise Refused(503, "Instagram lässt den Server gerade keine Reels holen (zu viele Anfragen oder Anmeldung verlangt). "
                                   "Bitte später noch einmal versuchen, oder das Reel als Bildschirmaufnahme oder Datei mit "
                                   "„Stattdessen Video-/Audiodatei öffnen“ laden.")
            if "not available" in lower or "unavailable" in lower or "private" in lower or "404" in lower:
                raise Refused(404, "Dieses Reel gibt es nicht oder es ist privat.")
            raise Refused(502, "Instagram hat den Ton nicht herausgegeben: " + text.splitlines()[0][:200])
        if "Private video" in text or "unavailable" in text.lower():
            raise Refused(404, "Dieses Video gibt es nicht oder es ist privat.")
        if "Sign in to confirm" in text or "bot" in text:
            raise Refused(503, "YouTube lässt den Server gerade nicht herunterladen. Bitte später noch einmal versuchen.")
        if "age" in text.lower():
            raise Refused(403, "Dieses Video ist altersbeschränkt und lässt sich nicht holen.")
        raise Refused(502, "YouTube hat den Ton nicht herausgegeben: " + text.splitlines()[0][:200])
    files = [f for f in os.listdir(folder) if f.startswith("audio.") and not f.endswith((".part", ".ytdl"))]
    if not files:
        raise Refused(413, f"Das Video ist zu lang (höchstens {MAX_SECONDS // 60} Minuten) oder ein Livestream.")
    return os.path.join(folder, files[0])


class Handler(BaseHTTPRequestHandler):
    server_version = "YallaYouTube/1"
    # Replaced in tests.
    fetch = staticmethod(download)

    def cors(self):
        origin = self.headers.get("Origin")
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")

    def answer(self, status, body):
        data = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.send_header("Access-Control-Allow-Methods", "GET")
        self.send_header("Access-Control-Max-Age", "86400")
        self.end_headers()

    def do_GET(self):
        url = urlparse(self.path)
        if url.path in ("/", "/health"):
            return self.answer(200, {"ok": True})
        if url.path != "/audio":
            return self.answer(404, {"error": "Unbekannte Adresse."})
        origin = self.headers.get("Origin")
        if origin is not None and origin not in ORIGINS:
            return self.answer(403, {"error": "Nur für Yalla Studio."})
        query = parse_qs(url.query)
        if "ig" in query:
            site, video_id = "instagram", query["ig"][0]
            if not REEL_CODE.match(video_id):
                return self.answer(400, {"error": "Das ist kein Instagram-Reel."})
        else:
            site, video_id = "youtube", (query.get("v") or [""])[0]
            if not VIDEO_ID.match(video_id):
                return self.answer(400, {"error": "Das ist keine YouTube-Video-ID."})
        if not slots.acquire(timeout=60):
            return self.answer(429, {"error": "Gerade holt der Server schon andere Songs. Bitte gleich noch einmal."})
        folder = tempfile.mkdtemp(prefix="yalla-")
        try:
            try:
                path = self.fetch(video_id, folder, site)
            except Refused as refused:
                return self.answer(refused.status, {"error": refused.reason})
            size = os.path.getsize(path)
            self.send_response(200)
            self.cors()
            self.send_header("Content-Type", TYPES.get(path.rsplit(".", 1)[-1], "application/octet-stream"))
            self.send_header("Content-Length", str(size))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            with open(path, "rb") as audio:
                shutil.copyfileobj(audio, self.wfile)
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            # The sound is sent (or could not be): nothing stays on the server.
            shutil.rmtree(folder, ignore_errors=True)
            slots.release()

    def log_message(self, format, *args):
        # Logs the request without the video asked for.
        print(f"{self.command} {urlparse(self.path).path} {args[1] if len(args) > 1 else ''}", flush=True)


def warm_up():
    """Loads yt-dlp once the server answers, so that the first song need not wait for it."""
    try:
        import yt_dlp  # noqa: F401
    except ImportError as error:
        print(f"yt-dlp is missing: {error}", flush=True)


def main():
    port = int(os.environ.get("PORT", "8080"))
    print(f"Yalla YouTube helper on port {port}", flush=True)
    threading.Thread(target=warm_up, daemon=True).start()
    ThreadingHTTPServer(("", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
