// Verifies the Web Push payload encryption end to end without a push service:
// encrypts with the Worker's code, then decrypts with the subscriber's private
// key exactly as a browser would. Run with: node worker/test/push.test.mjs

import { encryptPayload, vapidHeaders, b64uEncode, b64uDecode } from "../src/webpush.js";

const te = new TextEncoder();
let failures = 0;

function check(name, cond, detail) {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failures++;
    console.log(`  FAIL ${name}${detail ? " — " + detail : ""}`);
  }
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    length * 8
  );
  return new Uint8Array(bits);
}

// Decrypt an aes128gcm body the way a user agent does (RFC 8291 section 3.4).
async function decrypt(body, uaPrivateKey, uaPublicRaw, authSecret) {
  const salt = body.slice(0, 16);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const ciphertext = body.slice(21 + idlen);

  const asKey = await crypto.subtle.importKey(
    "raw",
    asPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, uaPrivateKey, 256)
  );

  const keyInfo = new Uint8Array([...te.encode("WebPush: info"), 0x00, ...uaPublicRaw, ...asPublic]);
  const ikm = await hkdf(authSecret, shared, keyInfo, 32);
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\x00"), 16);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\x00"), 12);

  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, aesKey, ciphertext)
  );
  // Strip the trailing 0x02 record delimiter and any zero padding.
  let end = plain.length;
  while (end > 0 && plain[end - 1] === 0x00) end--;
  if (end > 0 && plain[end - 1] === 0x02) end--;
  return new TextDecoder().decode(plain.slice(0, end));
}

console.log("webpush encryption");

const ua = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
  "deriveBits"
]);
const uaPublicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey));
const authSecret = crypto.getRandomValues(new Uint8Array(16));

const payload = JSON.stringify({
  title: "Server 1 is online",
  body: "Hosted by scorpionlegend — tap to join."
});

const body = await encryptPayload(payload, b64uEncode(uaPublicRaw), b64uEncode(authSecret));

check("body has a 16-byte salt", body.length > 16);
check("record size is 4096", new DataView(body.buffer).getUint32(16, false) === 4096);
check("keyid length is 65", body[20] === 65);

const decrypted = await decrypt(body, ua.privateKey, uaPublicRaw, authSecret);
check("payload round-trips", decrypted === payload, decrypted.slice(0, 60));

const parsed = JSON.parse(decrypted);
check("title survives", parsed.title === "Server 1 is online");
check("body survives", parsed.body.includes("scorpionlegend"));

// A second message must use a fresh salt and ephemeral key.
const body2 = await encryptPayload(payload, b64uEncode(uaPublicRaw), b64uEncode(authSecret));
check("salt differs per message", b64uEncode(body.slice(0, 16)) !== b64uEncode(body2.slice(0, 16)));
check("ephemeral key differs", b64uEncode(body.slice(21, 86)) !== b64uEncode(body2.slice(21, 86)));

console.log("vapid headers");

const vapidEcdh = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
  "deriveBits"
]);
const vapidPub = b64uEncode(new Uint8Array(await crypto.subtle.exportKey("raw", vapidEcdh.publicKey)));
const vapidJwk = await crypto.subtle.exportKey("jwk", vapidEcdh.privateKey);
const vapidPriv = vapidJwk.d;

const headers = await vapidHeaders(
  "https://fcm.googleapis.com/fcm/send/abc123",
  "mailto:test@example.com",
  vapidPub,
  vapidPriv
);

check("authorization is vapid", headers.Authorization.startsWith("vapid t="));
check("key is included", headers.Authorization.includes("k=" + vapidPub));
check("content-encoding is aes128gcm", headers["Content-Encoding"] === "aes128gcm");

const jwt = headers.Authorization.match(/t=([^,]+)/)[1];
const [h, c, s] = jwt.split(".");
check("jwt has three parts", !!h && !!c && !!s);

const claims = JSON.parse(new TextDecoder().decode(b64uDecode(c)));
check("aud is the endpoint origin", claims.aud === "https://fcm.googleapis.com");
check("sub is the contact", claims.sub === "mailto:test@example.com");
check("exp is in the future", claims.exp > Math.floor(Date.now() / 1000));

const jwtHeader = JSON.parse(new TextDecoder().decode(b64uDecode(h)));
check("jwt alg is ES256", jwtHeader.alg === "ES256");

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
