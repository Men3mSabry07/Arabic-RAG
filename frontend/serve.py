import json
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib import error as urlerror
from urllib import request as urlrequest

BACKEND_URL = "http://127.0.0.1:8000"
HOST = "127.0.0.1"
PORT = 8080

PROXY_TIMEOUT_SECONDS = 115
FRONTEND_DIR = os.path.dirname(os.path.abspath(__file__))

class FrontendHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=FRONTEND_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        path = self.path.split("?", 1)[0]

        if path != "/chat":
            self._send_json(404, {"detail": "Not found"})
            return

        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length)

        backend_request = urlrequest.Request(
            BACKEND_URL + "/chat",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )

        try:
            with urlrequest.urlopen(backend_request, timeout=PROXY_TIMEOUT_SECONDS) as response:
                self._send_json(response.status, response.read())
        except urlerror.HTTPError as exc:
            self._send_json(exc.code, exc.read())
        except urlerror.URLError as exc:
            print("[proxy] backend unreachable: %s" % exc.reason, file=sys.stderr)
            self._send_json(502, {"detail": "Backend unreachable: %s" % exc.reason})

    def _send_json(self, status, payload):
        if not isinstance(payload, (bytes, bytearray)):
            payload = json.dumps(payload, ensure_ascii=False).encode("utf-8")

        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, fmt, *args):
        sys.stderr.write("[frontend] %s\n" % (fmt % args))


def main():
    server = ThreadingHTTPServer((HOST, PORT), FrontendHandler)
    print("Frontend: http://%s:%d" % (HOST, PORT))
    print("Backend:  %s  (POST /chat is proxied)" % BACKEND_URL)
    print("Press Ctrl+C to stop.")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
