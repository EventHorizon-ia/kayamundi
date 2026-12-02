import { corsHeaders, jsonResponse, requireAdminUser } from '../_shared/supabaseAdmin.ts';

const ALLOWED_STATUSES = new Set([
  'Solicitação enviada',
  'Em análise',
  'Proposta enviada',
  'Confirmada',
  'Cancelada',
  'pending',
  'reviewing',
  'approved',
  'rejected'
]);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  const { error, status, adminClient } = await requireAdminUser(req);
  if (error || !adminClient) {
    return jsonResponse({ error }, status);
  }

  try {
    const body = await req.json();
    const tripId = typeof body?.trip_id === 'string' ? body.trip_id.trim() : '';
    const nextStatus = typeof body?.status === 'string' ? body.status.trim() : '';

    if (!tripId || !ALLOWED_STATUSES.has(nextStatus)) {
      return jsonResponse(
        { error: 'Parâmetros inválidos. Informe trip_id e status válido (pending, reviewing, approved, rejected).' },
        400
      );
    }

    const { data: currentTrip, error: fetchError } = await adminClient
      .from('trip_requests')
      .select('id, user_id, status, destination_name')
      .eq('id', tripId)
      .maybeSingle();

    if (fetchError || !currentTrip) {
      return jsonResponse({ error: 'Solicitação de viagem não encontrada.' }, 404);
    }

    // Evita atualização e notificações duplicadas se o status não mudou
    if (currentTrip.status === nextStatus) {
      return jsonResponse({
        updated: false,
        message: 'A solicitação já se encontra neste status.',
        trip: currentTrip
      });
    }

    const { data: updatedTrip, error: updateError } = await adminClient
      .from('trip_requests')
      .update({ status: nextStatus })
      .eq('id', tripId)
      .select('id, user_id, destination_id, destination_name, status, updated_at')
      .single();

    if (updateError) {
      return jsonResponse({ error: updateError.message }, 500);
    }

    // A notificação in-app é criada atomicamente pelo trigger `on_trip_request_notify` no PostgreSQL.
    // O disparo para Push e WhatsApp é acionado pelo Database Webhook em `notifications` (INSERT).
    return jsonResponse({
      updated: true,
      trip: updatedTrip
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Erro interno ao atualizar viagem.' },
      500
    );
  }
});
