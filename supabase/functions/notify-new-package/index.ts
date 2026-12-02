import { corsHeaders, jsonResponse, requireAdminUser } from '../_shared/supabaseAdmin.ts';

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
    const packageId = typeof body?.package_id === 'string' ? body.package_id.trim() : '';
    const target = body?.target === 'selected' ? 'selected' : 'all';
    const selectedUserIds: string[] = Array.isArray(body?.user_ids)
      ? body.user_ids.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
      : [];

    if (!packageId) {
      return jsonResponse({ error: 'package_id é obrigatório.' }, 400);
    }

    const { data: pkg, error: pkgError } = await adminClient
      .from('travel_packages')
      .select('id, slug, title, status, published_at')
      .eq('id', packageId)
      .maybeSingle();

    if (pkgError || !pkg) {
      return jsonResponse({ error: 'Pacote de viagem não encontrado.' }, 404);
    }

    // Notificar somente quando o pacote estiver publicado
    if (pkg.status !== 'published') {
      return jsonResponse(
        { error: 'O pacote precisa estar com status "published" antes de enviar notificações.' },
        409
      );
    }

    let recipientIds: string[] = [];

    if (target === 'selected') {
      if (selectedUserIds.length === 0) {
        return jsonResponse({ error: 'Selecione ao menos um cliente para envio direcionado.' }, 400);
      }
      recipientIds = Array.from(new Set(selectedUserIds));
    } else {
      const { data: clients, error: clientsErr } = await adminClient
        .from('profiles')
        .select('id')
        .eq('role', 'client');

      if (clientsErr) {
        return jsonResponse({ error: clientsErr.message }, 500);
      }
      recipientIds = (clients || []).map((c) => c.id);
    }

    if (recipientIds.length === 0) {
      return jsonResponse({ sent: 0, message: 'Nenhum cliente elegível encontrado.' });
    }

    const title = 'Novo pacote disponível!';
    const message = `A Kaya Mundi acaba de adicionar uma nova experiência de viagem: ${pkg.title}. Confira os detalhes no aplicativo!`;

    const rows = recipientIds.map((userId) => ({
      user_id: userId,
      title,
      message,
      type: 'new_package',
      related_package_id: pkg.id,
      // event_key determinístico garante que o mesmo cliente nunca receba notificação duplicada do mesmo pacote
      event_key: `package_published:${pkg.id}:${userId}`,
      metadata: {
        package_id: pkg.id,
        package_slug: pkg.slug,
        package_title: pkg.title
      }
    }));

    const { data: inserted, error: insertError } = await adminClient
      .from('notifications')
      .upsert(rows, { onConflict: 'event_key', ignoreDuplicates: true })
      .select('id, user_id');

    if (insertError) {
      return jsonResponse({ error: insertError.message }, 500);
    }

    return jsonResponse({
      package_id: pkg.id,
      package_title: pkg.title,
      targeted: recipientIds.length,
      created_notifications: inserted?.length || 0
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Erro interno ao notificar pacote.' },
      500
    );
  }
});
