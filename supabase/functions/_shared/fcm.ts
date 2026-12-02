// Firebase Cloud Messaging (FCM HTTP v1 API) para Android e iOS (via APNs no FCM)
// Credenciais devem estar exclusivamente nas Supabase Secrets:
// - FIREBASE_PROJECT_ID
// - FIREBASE_CLIENT_EMAIL
// - FIREBASE_PRIVATE_KEY

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const cleaned = pem
    .replace(/\\n/g, '\n')
    .replace('-----BEGIN PRIVATE KEY-----', '')
    .replace('-----END PRIVATE KEY-----', '')
    .replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getGoogleAccessToken(clientEmail: string, privateKeyPem: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600
    })
  );

  const signingInput = `${header}.${claimSet}`;
  const keyData = pemToArrayBuffer(privateKeyPem);

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyData,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );

  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt
    })
  });

  const tokenJson = await tokenRes.json();
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(`Falha ao autenticar no Firebase OAuth2: ${JSON.stringify(tokenJson)}`);
  }

  return tokenJson.access_token;
}

export interface PushPayload {
  token: string;
  platform: 'android' | 'ios' | 'web';
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface PushSendResult {
  ok: boolean;
  messageId?: string;
  invalidToken?: boolean;
  error?: string;
}

export function isFcmConfigured(): boolean {
  return Boolean(
    Deno.env.get('FIREBASE_PROJECT_ID') &&
      Deno.env.get('FIREBASE_CLIENT_EMAIL') &&
      Deno.env.get('FIREBASE_PRIVATE_KEY')
  );
}

export async function sendPushNotification(payload: PushPayload): Promise<PushSendResult> {
  const projectId = Deno.env.get('FIREBASE_PROJECT_ID') || '';
  const clientEmail = Deno.env.get('FIREBASE_CLIENT_EMAIL') || '';
  const privateKey = Deno.env.get('FIREBASE_PRIVATE_KEY') || '';

  if (!projectId || !clientEmail || !privateKey) {
    return {
      ok: false,
      error: 'Credenciais Firebase (FCM) não configuradas nas Supabase Secrets.'
    };
  }

  try {
    const accessToken = await getGoogleAccessToken(clientEmail, privateKey);
    const endpoint = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;

    const message: Record<string, unknown> = {
      token: payload.token,
      notification: {
        title: payload.title,
        body: payload.body
      },
      data: payload.data || {},
      android: {
        priority: 'high',
        notification: {
          channel_id: 'kaya_mundi_updates',
          sound: 'default'
        }
      },
      apns: {
        headers: {
          'apns-priority': '10'
        },
        payload: {
          aps: {
            alert: {
              title: payload.title,
              body: payload.body
            },
            sound: 'default',
            badge: 1
          }
        }
      }
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ message })
    });

    const json = await res.json();
    if (!res.ok) {
      const errorCode =
        json?.error?.details?.[0]?.errorCode ||
        json?.error?.status ||
        'FCM_ERROR';
      const invalidToken =
        errorCode === 'UNREGISTERED' ||
        errorCode === 'INVALID_ARGUMENT' ||
        (json?.error?.message || '').toLowerCase().includes('not a valid fcm registration token');

      return {
        ok: false,
        invalidToken,
        error: json?.error?.message || `HTTP ${res.status}`
      };
    }

    return {
      ok: true,
      messageId: json.name
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}
