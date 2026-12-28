// Pure Web Crypto RFC 8291 (aes128gcm) Web Push encryption + VAPID ES256 signing
// Zero Node.js polyfills — native Cloudflare Workers runtime.

export interface PushSubscriptionRecord {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

const encoder = new TextEncoder();

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

async function hkdf(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: salt as BufferSource,
      info: info as BufferSource,
    },
    key,
    length * 8
  );
  return new Uint8Array(bits);
}

function derToRawSignature(sigBytes: Uint8Array): Uint8Array {
  // Web Crypto ECDSA returns IEEE P1363 raw (r||s, 64 bytes) in Workers,
  // but handle DER defensively just in case.
  if (sigBytes.length === 64) return sigBytes;
  if (sigBytes[0] !== 0x30) return sigBytes;
  let offset = 2;
  if (sigBytes[1] & 0x80) {
    offset = 2 + (sigBytes[1] & 0x7f);
  }
  const rLen = sigBytes[offset + 1];
  const r = sigBytes.slice(offset + 2, offset + 2 + rLen);
  const sStart = offset + 2 + rLen;
  const sLen = sigBytes[sStart + 1];
  const s = sigBytes.slice(sStart + 2, sStart + 2 + sLen);

  const out = new Uint8Array(64);
  out.set(r.length > 32 ? r.slice(r.length - 32) : r, 32 - Math.min(32, r.length));
  out.set(s.length > 32 ? s.slice(s.length - 32) : s, 64 - Math.min(32, s.length));
  return out;
}

async function buildVapidAuthHeader(endpoint: string, vapid: VapidConfig): Promise<string> {
  const url = new URL(endpoint);
  const audience = `${url.protocol}//${url.host}`;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;

  const headerB64 = base64UrlEncode(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payloadB64 = base64UrlEncode(
    encoder.encode(JSON.stringify({ aud: audience, exp, sub: vapid.subject }))
  );
  const unsigned = `${headerB64}.${payloadB64}`;

  const pubBytes = base64UrlDecode(vapid.publicKey);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error('Invalid VAPID_PUBLIC_KEY format.');
  }
  const x = base64UrlEncode(pubBytes.slice(1, 33));
  const y = base64UrlEncode(pubBytes.slice(33, 65));

  const jwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    x,
    y,
    d: vapid.privateKey,
    ext: false,
  };

  const privateKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const sigBuffer = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    encoder.encode(unsigned)
  );
  const rawSig = derToRawSignature(new Uint8Array(sigBuffer));
  const jwt = `${unsigned}.${base64UrlEncode(rawSig)}`;

  return `vapid t=${jwt}, k=${vapid.publicKey}`;
}

async function encryptPayloadAes128Gcm(
  payloadText: string,
  uaPublicBase64Url: string,
  authSecretBase64Url: string
): Promise<Uint8Array> {
  const uaPublicBytes = base64UrlDecode(uaPublicBase64Url);
  const authSecretBytes = base64UrlDecode(authSecretBase64Url);
  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error('Invalid client p256dh key.');
  }

  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    uaPublicBytes as BufferSource,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    []
  );

  const asKeyPair = (await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  )) as CryptoKeyPair;

  const asPublicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey));
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaPublicKey }, asKeyPair.privateKey, 256)
  );

  const keyInfo = concatBytes(encoder.encode('WebPush: info\0'), uaPublicBytes, asPublicBytes);
  const ikm = await hkdf(authSecretBytes, ecdhSecret, keyInfo, 32);

  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);

  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);

  const cekKey = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['encrypt']);

  // RFC 8188 single-record payload ending with 0x02 delimiter
  const plaintext = concatBytes(encoder.encode(payloadText), new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce as BufferSource, tagLength: 128 },
      cekKey,
      plaintext as BufferSource
    )
  );

  // Header: salt (16) || rs (4 BE = 4096) || idlen (1 = 65) || asPublicBytes (65)
  const header = new Uint8Array(16 + 4 + 1 + asPublicBytes.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096, false);
  header[20] = asPublicBytes.length;
  header.set(asPublicBytes, 21);

  return concatBytes(header, ciphertext);
}

export async function sendWebPush(
  subscription: PushSubscriptionRecord,
  payloadJson: string,
  vapid: VapidConfig,
  ttlSeconds = 86400
): Promise<{
  status: number;
  ok: boolean;
  shouldDelete: boolean;
  shouldRetry: boolean;
  errorCode?: string;
}> {
  const cleanVapid: VapidConfig = {
    publicKey: vapid.publicKey.trim(),
    privateKey: vapid.privateKey.trim(),
    subject: vapid.subject.trim(),
  };

  if (!cleanVapid.subject.startsWith('mailto:') && !cleanVapid.subject.startsWith('https://')) {
    return {
      status: 0,
      ok: false,
      shouldDelete: false,
      shouldRetry: false,
      errorCode: 'INVALID_VAPID_SUBJECT',
    };
  }

  let body: Uint8Array;
  let authorization: string;
  try {
    [body, authorization] = await Promise.all([
      encryptPayloadAes128Gcm(payloadJson, subscription.p256dh, subscription.auth),
      buildVapidAuthHeader(subscription.endpoint, cleanVapid),
    ]);
  } catch (err: any) {
    return {
      status: 0,
      ok: false,
      shouldDelete: false,
      shouldRetry: false,
      errorCode: String(err?.message || 'WEBPUSH_CRYPTO_ERROR').slice(0, 64),
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(subscription.endpoint, {
      method: 'POST',
      headers: {
        Authorization: authorization,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(ttlSeconds),
        Urgency: 'normal',
      },
      body: body as BodyInit,
      signal: controller.signal,
    });

    const status = response.status;
    return {
      status,
      ok: status >= 200 && status < 300,
      shouldDelete: status === 404 || status === 410,
      shouldRetry: status === 429 || status >= 500,
      ...(status >= 200 && status < 300 ? {} : { errorCode: `HTTP_${status}` }),
    };
  } catch {
    return {
      status: 0,
      ok: false,
      shouldDelete: false,
      shouldRetry: true,
      errorCode: 'FETCH_ERROR_OR_TIMEOUT',
    };
  } finally {
    clearTimeout(timer);
  }
}

