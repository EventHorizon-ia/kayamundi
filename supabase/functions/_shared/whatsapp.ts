// Integração oficial com WhatsApp Business Platform (Cloud API — Meta)
// Variáveis de ambiente necessárias (Supabase Secrets):
// - WHATSAPP_ACCESS_TOKEN
// - WHATSAPP_PHONE_NUMBER_ID
// - WHATSAPP_API_VERSION (ex.: v21.0)
// - WHATSAPP_TEMPLATE_LANG (padrão: pt_BR)
// - WHATSAPP_TEMPLATE_TRIP_PENDING
// - WHATSAPP_TEMPLATE_TRIP_REVIEWING
// - WHATSAPP_TEMPLATE_TRIP_APPROVED
// - WHATSAPP_TEMPLATE_TRIP_REJECTED
// - WHATSAPP_TEMPLATE_NEW_PACKAGE

export function isWhatsAppConfigured(): boolean {
  return Boolean(
    Deno.env.get('WHATSAPP_ACCESS_TOKEN') &&
      Deno.env.get('WHATSAPP_PHONE_NUMBER_ID')
  );
}

/**
 * Normaliza e valida telefone para formato internacional E.164 (sem '+').
 * Exemplos:
 *  "(11) 99999-8888" -> "5511999998888"
 *  "+55 11 99999-8888" -> "5511999998888"
 */
export function normalizePhoneE164(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;
  let digits = rawPhone.replace(/\D/g, '');
  if (!digits) return null;

  // Se for número brasileiro sem DDI (10 ou 11 dígitos), prefixa 55
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith('55')) {
    digits = `55${digits}`;
  }

  // Validação E.164 básica (entre 10 e 15 dígitos)
  if (digits.length < 10 || digits.length > 15) {
    return null;
  }

  return digits;
}

function getTemplateNameForType(type: string): string {
  const map: Record<string, string | undefined> = {
    trip_pending: Deno.env.get('WHATSAPP_TEMPLATE_TRIP_PENDING'),
    trip_reviewing: Deno.env.get('WHATSAPP_TEMPLATE_TRIP_REVIEWING'),
    trip_approved: Deno.env.get('WHATSAPP_TEMPLATE_TRIP_APPROVED'),
    trip_rejected: Deno.env.get('WHATSAPP_TEMPLATE_TRIP_REJECTED'),
    new_package: Deno.env.get('WHATSAPP_TEMPLATE_NEW_PACKAGE')
  };

  return (
    map[type] ||
    Deno.env.get('WHATSAPP_TEMPLATE_DEFAULT') ||
    `kaya_${type}`
  );
}

export interface WhatsAppSendInput {
  toPhone: string;
  clientName: string;
  notificationType: string;
  title: string;
  message: string;
  destinationOrPackage?: string;
}

export interface WhatsAppSendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
  payload: Record<string, unknown>;
}

export async function sendWhatsAppTemplate(input: WhatsAppSendInput): Promise<WhatsAppSendResult> {
  const accessToken = Deno.env.get('WHATSAPP_ACCESS_TOKEN') || '';
  const phoneNumberId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') || '';
  const apiVersion = Deno.env.get('WHATSAPP_API_VERSION') || 'v21.0';
  const languageCode = Deno.env.get('WHATSAPP_TEMPLATE_LANG') || 'pt_BR';

  const normalizedPhone = normalizePhoneE164(input.toPhone);
  if (!normalizedPhone) {
    return {
      ok: false,
      error: 'Número de telefone inválido para envio via WhatsApp (E.164).',
      payload: { rawPhone: input.toPhone }
    };
  }

  if (!accessToken || !phoneNumberId) {
    return {
      ok: false,
      error: 'Credenciais da API oficial do WhatsApp (Meta) não configuradas.',
      payload: { to: normalizedPhone }
    };
  }

  const templateName = getTemplateNameForType(input.notificationType);
  const firstName = (input.clientName || 'Viajante').trim().split(/\s+/)[0];

  // Modelo aprovado pela Meta com parâmetros padrão:
  // {{1}} = primeiro nome do cliente
  // {{2}} = nome do destino/pacote ou resumo
  const bodyParameters = [
    { type: 'text', text: firstName },
    { type: 'text', text: input.destinationOrPackage || input.title }
  ];

  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: normalizedPhone,
    type: 'template',
    template: {
      name: templateName,
      language: { code: languageCode },
      components: [
        {
          type: 'body',
          parameters: bodyParameters
        }
      ]
    }
  };

  try {
    const endpoint = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const json = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        error: json?.error?.message || `Meta API HTTP ${res.status}`,
        payload
      };
    }

    return {
      ok: true,
      messageId: json?.messages?.[0]?.id,
      payload
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      payload
    };
  }
}
