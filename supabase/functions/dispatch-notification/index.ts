import { corsHeaders, getSupabaseAdmin, jsonResponse } from '../_shared/supabaseAdmin.ts';
import { isFcmConfigured, sendPushNotification } from '../_shared/fcm.ts';
import { isWhatsAppConfigured, normalizePhoneE164, sendWhatsAppTemplate } from '../_shared/whatsapp.ts';

interface NotificationRow {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: string;
  related_trip_id: string | null;
  related_package_id: string | null;
  metadata: Record<string, unknown> | null;
}

function isAuthorizedDispatcher(req: Request): boolean {
  const webhookSecret = Deno.env.get('NOTIFICATION_WEBHOOK_SECRET');
  const incomingSecret = req.headers.get('x-webhook-secret');
  if (webhookSecret && incomingSecret && incomingSecret === webhookSecret) {
    return true;
  }

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authHeader = req.headers.get('Authorization') || '';
  const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (serviceKey && bearerToken && bearerToken === serviceKey) {
    return true;
  }

  return false;
}

async function acquireDeliveryLock(
  admin: ReturnType<typeof getSupabaseAdmin>,
  notificationId: string,
  userId: string,
  channel: 'push' | 'whatsapp',
  provider: string
): Promise<boolean> {
  const { error } = await admin.from('notification_deliveries').insert({
    notification_id: notificationId,
    user_id: userId,
    channel,
    status: 'processing',
    provider
  });

  if (error) {
    // 23505 = unique_violation -> canal já processado para esta notificação (evita duplicidade)
    if (error.code === '23505') return false;
    throw error;
  }
  return true;
}

async function finalizeDelivery(
  admin: ReturnType<typeof getSupabaseAdmin>,
  notificationId: string,
  channel: 'push' | 'whatsapp',
  update: {
    status: 'sent' | 'failed' | 'skipped';
    provider_message_id?: string | null;
    error_message?: string | null;
    payload?: Record<string, unknown>;
  }
) {
  await admin
    .from('notification_deliveries')
    .update({
      status: update.status,
      provider_message_id: update.provider_message_id || null,
      error_message: update.error_message || null,
      payload: update.payload || {}
    })
    .eq('notification_id', notificationId)
    .eq('channel', channel);
}

async function processPushChannel(
  admin: ReturnType<typeof getSupabaseAdmin>,
  notification: NotificationRow,
  pushOptIn: boolean
) {
  const acquired = await acquireDeliveryLock(admin, notification.id, notification.user_id, 'push', 'fcm');
  if (!acquired) {
    return { channel: 'push', status: 'duplicate_skipped' };
  }

  if (!pushOptIn) {
    await finalizeDelivery(admin, notification.id, 'push', {
      status: 'skipped',
      error_message: 'Cliente optou por não receber notificações push.'
    });
    return { channel: 'push', status: 'skipped' };
  }

  if (!isFcmConfigured()) {
    await finalizeDelivery(admin, notification.id, 'push', {
      status: 'skipped',
      error_message: 'Credenciais FCM ainda não configuradas nas Supabase Secrets.'
    });
    return { channel: 'push', status: 'skipped_unconfigured' };
  }

  const { data: tokens, error: tokenErr } = await admin
    .from('device_tokens')
    .select('id, token, platform')
    .eq('user_id', notification.user_id)
    .eq('is_active', true);

  if (tokenErr || !tokens || tokens.length === 0) {
    await finalizeDelivery(admin, notification.id, 'push', {
      status: 'skipped',
      error_message: 'Nenhum dispositivo ativo registrado para este usuário.'
    });
    return { channel: 'push', status: 'skipped_no_tokens' };
  }

  const results = await Promise.all(
    tokens.map(async (device) => {
      const res = await sendPushNotification({
        token: device.token,
        platform: device.platform,
        title: notification.title,
        body: notification.message,
        data: {
          notification_id: notification.id,
          type: notification.type,
          related_trip_id: notification.related_trip_id || '',
          related_package_id: notification.related_package_id || ''
        }
      });

      if (res.invalidToken) {
        await admin
          .from('device_tokens')
          .update({ is_active: false })
          .eq('id', device.id);
      }

      return { deviceId: device.id, platform: device.platform, ...res };
    })
  );

  const succeeded = results.filter((r) => r.ok);
  const failed = results.filter((r) => !r.ok);

  if (succeeded.length > 0) {
    await finalizeDelivery(admin, notification.id, 'push', {
      status: 'sent',
      provider_message_id: succeeded.map((s) => s.messageId).filter(Boolean).join(','),
      error_message: failed.length ? `${failed.length} dispositivo(s) falharam` : null,
      payload: { totalDevices: tokens.length, sent: succeeded.length, failed: failed.length }
    });
    return { channel: 'push', status: 'sent', sent: succeeded.length };
  }

  await finalizeDelivery(admin, notification.id, 'push', {
    status: 'failed',
    error_message: failed.map((f) => f.error).filter(Boolean).join(' | '),
    payload: { totalDevices: tokens.length, failed: failed.length }
  });
  return { channel: 'push', status: 'failed' };
}

