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

      // Caso o projeto permita sessão imediata (sem confirmação obrigatória), garante o perfil no PostgreSQL
      if (data.session && data.user) {
        await client.from('profiles').upsert(
          {
            id: data.user.id,
            full_name: fullName.trim(),
            email: email.trim(),
            phone: phone.trim()
          },
          { onConflict: 'id' }
        );
      }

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
        .select('id, full_name, email, phone, travel_pace, accommodation_pref')
        .eq('id', user.id)
        .maybeSingle();

      if (error) {
        return {
          id: user.id,
          full_name: (user.user_metadata && user.user_metadata.full_name) || 'Viajante Kaya',
          email: user.email || '',
          phone: (user.user_metadata && user.user_metadata.phone) || '',
          travel_pace: 'Contemplativo & Sem pressa',
          accommodation_pref: 'Hotéis Boutique & Eco-lodges'
        };
      }

      if (!data) {
        const fallback = {
          id: user.id,
          full_name: (user.user_metadata && user.user_metadata.full_name) || 'Viajante Kaya',
          email: user.email || '',
          phone: (user.user_metadata && user.user_metadata.phone) || ''
        };
        await client.from('profiles').upsert(fallback, { onConflict: 'id' });
        return {
          ...fallback,
          travel_pace: 'Contemplativo & Sem pressa',
          accommodation_pref: 'Hotéis Boutique & Eco-lodges'
        };
      }

      return data;
    },

    async updateProfile(userId, { fullName, phone }) {
      ensureConfigured();
      const cleanName = fullName.trim();
      const cleanPhone = phone.trim();

      const { data, error } = await client
        .from('profiles')
        .update({
          full_name: cleanName,
          phone: cleanPhone
        })
        .eq('id', userId)
        .select('id, full_name, email, phone, travel_pace, accommodation_pref')
        .single();

      if (error) throw new Error(translateAuthError(error));

      await client.auth.updateUser({
        data: { full_name: cleanName, phone: cleanPhone }
      });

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
        console.warn('[KayaAuth] Erro ao buscar favoritos:', error.message);
        return [];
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
    }
  };
})();
