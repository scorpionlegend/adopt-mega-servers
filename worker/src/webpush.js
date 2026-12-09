// Web Push (RFC 8030 / RFC 8291 / RFC 8292) using only Web Crypto.
// Runs unchanged in Cloudflare Workers and in Node 18+ (globalThis.crypto).

export function b64uEncode(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64uDecode(str) {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const te = new TextEncoder();

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    length * 8
  );
  return new Uint8Array(bits);
}

// RFC 8291 section 3.4: derive the AES-128-GCM key and nonce for one message.
async function deriveKeyAndNonce(uaPublic, asPublic, authSecret, ecdhSecret) {
  const keyInfo = new Uint8Array([
    ...te.encode("WebPush: info"),
    0x00,
    ...uaPublic,
    ...asPublic
  ]);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\x00"), 16);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\x00"), 12);
  return { salt, cek, nonce };
}

// Encrypt a payload for one subscription. Returns the aes128gcm request body.
export async function encryptPayload(payload, p256dh, authSecret) {
  const uaPublic = b64uDecode(p256dh);
  const auth = b64uDecode(authSecret);

  const as = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const asPublicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));

  const uaKey = await crypto.subtle.importKey(
    "raw",
    uaPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256)
  );

  const { salt, cek, nonce } = await deriveKeyAndNonce(uaPublic, asPublicRaw, auth, ecdhSecret);

  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const plaintext = new Uint8Array([...te.encode(payload), 0x02]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, plaintext)
  );

  // Header: salt(16) | rs(4) | idlen(1) | keyid(as_public, 65)
  const rs = 4096;
  const header = new Uint8Array(16 + 4 + 1 + asPublicRaw.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, rs, false);
  header[20] = asPublicRaw.length;
  header.set(asPublicRaw, 21);

  const body = new Uint8Array(header.length + ciphertext.length);
  body.set(header, 0);
  body.set(ciphertext, header.length);
  return body;
}

// RFC 8292: VAPID Authorization header (ES256 JWT).
export async function vapidHeaders(endpoint, subject, publicKey, privateKey) {
  const pub = b64uDecode(publicKey);
  const priv = b64uDecode(privateKey);

  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: b64uEncode(pub.slice(1, 33)),
    y: b64uEncode(pub.slice(33, 65)),
    d: b64uEncode(priv)
  };
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );

  const aud = new URL(endpoint).origin;
  const header = b64uEncode(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64uEncode(
    te.encode(
      JSON.stringify({
        aud,
        exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
        sub: subject
      })
    )
  );
  const signingInput = `${header}.${claims}`;
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      te.encode(signingInput)
    )
  );
  const jwt = `${signingInput}.${b64uEncode(sig)}`;
  return {
    Authorization: `vapid t=${jwt}, k=${publicKey}`,
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: "86400",
    Urgency: "normal"
  };
}

// Send one push message. Returns { ok, status, gone }.
export async function sendPush(subscription, payload, vapid) {
  const { endpoint, keys } = subscription;
  if (!endpoint || !keys || !keys.p256dh || !keys.auth) {
    return { ok: false, status: 0, gone: true, error: "malformed subscription" };
  }
  const body = await encryptPayload(payload, keys.p256dh, keys.auth);
  const headers = await vapidHeaders(
    endpoint,
    vapid.subject,
    vapid.publicKey,
    vapid.privateKey
  );
  const res = await fetch(endpoint, { method: "POST", headers, body });
  // 404/410 mean the subscription is dead and should be pruned.
  const gone = res.status === 404 || res.status === 410;
  return { ok: res.ok, status: res.status, gone };
}
