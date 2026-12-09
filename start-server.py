#!/usr/bin/env python3
"""
Zero-dependency offline HTTP/HTTPS static server for Pharmacy 2D Label Scanner PWA.
Serves local files including .wasm, .gz, .webmanifest, and .mjs with proper MIME types.
"""

import argparse
import functools
import http.server
import mimetypes
import os
import socket
import ssl
import subprocess
import sys
import tempfile

# Ensure critical PWA & WASM MIME types are registered on Windows/Linux/macOS
mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("application/octet-stream", ".gz")


class OfflineStaticHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # Allow local Service Worker & WASM caching cleanly
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        super().end_headers()

    def guess_type(self, path):
        if path.endswith(".wasm"):
            return "application/wasm"
        if path.endswith(".webmanifest"):
            return "application/manifest+json"
        if path.endswith(".mjs"):
            return "application/javascript"
        return super().guess_type(path)


def get_lan_ip():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"


def main():
    parser = argparse.ArgumentParser(description="Offline Pharmacy Label Scanner Server")
    parser.add_argument("--port", type=int, default=8080, help="Port to listen on (default: 8080)")
    parser.add_argument("--host", default="0.0.0.0", help="Host to bind (default: 0.0.0.0)")
    parser.add_argument("--https", action="store_true", help="Enable self-signed HTTPS (requires openssl)")
    args = parser.parse_args()

    app_dir = os.path.dirname(os.path.abspath(__file__))
    handler = functools.partial(OfflineStaticHandler, directory=app_dir)
    server = http.server.ThreadingHTTPServer((args.host, args.port), handler)

    scheme = "http"
    if args.https:
        cert_dir = tempfile.mkdtemp(prefix="rx_cert_")
        cert_file = os.path.join(cert_dir, "cert.pem")
        key_file = os.path.join(cert_dir, "key.pem")
        try:
            subprocess.run(
                [
                    "openssl", "req", "-x509", "-newkey", "rsa:2048",
                    "-keyout", key_file, "-out", cert_file,
                    "-days", "365", "-nodes", "-subj", "/CN=pharmacy-label.local"
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(certfile=cert_file, keyfile=key_file)
            server.socket = ctx.wrap_socket(server.socket, server_side=True)
            scheme = "https"
        except Exception as exc:
            print(f"[WARN] Could not enable HTTPS ({exc}); falling back to HTTP.", file=sys.stderr)

    lan_ip = get_lan_ip()
    print("=" * 64)
    print("  Pharmacy 2D Label Scanner & Generator (100% Offline)")
    print("=" * 64)
    print(f"  PC Browser:         {scheme}://localhost:{args.port}/index.html")
    print(f"  Smartphone (LAN):   {scheme}://{lan_ip}:{args.port}/index.html")
    print("  Press Ctrl+C to stop.")
    print("=" * 64)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
        server.server_close()


if __name__ == "__main__":
    main()
