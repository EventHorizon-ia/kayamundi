// Web Push (VAPID + RFC 8291 / aes128gcm) usando apenas WebCrypto.
// Funciona no Supabase Edge Runtime sem depender do pacote Node `web-push`.
//
// Secrets necessários:
// - VAPID_PUBLIC_KEY  (chave pública, também usada no frontend)
// - VAPID_PRIVATE_KEY (chave privada, NUNCA vai para o frontend)
// - VAPID_SUBJECT     (mailto:... ou https://...)

const encoder = new TextEncoder();

export interface WebPushSubscription {
  endpoint: string;
  expirationTime?: number | null;
  keys?: {
    p256dh?: string;
    auth?: string;
  };
}

export interface WebPushSendResult {
  ok: boolean;
  status: number;
  gone: boolean;
  error?: string;
}

const MAX_PAYLOAD_BYTES = 3993;

export function isWebPushConfigured(): boolean {
  return Boolean(
    Deno.env.get('VAPID_PUBLIC_KEY') && Deno.env.get('VAPID_PRIVATE_KEY')
  );
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

async function hkdf(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    length * 8
  );
  return new Uint8Array(bits);
}

async function importVapidPrivateKey(publicKey: string, privateKey: string): Promise<CryptoKey> {
  const publicBytes = base64UrlToBytes(publicKey);
  const privateBytes = base64UrlToBytes(privateKey);

  if (publicBytes.length !== 65 || publicBytes[0] !== 4) {
    throw new Error('VAPID_PUBLIC_KEY inválida: esperada uma chave P-256 não comprimida de 65 bytes.');
  }
  if (privateBytes.length !== 32) {
    throw new Error('VAPID_PRIVATE_KEY inválida: esperado um escalar P-256 de 32 bytes.');
  }

  return crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: bytesToBase64Url(publicBytes.slice(1, 33)),
      y: bytesToBase64Url(publicBytes.slice(33, 65)),
      d: bytesToBase64Url(privateBytes)
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );
}

async function buildVapidAuthorization(endpoint: string): Promise<string> {
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY') || '';
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY') || '';
  const subject = Deno.env.get('VAPID_SUBJECT') || 'mailto:contato@kayamundi.com';

  const now = Math.floor(Date.now() / 1000);
  const header = bytesToBase64Url(
    encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))
  );
  const claims = bytesToBase64Url(
    encoder.encode(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: now + 12 * 60 * 60,
        sub: subject
      })
    )
  );

  const signingKey = await importVapidPrivateKey(publicKey, privateKey);
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signingKey,
    encoder.encode(`${header}.${claims}`)
  );

  return `vapid t=${header}.${claims}.${bytesToBase64Url(new Uint8Array(signature))}, k=${publicKey}`;
}

async function encryptPayload(
  p256dh: string,
  authSecret: string,
  plaintext: Uint8Array
): Promise<Uint8Array> {
  if (plaintext.length > MAX_PAYLOAD_BYTES) {
    throw new Error(`Payload de ${plaintext.length} bytes excede o limite de ${MAX_PAYLOAD_BYTES}.`);
  }

  const userPublicKey = base64UrlToBytes(p256dh);
  const auth = base64UrlToBytes(authSecret);

  if (userPublicKey.length !== 65 || userPublicKey[0] !== 4) {
    throw new Error('Chave p256dh da subscription inválida.');
  }
  if (auth.length < 16) {
    throw new Error('Auth secret da subscription inválido.');
  }

  const localKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const localPublicKey = new Uint8Array(
    await crypto.subtle.exportKey('raw', localKeyPair.publicKey)
  );
  const userKey = await crypto.subtle.importKey(
    'raw',
    userPublicKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: userKey },
      localKeyPair.privateKey,
      256
    )
  );

  const ikm = await hkdf(
    auth,
    sharedSecret,
    concat(encoder.encode('WebPush: info\0'), userPublicKey, localPublicKey),
    32
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const contentEncryptionKey = await hkdf(
    salt,
    ikm,
    encoder.encode('Content-Encoding: aes128gcm\0'),
    16
  );
  const nonce = await hkdf(
    salt,
    ikm,
    encoder.encode('Content-Encoding: nonce\0'),
    12
  );

  const aesKey = await crypto.subtle.importKey(
    'raw',
    contentEncryptionKey,
    'AES-GCM',
    false,
    ['encrypt']
  );
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce },
      aesKey,
      concat(plaintext, new Uint8Array([2]))
    )
  );

  // Cabeçalho aes128gcm: salt(16) | rs(4) | idlen(1) | chave do servidor(65)
  const recordSize = new Uint8Array([0, 0, 16, 0]); // 4096
  return concat(
    salt,
    recordSize,
    new Uint8Array([localPublicKey.length]),
    localPublicKey,
    ciphertext
  );
}

export async function sendWebPush(
  subscription: WebPushSubscription,
  payload: unknown
): Promise<WebPushSendResult> {
  if (!isWebPushConfigured()) {
    return {
      ok: false,
      status: 0,
      gone: false,
      error: 'VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY não configuradas nas Supabase Secrets.'
    };
  }

  try {
    const endpoint = String(subscription?.endpoint || '');
    const keys = subscription?.keys || {};

    if (!endpoint || !keys.p256dh || !keys.auth) {
      return {
        ok: false,
        status: 0,
        gone: false,
        error: 'Subscription web inválida (endpoint ou chaves ausentes).'
      };
    }

    const body = await encryptPayload(
      keys.p256dh,
      keys.auth,
      encoder.encode(JSON.stringify(payload))
    );

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: await buildVapidAuthorization(endpoint),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '86400',
        Urgency: 'high'
      },
      body
    });

    let responseBody = '';
    try {
      responseBody = await response.text();
    } catch (_) {
      // ignora corpo vazio/ilegível
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        gone: response.status === 404 || response.status === 410,
        error: responseBody || `HTTP ${response.status}`
      };
    }

    return { ok: true, status: response.status, gone: false };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      gone: false,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}
