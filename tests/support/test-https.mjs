import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createServer } from "node:https";
import { request } from "node:http";

const dir = mkdtempSync(join(tmpdir(), "mrms-test-tls-"));
let key;
let cert;
try {
  key = join(dir, "key.pem");
  cert = join(dir, "cert.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", key, "-out", cert], { stdio: "ignore" });
  key = readFileSync(key);
  cert = readFileSync(cert);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

createServer({ key, cert }, (incoming, outgoing) => {
  const upstream = request({
    hostname: "127.0.0.1", port: 3100, path: incoming.url, method: incoming.method,
    headers: { ...incoming.headers, host: "127.0.0.1:3444", "x-forwarded-proto": "https",
      "x-forwarded-host": "127.0.0.1:3444", "x-forwarded-for": incoming.socket.remoteAddress,
      "x-mrms-client-ip": incoming.socket.remoteAddress },
  }, response => {
    outgoing.writeHead(response.statusCode, response.headers);
    response.pipe(outgoing);
  });
  upstream.on("error", () => outgoing.writeHead(502).end());
  incoming.pipe(upstream);
}).listen(3444, "127.0.0.1");