async function processWhatsAppChannel(
  admin: ReturnType<typeof getSupabaseAdmin>,
  notification: NotificationRow,
  profile: { full_name: string; phone: string | null; whatsapp_opt_in: boolean }
) {
  const acquired = await acquireDeliveryLock(
    admin,
    notification.id,
    notification.user_id,
    'whatsapp',
    'meta_whatsapp'
  );
  if (!acquired) {
    return { channel: 'whatsapp', status: 'duplicate_skipped' };
  }

  if (!profile.whatsapp_opt_in) {
    await finalizeDelivery(admin, notification.id, 'whatsapp', {
      status: 'skipped',
      error_message: 'Cliente não consentiu com recebimento de mensagens via WhatsApp.'
    });
    return { channel: 'whatsapp', status: 'skipped_opt_out' };
  }

  const normalizedPhone = normalizePhoneE164(profile.phone);
  if (!normalizedPhone) {
    await finalizeDelivery(admin, notification.id, 'whatsapp', {
      status: 'skipped',
      error_message: 'Telefone ausente ou inválido no perfil do cliente.'
    });
    return { channel: 'whatsapp', status: 'skipped_invalid_phone' };
  }

  if (!isWhatsAppConfigured()) {
    await finalizeDelivery(admin, notification.id, 'whatsapp', {
      status: 'skipped',
      error_message: 'Credenciais da Meta WhatsApp Cloud API não configuradas nas Supabase Secrets.',
      payload: { to: normalizedPhone }
    });
    return { channel: 'whatsapp', status: 'skipped_unconfigured' };
  }

  const meta = notification.metadata || {};
  const destinationOrPackage =
    (typeof meta.destination_name === 'string' && meta.destination_name) ||
    (typeof meta.package_title === 'string' && meta.package_title) ||
    notification.title;

  const waResult = await sendWhatsAppTemplate({
    toPhone: normalizedPhone,
    clientName: profile.full_name,
    notificationType: notification.type,
    title: notification.title,
    message: notification.message,
    destinationOrPackage
  });

  await finalizeDelivery(admin, notification.id, 'whatsapp', {
    status: waResult.ok ? 'sent' : 'failed',
    provider_message_id: waResult.messageId || null,
    error_message: waResult.error || null,
    payload: waResult.payload
  });

  return { channel: 'whatsapp', status: waResult.ok ? 'sent' : 'failed' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  if (!isAuthorizedDispatcher(req)) {
    return jsonResponse({ error: 'Não autorizado para disparar notificações.' }, 401);
  }

  try {
    const body = await req.json();
    const notificationId: string | undefined = body?.record?.id || body?.notification_id;

    if (!notificationId) {
      return jsonResponse({ error: 'notification_id ausente no payload.' }, 400);
    }

    const admin = getSupabaseAdmin();

    const { data: notification, error: notifError } = await admin
      .from('notifications')
      .select('id, user_id, title, message, type, related_trip_id, related_package_id, metadata')
      .eq('id', notificationId)
      .maybeSingle();

    if (notifError || !notification) {
      return jsonResponse({ error: 'Notificação não encontrada.' }, 404);
    }

    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('full_name, phone, whatsapp_opt_in, push_opt_in')
      .eq('id', notification.user_id)
      .maybeSingle();

    if (profileError || !profile) {
      return jsonResponse({ error: 'Perfil do destinatário não encontrado.' }, 404);
    }

    // Execução independente: falha no WhatsApp nunca bloqueia Push (e vice-versa)
    const [pushOutcome, whatsappOutcome] = await Promise.allSettled([
      processPushChannel(admin, notification, profile.push_opt_in !== false),
      processWhatsAppChannel(admin, notification, {
        full_name: profile.full_name,
        phone: profile.phone,
        whatsapp_opt_in: profile.whatsapp_opt_in !== false
      })
    ]);

    return jsonResponse({
      notification_id: notification.id,
      push:
        pushOutcome.status === 'fulfilled'
          ? pushOutcome.value
          : { channel: 'push', status: 'error', error: String(pushOutcome.reason) },
      whatsapp:
        whatsappOutcome.status === 'fulfilled'
          ? whatsappOutcome.value
          : { channel: 'whatsapp', status: 'error', error: String(whatsappOutcome.reason) }
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Erro interno no dispatcher.' },
      500
    );
  }
});
