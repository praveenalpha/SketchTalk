"""Local-only receiver for the browser-rendered love-story sample."""

from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        if urlparse(self.path).path == "/":
            self.path = "/capture.html"
        super().do_GET()

    def do_POST(self):
        if urlparse(self.path).path != "/upload":
            self.send_error(404)
            return
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 150_000_000:
            self.send_error(413)
            return
        content_type = self.headers.get("Content-Type", "")
        extension = ".mp4" if "video/mp4" in content_type else ".webm"
        name = "two-little-sparks" + extension
        target = ROOT / name
        target.write_bytes(self.rfile.read(length))
        payload = json.dumps({"name": name, "url": "/" + name}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)
        print(f"Saved {target} ({length} bytes)", flush=True)

    def log_message(self, format, *args):
        print(format % args, flush=True)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 8765), Handler)
    print("Serving love-story sample at http://127.0.0.1:8765", flush=True)
    server.serve_forever()
