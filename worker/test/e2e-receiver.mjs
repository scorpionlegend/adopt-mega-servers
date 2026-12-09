// End-to-end delivery check: acts as a Web Push service endpoint.
// Receives the Worker's POST, decrypts the aes128gcm payload with the
// subscription's private key, and prints what a browser would show.
import http from "node:http";
import crypto from "node:crypto";

const ecdh = crypto.createECDH("prime256v1");
ecdh.generateKeys();
const authSecret = crypto.randomBytes(16);

const b64url = (b) => Buffer.from(b).toString("base64url");
const fromB64url = (s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

async function decrypt(body, privKey, auth) {
  const salt = body.subarray(0, 16);
  const idlen = body.readUInt8(20);
  const keyid = body.subarray(21, 21 + idlen);
  const ciphertext = body.subarray(21 + idlen);

  const ecdhRecv = crypto.createECDH("prime256v1");
  ecdhRecv.setPrivateKey(privKey);
  const shared = ecdhRecv.computeSecret(keyid);

  // RFC 8291 section 3.4
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0"),
    ecdh.getPublicKey(),
    keyid,
  ]);
  const ikm = Buffer.from(crypto.hkdfSync("sha256", shared, auth, keyInfo, 32));
  const cek = Buffer.from(
    crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16)
  );
  const nonce = Buffer.from(
    crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12)
  );

  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = Buffer.from(
    new Uint8Array(
      await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, aesKey, ciphertext)
    )
  );
  // strip the 0x02 padding delimiter
  let i = plain.length - 1;
  while (i >= 0 && plain[i] === 0) i--;
  return plain.subarray(0, i).toString("utf8");
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", async () => {
    const body = Buffer.concat(chunks);
    const out = {
      method: req.method,
      path: req.url,
      ttl: req.headers.ttl,
      contentEncoding: req.headers["content-encoding"],
      hasVapid: /^vapid t=/.test(req.headers.authorization || ""),
      bytes: body.length,
    };
    try {
      out.decrypted = JSON.parse(await decrypt(body, ecdh.getPrivateKey(), authSecret));
      out.ok = true;
    } catch (e) {
      out.ok = false;
      out.decryptError = String(e.message || e);
    }
    console.log("RECEIVED " + JSON.stringify(out));
    res.writeHead(201).end();
  });
});

server.listen(0, "127.0.0.1", () => {
  const port = server.address().port;
  console.log(
    "READY " +
      JSON.stringify({
        endpoint: `http://127.0.0.1:${port}/push/abc123`,
        p256dh: b64url(ecdh.getPublicKey()),
        auth: b64url(authSecret),
      })
  );
});

setTimeout(() => process.exit(0), 120000);
