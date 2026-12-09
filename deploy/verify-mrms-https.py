#!/usr/bin/env python3
"""Check the office Basic Authentication against the configured leaf certificate."""
import base64
import getpass
import http.client
import re
import ssl
import sys
from pathlib import Path
from urllib.parse import urlsplit


def request(origin, certificate, path, authorization):
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    # The office site uses an IP address. Verify the exact configured leaf
    # certificate before sending credentials on every connection.
    context.check_hostname = False
    context.verify_mode = ssl.CERT_NONE
    connection = http.client.HTTPSConnection(origin.hostname, origin.port, timeout=10, context=context)
    try:
        connection.connect()
        if connection.sock.getpeercert(binary_form=True) != certificate:
            raise SystemExit("The live MRMS certificate differs from its Nginx site certificate.")
        connection.request("GET", path, headers={"Authorization": authorization})
        response = connection.getresponse()
        return response.status, response.getheader("WWW-Authenticate", ""), response.read()
    finally:
        connection.close()


def read_authorization(origin, certificate, users_file):
    users = []
    if users_file.is_file():
        users = sorted({
            name for name in users_file.read_text(encoding="utf-8", errors="replace").splitlines()
            if re.fullmatch(r"[A-Za-z0-9_.@+-]{1,128}", name)
        })
    if users:
        print("Existing Nginx usernames: " + ", ".join(users))
    default = users[0] if len(users) == 1 else ""
    for _ in range(3):
        hint = f" [{default}]" if default else ""
        print(f"Existing Nginx username{hint}: ", end="", file=sys.stderr, flush=True)
        with open("/dev/tty", encoding="utf-8") as terminal:
            line = terminal.readline()
        if not line:
            raise SystemExit("The Nginx sign-in was cancelled.")
        user = line.strip() or default
        password = getpass.getpass("Existing Nginx password: ")
        authorization = "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()
        del password
        status, challenge, _ = request(origin, certificate, "/login", authorization)
        if status == 401 and challenge.lower().startswith("basic"):
            print("Nginx rejected that login. Use the credentials from the browser's first sign-in box.", file=sys.stderr)
            continue
        if status in (200, 301, 302, 303, 307, 308, 401, 404):
            return authorization
        raise SystemExit(f"MRMS returned HTTP {status} during the Nginx login check.")
    raise SystemExit("Nginx rejected three login attempts. Check the existing office credentials and rerun the installer.")


def main():
    mode, url, certificate_file, credentials_file, users_file = sys.argv[1:]
    origin = urlsplit(url)
    certificate = Path(certificate_file).read_bytes()
    credentials = Path(credentials_file)
    if mode == "preflight":
        credentials.write_text(read_authorization(origin, certificate, Path(users_file)), encoding="ascii")
        print("Existing Nginx login verified.")
    elif mode == "cutover":
        authorization = credentials.read_text(encoding="ascii")
        status, _, body = request(origin, certificate, "/login", authorization)
        if status != 200 or b"MRMS 2.0" not in body:
            raise SystemExit(f"HTTPS check for /login: expected the MRMS login page, received HTTP {status}.")
        status, _, body = request(origin, certificate, "/api/products", authorization)
        if status != 401 or b"Sign-in required." not in body:
            raise SystemExit(f"HTTPS protected API did not return the application session challenge (HTTP {status}).")
    else:
        raise SystemExit("Unknown HTTPS verification mode.")


if __name__ == "__main__":
    main()
