(function () {
  const cfg = window.KAYA_SUPABASE_CONFIG || {};
  const url = (cfg.url || '').trim();
  const anonKey = (cfg.anonKey || '').trim();

  const isConfigured =
    Boolean(url) &&
    Boolean(anonKey) &&
    /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) &&
    typeof window.supabase !== 'undefined';

  const client = isConfigured
    ? window.supabase.createClient(url, anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storageKey: 'kaya_mundi_auth_session'
        }
      })
    : null;

  function translateAuthError(error) {
    if (!error) return 'Ocorreu um erro inesperado. Tente novamente.';
    const msg = (error.message || '').toLowerCase();

    if (msg.includes('invalid login credentials')) {
      return 'E-mail ou senha incorretos. Verifique seus dados e tente novamente.';
    }
    if (msg.includes('email not confirmed')) {
      return 'Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada.';
    }
    if (msg.includes('user already registered')) {
      return 'Já existe uma conta cadastrada com este e-mail.';
    }
    if (msg.includes('password should be at least')) {
      return 'A senha não atende aos requisitos mínimos de segurança.';
    }
    if (msg.includes('rate limit') || msg.includes('too many requests')) {
      return 'Muitas tentativas em sequência. Aguarde alguns instantes e tente novamente.';
    }
    if (msg.includes('network') || msg.includes('failed to fetch')) {
      return 'Não foi possível conectar ao servidor. Verifique sua conexão com a internet.';
    }
    if (error.code === 'PGRST116' || msg.includes('0 rows')) {
      return 'Perfil não encontrado para esta conta.';
    }
    if (error.code === '42501' || msg.includes('row-level security') || msg.includes('permission denied')) {
      return 'Você não tem permissão para acessar ou alterar este registro.';
    }
    return error.message || 'Não foi possível concluir a operação.';
  }

  function ensureConfigured() {
    if (!client) {
      throw new Error(
        'Credenciais do Supabase não configuradas. Preencha url e anonKey em supabase-config.js.'
      );
    }
  }

  window.KayaAuth = {
    isConfigured() {
      return Boolean(client);
    },

    onAuthStateChange(callback) {
      if (!client) return { data: { subscription: { unsubscribe() {} } } };
      return client.auth.onAuthStateChange(callback);
    },

    async getSession() {
      if (!client) return null;
      const { data, error } = await client.auth.getSession();
      if (error) return null;
      return data.session || null;
    },

    async signUp({ fullName, email, phone, password }) {
      ensureConfigured();
      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: window.location.origin + window.location.pathname,
          data: {
            full_name: fullName.trim(),
            phone: phone.trim()
          }
        }
      });

      if (error) throw new Error(translateAuthError(error));

      return {
        user: data.user,
        session: data.session,
        needsEmailConfirmation: Boolean(data.user && !data.session)
      };
    },

    async signIn({ email, password }) {
      ensureConfigured();
      const { data, error } = await client.auth.signInWithPassword({
        email: email.trim(),
        password
      });

      if (error) throw new Error(translateAuthError(error));
      return data;
    },

    async resetPassword(email) {
      ensureConfigured();
      const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin + window.location.pathname
      });
      if (error) throw new Error(translateAuthError(error));
    },

    async signOut() {
      if (!client) return;
      const { error } = await client.auth.signOut();
      if (error) throw new Error(translateAuthError(error));
    },

    async getProfile(user) {
      if (!client || !user) return null;
      const { data, error } = await client
        .from('profiles')
        .select('id, full_name, email, phone, travel_pace, accommodation_pref, role, push_opt_in, whatsapp_opt_in')
        .eq('id', user.id)
        .maybeSingle();

      if (error) {
        throw new Error(translateAuthError(error));
      }

      return data || null;
    },

    async updateProfile(userId, { fullName, phone }) {
      ensureConfigured();
      if (!userId) {
        throw new Error('Usuário não autenticado.');
      }

      const cleanName = String(fullName || '').trim();
      const cleanPhone = String(phone || '').trim();

      if (cleanName.length < 3) {
        throw new Error('Informe seu nome completo.');
      }
      if (cleanPhone.replace(/\D/g, '').length < 10) {
        throw new Error('Informe um telefone válido com DDD.');
      }

      const { data, error } = await client
        .from('profiles')
        .update({
          full_name: cleanName,
          phone: cleanPhone
        })
        .eq('id', userId)
        .select('id, full_name, email, phone, travel_pace, accommodation_pref, role, push_opt_in, whatsapp_opt_in')
        .single();

      if (error) throw new Error(translateAuthError(error));
      if (!data) {
        throw new Error('Não foi possível confirmar os dados atualizados do perfil.');
      }

      const { error: authError } = await client.auth.updateUser({
        data: { full_name: cleanName, phone: cleanPhone }
      });
      if (authError) {
        console.warn('[KayaAuth] Perfil salvo no banco, mas houve falha ao sincronizar metadados do Auth:', authError.message);
      }

      return data;
    },

    async updateNotificationPreferences(userId, { pushOptIn, whatsappOptIn }) {
      ensureConfigured();
      if (!userId) {
        throw new Error('Usuário não autenticado.');
      }

      const payload = {};
      if (typeof pushOptIn === 'boolean') payload.push_opt_in = pushOptIn;
      if (typeof whatsappOptIn === 'boolean') payload.whatsapp_opt_in = whatsappOptIn;

      const { data, error } = await client
        .from('profiles')
        .update(payload)
        .eq('id', userId)
        .select('id, full_name, email, phone, travel_pace, accommodation_pref, role, push_opt_in, whatsapp_opt_in')
        .single();

      if (error) throw new Error(translateAuthError(error));
      return data;
    },

    // ----------------------------------------------------------------
    // Favoritos — integração com public.favorites
    // ----------------------------------------------------------------

    async getFavorites(userId) {
      if (!client || !userId) return [];
      const { data, error } = await client
        .from('favorites')
        .select('destination_id')
        .eq('user_id', userId);

      if (error) {
        throw new Error(translateAuthError(error));
      }
      return (data || []).map((row) => row.destination_id);
    },

    async addFavorite(userId, destinationId) {
      ensureConfigured();
      const { error } = await client
        .from('favorites')
        .insert({ user_id: userId, destination_id: destinationId });

      if (error && error.code !== '23505') {
        // 23505 = unique_violation (já favoritado — ignora silenciosamente)
        console.warn('[KayaAuth] Erro ao adicionar favorito:', error.message);
        throw new Error('Não foi possível salvar o favorito. Tente novamente.');
      }
    },

    async removeFavorite(userId, destinationId) {
      ensureConfigured();
      const { error } = await client
        .from('favorites')
        .delete()
        .eq('user_id', userId)
        .eq('destination_id', destinationId);

      if (error) {
        console.warn('[KayaAuth] Erro ao remover favorito:', error.message);
        throw new Error('Não foi possível remover o favorito. Tente novamente.');
      }
    },

    // ----------------------------------------------------------------
    // Solicitações de viagem — integração com public.trip_requests
    // ----------------------------------------------------------------

    async getTripRequests(userId) {
      if (!client || !userId) return [];
      const { data, error } = await client
        .from('trip_requests')
        .select('id, destination_id, date_range, travelers, notes, status, designer, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) {
        throw new Error(translateAuthError(error));
      }
      return data || [];
    },

    async createTripRequest(userId, { destinationId, dateRange, travelers, notes }) {
      ensureConfigured();
      if (!userId) {
        throw new Error('Usuário não autenticado.');
      }

      const cleanDestId = String(destinationId || '').trim();
      const cleanDateRange = String(dateRange || '').trim();
      const cleanTravelers = String(travelers || '').trim();
      const cleanNotes = String(notes || '').trim();

      if (!cleanDestId) {
        throw new Error('Destino inválido para solicitação.');
      }
      if (!cleanDateRange) {
        throw new Error('Informe o período desejado.');
      }
      if (!cleanTravelers) {
        throw new Error('Informe o número de viajantes.');
      }

      const { data, error } = await client
        .from('trip_requests')
        .insert({
          user_id: userId,
          destination_id: cleanDestId,
          date_range: cleanDateRange,
          travelers: cleanTravelers,
          notes: cleanNotes || null,
          status: 'Solicitação enviada'
        })
        .select('id, destination_id, date_range, travelers, notes, status, designer, created_at')
        .single();

      if (error) throw new Error(translateAuthError(error));
      if (!data) {
        throw new Error('Não foi possível confirmar o registro da solicitação.');
      }
      return data;
    },

    // ----------------------------------------------------------------
    // Catálogo público — destinos e experiências no Supabase
    // ----------------------------------------------------------------

    async getCatalog() {
      ensureConfigured();
      const [destRes, expRes] = await Promise.all([
        client
          .from('destinations')
          .select('*')
          .eq('active', true)
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true }),
        client
          .from('experiences')
          .select('*')
          .eq('active', true)
          .order('sort_order', { ascending: true })
          .order('title', { ascending: true })
      ]);

      if (destRes.error) throw new Error(translateAuthError(destRes.error));
      if (expRes.error) throw new Error(translateAuthError(expRes.error));

      const destinations = (destRes.data || []).map((d) => ({
        id: d.id,
        name: d.name,
        country: d.country,
        region: d.region,
        featured: Boolean(d.featured),
        authorial: Boolean(d.authorial),
        badge: d.badge || 'Viagem Autoral',
        days: d.days,
        bestPeriod: d.best_period || '',
        priceFrom: d.price_from || '',
        styles: Array.isArray(d.styles) ? d.styles : [],
        shortDesc: d.short_desc || '',
        heroImage: d.hero_image || '',
        gallery: Array.isArray(d.gallery) ? d.gallery : [],
        experienceDesc: d.experience_desc || '',
        included: Array.isArray(d.included) ? d.included : [],
        accommodation: d.accommodation || { title: '', desc: '' },
        transport: d.transport || { title: '', desc: '' },
        tours: d.tours || { title: '', desc: '' },
        itinerary: Array.isArray(d.itinerary) ? d.itinerary : []
      }));

      const experiences = (expRes.data || []).map((e) => ({
        id: e.id,
        destId: e.destination_id,
        kicker: e.kicker || '',
        title: e.title || '',
        sub: e.sub || '',
        image: e.image || ''
      }));

      return { destinations, experiences };
    },

    // ----------------------------------------------------------------
    // Central de Notificações — public.notifications + Realtime
    // ----------------------------------------------------------------

    async getNotifications(userId) {
      if (!client || !userId) return { data: [], error: null };
      const { data, error } = await client
        .from('notifications')
        .select('id, user_id, title, message, type, related_trip_id, related_package_id, is_read, read_at, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) {
        console.warn('[KayaAuth] Erro ao buscar notificações:', error.message);
        return { data: [], error: error.message };
      }
      return { data: data || [], error: null };
    },

    async markNotificationRead(userId, notificationId) {
      ensureConfigured();
      const { error } = await client
        .from('notifications')
        .update({
          is_read: true,
          read_at: new Date().toISOString()
        })
        .eq('id', notificationId)
        .eq('user_id', userId);

      if (error) {
        console.warn('[KayaAuth] Erro ao marcar notificação como lida:', error.message);
        throw new Error('Não foi possível atualizar a notificação.');
      }
    },

    async markAllNotificationsRead(userId) {
      ensureConfigured();
      const { error } = await client
        .from('notifications')
        .update({
          is_read: true,
          read_at: new Date().toISOString()
        })
        .eq('user_id', userId)
        .eq('is_read', false);

      if (error) {
        console.warn('[KayaAuth] Erro ao marcar todas como lidas:', error.message);
        throw new Error('Não foi possível marcar todas as notificações como lidas.');
      }
    },

    subscribeNotifications(userId, { onInsert, onUpdate } = {}) {
      if (!client || !userId) return () => {};

      const channelName = `kaya-notifications-${userId}`;
      const channel = client
        .channel(channelName)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'notifications',
            filter: `user_id=eq.${userId}`
          },
          (payload) => {
            if (typeof onInsert === 'function' && payload.new) {
              onInsert(payload.new);
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'notifications',
            filter: `user_id=eq.${userId}`
          },
          (payload) => {
            if (typeof onUpdate === 'function' && payload.new) {
              onUpdate(payload.new);
            }
          }
        )
        .subscribe();

      return () => {
        try {
          client.removeChannel(channel);
        } catch (_) {
          // ignora erro ao remover canal
        }
      };
    },

    // ----------------------------------------------------------------
    // Tokens de Push (Android / iOS / Web) — public.device_tokens
    // ----------------------------------------------------------------

    async registerDeviceToken(userId, { token, platform, deviceId = null, appVersion = null }) {
      if (!client || !userId || !token) return;

      const cleanToken = String(token).trim();

      // No Web Push a subscription pode mudar (ex.: renovação automática do navegador).
      // Desativamos o token antigo do mesmo dispositivo para não enviar em duplicidade.
      if (platform === 'web' && deviceId) {
        const { error: cleanupError } = await client
          .from('device_tokens')
          .update({ is_active: false })
          .eq('user_id', userId)
          .eq('platform', 'web')
          .eq('device_id', deviceId)
          .neq('token', cleanToken);

        if (cleanupError) {
          console.warn('[KayaAuth] Erro ao desativar subscription web antiga:', cleanupError.message);
        }
      }

      const { error } = await client
        .from('device_tokens')
        .upsert(
          {
            user_id: userId,
            token: cleanToken,
            platform,
            device_id: deviceId,
            app_version: appVersion,
            is_active: true,
            last_seen_at: new Date().toISOString()
          },
          { onConflict: 'user_id,token' }
        );

      if (error) {
        console.warn('[KayaAuth] Erro ao registrar token de push:', error.message);
        return false;
      }

      return true;
    },

    async deactivateDeviceToken(userId, token) {
      if (!client || !userId || !token) return;
      await client
        .from('device_tokens')
        .update({ is_active: false })
        .eq('user_id', userId)
        .eq('token', token);
    }
  };

  window.KayaAdmin = {
    async getAllTripRequests() {
      ensureConfigured();
      const { data: requests, error } = await client
        .from('trip_requests')
        .select('id, user_id, destination_id, date_range, travelers, notes, status, designer, created_at, updated_at')
        .order('created_at', { ascending: false });

      if (error) throw new Error(translateAuthError(error));

      const rows = requests || [];
      const userIds = Array.from(new Set(rows.map((r) => r.user_id).filter(Boolean)));
      let profilesById = {};

      if (userIds.length) {
        const { data: profiles, error: profilesError } = await client
          .from('profiles')
          .select('id, full_name, email, phone')
          .in('id', userIds);

        if (profilesError) throw new Error(translateAuthError(profilesError));
        profilesById = (profiles || []).reduce((acc, p) => {
          acc[p.id] = p;
          return acc;
        }, {});
      }

      return rows.map((row) => ({
        ...row,
        client_profile: profilesById[row.user_id] || null
      }));
    },

    async updateTripRequest(id, { status, designer, notes }) {
      ensureConfigured();
      if (!id) throw new Error('ID da solicitação inválido.');

      const { data, error } = await client
        .from('trip_requests')
        .update({
          status: String(status || '').trim(),
          designer: String(designer || '').trim() || 'Equipe Kaya Mundi',
          notes: String(notes || '').trim() || null
        })
        .eq('id', id)
        .select('id, user_id, destination_id, date_range, travelers, notes, status, designer, created_at, updated_at')
        .single();

      if (error) throw new Error(translateAuthError(error));
      return data;
    },

    async getDestinations() {
      ensureConfigured();
      const { data, error } = await client
        .from('destinations')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true });

      if (error) throw new Error(translateAuthError(error));
      return data || [];
    },

    async upsertDestination(payload) {
      ensureConfigured();
      const { data, error } = await client
        .from('destinations')
        .upsert(payload, { onConflict: 'id' })
        .select('*')
        .single();

      if (error) throw new Error(translateAuthError(error));
      return data;
    },

    async deleteDestination(id) {
      ensureConfigured();
      const { error } = await client.from('destinations').delete().eq('id', id);
      if (error) throw new Error(translateAuthError(error));
    },

    async getExperiences() {
      ensureConfigured();
      const { data, error } = await client
        .from('experiences')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('title', { ascending: true });

      if (error) throw new Error(translateAuthError(error));
      return data || [];
    },

    async upsertExperience(payload) {
      ensureConfigured();
      const { data, error } = await client
        .from('experiences')
        .upsert(payload, { onConflict: 'id' })
        .select('*')
        .single();

      if (error) throw new Error(translateAuthError(error));
      return data;
    },

    async deleteExperience(id) {
      ensureConfigured();
      const { error } = await client.from('experiences').delete().eq('id', id);
      if (error) throw new Error(translateAuthError(error));
    },

    async seedCatalog({ destinations = [], experiences = [] }) {
      ensureConfigured();

      if (destinations.length) {
        const destRows = destinations.map((d, idx) => ({
          id: d.id,
          name: d.name,
          country: d.country,
          region: d.region,
          featured: Boolean(d.featured),
          authorial: Boolean(d.authorial),
          badge: d.badge || 'Viagem Autoral',
          days: d.days,
          best_period: d.bestPeriod || '',
          price_from: d.priceFrom || '',
          styles: Array.isArray(d.styles) ? d.styles : [],
          short_desc: d.shortDesc || '',
          hero_image: d.heroImage || '',
          gallery: Array.isArray(d.gallery) ? d.gallery : [],
          experience_desc: d.experienceDesc || '',
          included: Array.isArray(d.included) ? d.included : [],
          accommodation: d.accommodation || {},
          transport: d.transport || {},
          tours: d.tours || {},
          itinerary: Array.isArray(d.itinerary) ? d.itinerary : [],
          active: true,
          sort_order: idx + 1
        }));

        const { error: destErr } = await client
          .from('destinations')
          .upsert(destRows, { onConflict: 'id' });
        if (destErr) throw new Error(translateAuthError(destErr));
      }

      if (experiences.length) {
        const expRows = experiences.map((e, idx) => ({
          id: e.id,
          destination_id: e.destId,
          kicker: e.kicker || '',
          title: e.title || '',
          sub: e.sub || '',
          image: e.image || '',
          active: true,
          sort_order: idx + 1
        }));

        const { error: expErr } = await client
          .from('experiences')
          .upsert(expRows, { onConflict: 'id' });
        if (expErr) throw new Error(translateAuthError(expErr));
      }
    },

    async getTravelPackages() {
      ensureConfigured();
      const { data, error } = await client
        .from('travel_packages')
        .select('id, slug, title, subtitle, country, region, description, status, published_at, created_at')
        .order('created_at', { ascending: false });

      if (error) throw new Error(translateAuthError(error));
      return data || [];
    },

    async saveTravelPackage({ title, subtitle, country, region, description, status = 'published' }) {
      ensureConfigured();
      const cleanTitle = String(title || '').trim();
      if (!cleanTitle) throw new Error('Informe o título do pacote.');

      const slugBase = cleanTitle
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const slug = `${slugBase || 'pacote'}-${Date.now().toString(36)}`;

      const { data, error } = await client
        .from('travel_packages')
        .insert({
          slug,
          title: cleanTitle,
          subtitle: String(subtitle || '').trim() || null,
          country: String(country || '').trim() || null,
          region: String(region || '').trim() || null,
          description: String(description || '').trim() || null,
          status,
          published_at: status === 'published' ? new Date().toISOString() : null
        })
        .select('id, slug, title, subtitle, country, region, description, status, published_at, created_at')
        .single();

      if (error) throw new Error(translateAuthError(error));
      return data;
    },

    async updateTravelPackage(packageId, { title, subtitle, country, region, description }) {
      ensureConfigured();
      if (!packageId) throw new Error('ID do pacote inválido.');

      const cleanTitle = String(title || '').trim();
      if (!cleanTitle) throw new Error('Informe o título do pacote.');

      const { data, error } = await client
        .from('travel_packages')
        .update({
          title: cleanTitle,
          subtitle: String(subtitle || '').trim() || null,
          country: String(country || '').trim() || null,
          region: String(region || '').trim() || null,
          description: String(description || '').trim() || null
        })
        .eq('id', packageId)
        .select('id, slug, title, subtitle, country, region, description, status, published_at, created_at')
        .single();

      if (error) throw new Error(translateAuthError(error));
      return data;
    },

    async publishTravelPackage(packageId) {
      ensureConfigured();
      const { data, error } = await client
        .from('travel_packages')
        .update({
          status: 'published',
          published_at: new Date().toISOString()
        })
        .eq('id', packageId)
        .select('id, slug, title, subtitle, country, region, description, status, published_at, created_at')
        .single();

      if (error) throw new Error(translateAuthError(error));
      return data;
    },

    async notifyNewPackage(packageId, target = 'all', userIds = []) {
      ensureConfigured();
      const { data, error } = await client.functions.invoke('notify-new-package', {
        body: {
          package_id: packageId,
          target,
          user_ids: userIds
        }
      });

      if (error) {
        throw new Error(error.message || 'Não foi possível disparar a notificação do pacote.');
      }
      if (data && data.error) {
        throw new Error(data.error);
      }
      return data;
    }
  };
})();
