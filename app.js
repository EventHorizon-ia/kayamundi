(function () {
  const { regions, styles } = window.KAYA_DATA;
  const Auth = window.KayaAuth;
  const Push = window.KayaPush;

  const PRIVATE_TABS = new Set(['trips', 'favorites', 'profile']);

  const state = {
    activeTab: 'home',
    exploreQuery: '',
    selectedRegion: 'Todos',
    selectedStyle: null,
    destinations: [],
    experiences: [],
    catalogLoading: true,
    catalogError: '',
    favorites: new Set(),
    favoritesError: '',
    myTrips: [],
    tripsError: '',
    notifications: [],
    notificationsLoading: false,
    notificationsError: '',
    notificationsOpen: false,
    notificationsUnsubscribe: null,
    activeDetailId: null,
    session: null,
    profile: null,
    profileError: '',
    authView: 'welcome', // 'welcome' | 'login' | 'register' | 'recovery' | 'confirm'
    authOpen: false,
    authLoading: false,
    authError: '',
    authSuccess: '',
    authPendingTab: null,
    confirmEmail: '',
    showPassword: {
      login: false,
      register: false,
      registerConfirm: false
    },
    registerDraft: {
      fullName: '',
      email: '',
      phone: '',
      password: '',
      confirmPassword: ''
    },
    loginDraft: {
      email: '',
      password: ''
    }
  };

  const els = {
    desktopStage: document.getElementById('desktopStage'),
    toggleFrameBtn: document.getElementById('toggleFrameBtn'),
    screenContainer: document.getElementById('screenContainer'),
    authOverlay: document.getElementById('authOverlay'),
    detailOverlay: document.getElementById('detailOverlay'),
    notificationsOverlay: document.getElementById('notificationsOverlay'),
    sheetBackdrop: document.getElementById('sheetBackdrop'),
    bottomSheet: document.getElementById('bottomSheet'),
    lightbox: document.getElementById('lightbox'),
    toast: document.getElementById('toast'),
    bottomNav: document.getElementById('bottomNav')
  };

  let toastTimer = null;

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('is-visible');
    }, 2600);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getDestById(id) {
    return state.destinations.find((d) => d.id === id);
  }

  async function loadCatalog() {
    state.catalogLoading = true;
    state.catalogError = '';
    try {
      // Sempre usa data.js como fonte de verdade (viagens, imagens, itinerários)
      const localData = window.KAYA_DATA || {};
      const localDests = Array.isArray(localData.destinations) ? localData.destinations : [];

      // Tenta sobrescrever apenas os preços com o que foi editado no painel admin
      try {
        const { destinations: dbDests } = await Auth.getCatalog();
        const priceMap = {};
        (dbDests || []).forEach((d) => {
          if (d.id && d.priceFrom) priceMap[d.id] = d.priceFrom;
        });
        state.destinations = localDests.map((d) => ({
          ...d,
          priceFrom: priceMap[d.id] || d.priceFrom
        }));
      } catch {
        state.destinations = localDests;
      }

      state.experiences = Array.isArray(localData.experiences) ? localData.experiences : [];
    } catch (err) {
      state.catalogError =
        (err && err.message) || 'Não foi possível carregar o catálogo de destinos.';
    } finally {
      state.catalogLoading = false;
    }
  }

  function getFirstName() {
    const full = (state.profile && state.profile.full_name) || '';
    const first = full.trim().split(/\s+/)[0];
    return first || 'Viajante';
  }

  function getInitials(name) {
    const parts = (name || 'KM').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  async function loadUserData(user) {
    if (!user) {
      state.profile = null;
      state.profileError = '';
      state.favorites = new Set();
      state.favoritesError = '';
      state.myTrips = [];
      state.tripsError = '';
      return;
    }

    const [profileRes, favRes, tripsRes] = await Promise.allSettled([
      Auth.getProfile(user),
      Auth.getFavorites(user.id),
      Auth.getTripRequests(user.id)
    ]);

    if (profileRes.status === 'fulfilled') {
      state.profile = profileRes.value;
      state.profileError = '';
    } else {
      state.profile = null;
      state.profileError =
        (profileRes.reason && profileRes.reason.message) ||
        'Não foi possível carregar seu perfil.';
    }

    if (favRes.status === 'fulfilled') {
      state.favorites = new Set(favRes.value);
      state.favoritesError = '';
    } else {
      state.favoritesError =
        (favRes.reason && favRes.reason.message) ||
        'Não foi possível carregar seus favoritos.';
    }

    if (tripsRes.status === 'fulfilled') {
      state.myTrips = tripsRes.value;
      state.tripsError = '';
    } else {
      state.tripsError =
        (tripsRes.reason && tripsRes.reason.message) ||
        'Não foi possível carregar suas solicitações de viagem.';
    }
  }

  function heartSvg(filled) {
    return filled
      ? `<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8"><path d="M12 20.5s-7.5-4.7-9.2-9.2C1.6 8 3.6 4.5 7 4.5c2 0 3.7 1.1 5 2.7 1.3-1.6 3-2.7 5-2.7 3.4 0 5.4 3.5 4.2 6.8-1.7 4.5-9.2 9.2-9.2 9.2Z"/></svg>`
      : `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 20.5s-7.5-4.7-9.2-9.2C1.6 8 3.6 4.5 7 4.5c2 0 3.7 1.1 5 2.7 1.3-1.6 3-2.7 5-2.7 3.4 0 5.4 3.5 4.2 6.8-1.7 4.5-9.2 9.2-9.2 9.2Z"/></svg>`;
  }

  function eyeSvg(visible) {
    return visible
      ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
      : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z"/><circle cx="12" cy="12" r="3"/></svg>`;
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  }

  function checkPasswordRules(pw) {
    return {
      minLen: pw.length >= 8,
      upper: /[A-Z]/.test(pw),
      lower: /[a-z]/.test(pw),
      number: /\d/.test(pw)
    };
  }

  const isPwaInstalled =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  document.body.classList.toggle('is-preview-mode', !isPwaInstalled);
  let triggerPwaInstall = null;

  function openAuth(view = 'welcome', message = '') {
    if (!isPwaInstalled) {
      if (triggerPwaInstall) {
        triggerPwaInstall(
          message || 'Baixe o aplicativo Kaya Mundi no seu celular para criar sua conta, salvar favoritos e solicitar reservas.'
        );
      }
      return;
    }
    state.authView = view;
    state.authError = message;
    state.authSuccess = '';
    state.authOpen = true;
    renderAuth();
    els.authOverlay.classList.add('is-open');
    els.authOverlay.setAttribute('aria-hidden', 'false');
  }

  function closeAuth() {
    state.authOpen = false;
    state.authError = '';
    state.authSuccess = '';
    els.authOverlay.classList.remove('is-open');
    els.authOverlay.setAttribute('aria-hidden', 'true');
  }

  function requireAuth(pendingTab = null, reason = 'Faça login para acessar sua área exclusiva Kaya Mundi.') {
    if (!isPwaInstalled) {
      openAuth('login', 'Baixe o app completo para ver suas viagens, favoritos, perfil e fazer reservas.');
      return false;
    }
    if (state.session) return true;
    state.authPendingTab = pendingTab;
    closeDetail();
    openAuth('login', reason);
    return false;
  }

  async function toggleFavorite(id, event) {
    if (event) event.stopPropagation();
    if (!state.session) {
      requireAuth(null, 'Entre na sua conta para salvar favoritos.');
      return;
    }
    const dest = getDestById(id);
    const userId = state.session.user.id;
    const isFav = state.favorites.has(id);

    // Atualiza a UI imediatamente (otimista)
    if (isFav) {
      state.favorites.delete(id);
      showToast(`${dest ? dest.name : 'Destino'} removido dos favoritos`);
    } else {
      state.favorites.add(id);
      showToast(`${dest ? dest.name : 'Destino'} salvo nos favoritos`);
    }
    renderCurrentTab();
    if (state.activeDetailId === id) renderDetail(id);

    // Persiste no banco em background
    try {
      if (isFav) {
        await Auth.removeFavorite(userId, id);
      } else {
        await Auth.addFavorite(userId, id);
      }
    } catch (err) {
      console.error('[KayaMundi] Falha ao persistir favorito:', err);
      // Reverte se o banco falhar
      if (isFav) {
        state.favorites.add(id);
        showToast('Erro ao remover favorito. Tente novamente.');
      } else {
        state.favorites.delete(id);
        showToast('Erro ao salvar favorito. Tente novamente.');
      }
      renderCurrentTab();
      if (state.activeDetailId === id) renderDetail(id);
    }
  }

  function setActiveTab(tab, options = {}) {
    if (PRIVATE_TABS.has(tab) && !state.session) {
      requireAuth(tab, 'Entre na sua conta para visualizar suas viagens, favoritos e perfil.');
      return;
    }

    state.activeTab = tab;
    if (options.region) state.selectedRegion = options.region;
    if (options.style !== undefined) state.selectedStyle = options.style;

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === tab);
    });

    renderCurrentTab();
    els.screenContainer.scrollTop = 0;

    if (options.focusSearch) {
      setTimeout(() => {
        const input = document.getElementById('exploreSearchInput');
        if (input) input.focus();
      }, 60);
    }
  }

  /* ==========================================================================
     Authentication Views
     ========================================================================== */
  function renderConfigWarning() {
    if (Auth.isConfigured()) return '';
    return `
      <div class="auth-banner auth-banner--warn">
        <strong>Supabase não conectado:</strong> insira sua <code>url</code> e <code>anonKey</code> públicas em <code>supabase-config.js</code> e execute <code>supabase-schema.sql</code> para ativar cadastro e login reais.
      </div>
    `;
  }

  function renderAuthWelcome() {
    return `
      <section class="auth-welcome">
        <div class="auth-welcome-bg">
          <img src="images/lencois.jpg" alt="Lençóis Maranhenses — Kaya Mundi" />
        </div>
        <div class="auth-welcome-scrim"></div>

        <div class="auth-welcome-top">
          <div class="auth-brand-row">
            <div class="auth-brand-pill">
              <div class="auth-brand-mark" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="9"/>
                  <path d="M12 3a14 14 0 0 0 0 18"/>
                  <path d="M12 3a14 14 0 0 1 0 18"/>
                  <path d="M3.5 12h17"/>
                </svg>
              </div>
              <div>
                <div class="brand-name" style="color: #FAF8F4;">Kaya Mundi</div>
                <span class="brand-tag" style="color: #E2A98E;">Viagens sob medida</span>
              </div>
            </div>
          </div>
        </div>

        <div class="auth-welcome-bottom">
          <h2 class="auth-welcome-quote">O mundo tem experiências esperando por você.</h2>
          <p class="auth-welcome-sub">
            Curadoria autoral, roteiros desenhados no seu tempo e atendimento consultivo em cada etapa da jornada.
          </p>
          <div class="auth-cta-stack">
            <button class="btn-auth-light" type="button" data-auth-nav="login">Entrar</button>
            <button class="btn-auth-ghost" type="button" data-auth-nav="register">Criar minha conta</button>
            <button class="auth-skip-btn" type="button" data-auth-action="browse-public">
              Explorar vitrine de destinos
            </button>
          </div>
        </div>
      </section>
    `;
  }

  function renderAuthLogin() {
    return `
      <section class="auth-form-screen">
        <div class="auth-nav-row">
          <button class="auth-back-btn" type="button" aria-label="Voltar" data-auth-nav="welcome">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m15 18-6-6 6-6"/></svg>
          </button>
          <span class="brand-tag" style="margin-top: 0;">Kaya Mundi</span>
        </div>

        <div class="auth-kicker">Bem-vindo de volta</div>
        <h2 class="auth-title">Entrar na sua conta</h2>
        <p class="auth-subtitle">Acesse seus roteiros em curadoria, favoritos e perfil de viajante.</p>

        ${renderConfigWarning()}
        ${state.authError ? `<div class="auth-banner auth-banner--error">${escapeHtml(state.authError)}</div>` : ''}
        ${state.authSuccess ? `<div class="auth-banner auth-banner--success">${escapeHtml(state.authSuccess)}</div>` : ''}

        <form id="loginForm" novalidate>
          <div class="form-group">
            <label class="form-label" for="loginEmail">E-mail</label>
            <input
              class="form-control"
              id="loginEmail"
              type="email"
              autocomplete="email"
              placeholder="voce@exemplo.com"
              value="${escapeHtml(state.loginDraft.email)}"
              required
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="loginPassword">Senha</label>
            <div class="input-wrap">
              <input
                class="form-control"
                id="loginPassword"
                type="${state.showPassword.login ? 'text' : 'password'}"
                autocomplete="current-password"
                placeholder="Sua senha"
                value="${escapeHtml(state.loginDraft.password)}"
                required
              />
              <button class="eye-btn" type="button" aria-label="Mostrar senha" data-toggle-pw="login">
                ${eyeSvg(state.showPassword.login)}
              </button>
            </div>
          </div>

          <div class="auth-link-row">
            <button class="auth-text-link" type="button" data-auth-nav="recovery">Esqueci minha senha</button>
          </div>

          <button class="btn-reserve" style="width: 100%;" type="submit" ${state.authLoading ? 'disabled' : ''}>
            ${state.authLoading ? '<span class="btn-spinner"></span>Entrando...' : 'Entrar'}
          </button>
        </form>

        <div class="auth-footer-switch">
          Ainda não tem conta?
          <button class="auth-text-link" type="button" data-auth-nav="register">Criar minha conta</button>
        </div>
      </section>
    `;
  }

  function renderAuthRegister() {
    const pw = state.registerDraft.password;
    const rules = checkPasswordRules(pw);

    return `
      <section class="auth-form-screen">
        <div class="auth-nav-row">
          <button class="auth-back-btn" type="button" aria-label="Voltar" data-auth-nav="welcome">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m15 18-6-6 6-6"/></svg>
          </button>
          <span class="brand-tag" style="margin-top: 0;">Kaya Mundi</span>
        </div>

        <div class="auth-kicker">Novo viajante</div>
        <h2 class="auth-title">Criar minha conta</h2>
        <p class="auth-subtitle">Personalize sua experiência e receba propostas desenhadas para o seu perfil.</p>

        ${renderConfigWarning()}
        ${state.authError ? `<div class="auth-banner auth-banner--error">${escapeHtml(state.authError)}</div>` : ''}

        <form id="registerForm" novalidate>
          <div class="form-group">
            <label class="form-label" for="regName">Nome completo</label>
            <input
              class="form-control"
              id="regName"
              type="text"
              autocomplete="name"
              placeholder="Ex.: Camila Mendes"
              value="${escapeHtml(state.registerDraft.fullName)}"
              required
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="regEmail">E-mail</label>
            <input
              class="form-control"
              id="regEmail"
              type="email"
              autocomplete="email"
              placeholder="camila@exemplo.com"
              value="${escapeHtml(state.registerDraft.email)}"
              required
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="regPhone">Telefone</label>
            <input
              class="form-control"
              id="regPhone"
              type="tel"
              autocomplete="tel"
              placeholder="(11) 99999-9999"
              value="${escapeHtml(state.registerDraft.phone)}"
              required
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="regPassword">Senha</label>
            <div class="input-wrap">
              <input
                class="form-control"
                id="regPassword"
                type="${state.showPassword.register ? 'text' : 'password'}"
                autocomplete="new-password"
                placeholder="Crie uma senha segura"
                value="${escapeHtml(pw)}"
                required
              />
              <button class="eye-btn" type="button" aria-label="Mostrar senha" data-toggle-pw="register">
                ${eyeSvg(state.showPassword.register)}
              </button>
            </div>
            <div class="pw-rules" id="pwRulesBox">
              <span class="pw-rule ${rules.minLen ? 'is-ok' : ''}" data-rule="minLen">• 8+ caracteres</span>
              <span class="pw-rule ${rules.upper ? 'is-ok' : ''}" data-rule="upper">• 1 letra maiúscula</span>
              <span class="pw-rule ${rules.lower ? 'is-ok' : ''}" data-rule="lower">• 1 letra minúscula</span>
              <span class="pw-rule ${rules.number ? 'is-ok' : ''}" data-rule="number">• 1 número</span>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="regConfirm">Confirmar senha</label>
            <div class="input-wrap">
              <input
                class="form-control"
                id="regConfirm"
                type="${state.showPassword.registerConfirm ? 'text' : 'password'}"
                autocomplete="new-password"
                placeholder="Repita sua senha"
                value="${escapeHtml(state.registerDraft.confirmPassword)}"
                required
              />
              <button class="eye-btn" type="button" aria-label="Mostrar confirmação de senha" data-toggle-pw="registerConfirm">
                ${eyeSvg(state.showPassword.registerConfirm)}
              </button>
            </div>
          </div>

          <button class="btn-reserve" style="width: 100%; margin-top: 6px;" type="submit" ${state.authLoading ? 'disabled' : ''}>
            ${state.authLoading ? '<span class="btn-spinner"></span>Criando conta...' : 'Criar minha conta'}
          </button>
        </form>

        <div class="auth-footer-switch">
          Já possui uma conta?
          <button class="auth-text-link" type="button" data-auth-nav="login">Entrar</button>
        </div>
      </section>
    `;
  }

  function renderAuthRecovery() {
    return `
      <section class="auth-form-screen">
        <div class="auth-nav-row">
          <button class="auth-back-btn" type="button" aria-label="Voltar para login" data-auth-nav="login">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m15 18-6-6 6-6"/></svg>
          </button>
          <span class="brand-tag" style="margin-top: 0;">Kaya Mundi</span>
        </div>

        <div class="auth-kicker">Recuperação de acesso</div>
        <h2 class="auth-title">Redefinir senha</h2>
        <p class="auth-subtitle">
          Informe o e-mail cadastrado e enviaremos um link seguro para você criar uma nova senha.
        </p>

        ${renderConfigWarning()}
        ${state.authError ? `<div class="auth-banner auth-banner--error">${escapeHtml(state.authError)}</div>` : ''}
        ${state.authSuccess ? `<div class="auth-banner auth-banner--success">${escapeHtml(state.authSuccess)}</div>` : ''}

        <form id="recoveryForm" novalidate>
          <div class="form-group">
            <label class="form-label" for="recoveryEmail">E-mail cadastrado</label>
            <input
              class="form-control"
              id="recoveryEmail"
              type="email"
              autocomplete="email"
              placeholder="voce@exemplo.com"
              value="${escapeHtml(state.loginDraft.email)}"
              required
            />
          </div>

          <button class="btn-reserve" style="width: 100%; margin-top: 6px;" type="submit" ${state.authLoading ? 'disabled' : ''}>
            ${state.authLoading ? '<span class="btn-spinner"></span>Enviando link...' : 'Enviar link de recuperação'}
          </button>
        </form>
      </section>
    `;
  }

  function renderAuthConfirm() {
    return `
      <section class="auth-form-screen" style="justify-content: center; text-align: center;">
        <div style="width: 62px; height: 62px; border-radius: 50%; background: var(--accent-terra-soft); color: var(--accent-terra); display: inline-flex; align-items: center; justify-content: center; margin: 0 auto 18px;">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>
        </div>
        <div class="auth-kicker">Confirme seu e-mail</div>
        <h2 class="auth-title">Verifique sua caixa de entrada</h2>
        <p class="auth-subtitle">
          Enviamos um link de confirmação para <strong>${escapeHtml(state.confirmEmail)}</strong>. Após confirmar, você poderá entrar e acessar sua área exclusiva.
        </p>
        <button class="btn-reserve" style="width: 100%; margin-bottom: 12px;" type="button" data-auth-nav="login">
          Ir para o login
        </button>
        <button class="btn-outline-dark" type="button" data-auth-nav="welcome">
          Voltar ao início
        </button>
      </section>
    `;
  }

  function renderAuth() {
    const views = {
      welcome: renderAuthWelcome,
      login: renderAuthLogin,
      register: renderAuthRegister,
      recovery: renderAuthRecovery,
      confirm: renderAuthConfirm
    };
    els.authOverlay.innerHTML = (views[state.authView] || renderAuthWelcome)();
    bindAuthEvents();
  }

  function bindAuthEvents() {
    els.authOverlay.querySelectorAll('[data-auth-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.authError = '';
        state.authSuccess = '';
        state.authView = btn.dataset.authNav;
        renderAuth();
      });
    });

    els.authOverlay.querySelectorAll('[data-auth-action="browse-public"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeAuth();
        setActiveTab('home');
      });
    });

    els.authOverlay.querySelectorAll('[data-toggle-pw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.togglePw;
        if (key === 'login') {
          state.loginDraft.email = document.getElementById('loginEmail')?.value || '';
          state.loginDraft.password = document.getElementById('loginPassword')?.value || '';
        } else {
          state.registerDraft.fullName = document.getElementById('regName')?.value || '';
          state.registerDraft.email = document.getElementById('regEmail')?.value || '';
          state.registerDraft.phone = document.getElementById('regPhone')?.value || '';
          state.registerDraft.password = document.getElementById('regPassword')?.value || '';
          state.registerDraft.confirmPassword = document.getElementById('regConfirm')?.value || '';
        }
        state.showPassword[key] = !state.showPassword[key];
        renderAuth();
      });
    });

    const loginForm = document.getElementById('loginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('loginEmail').value.trim();
        const password = document.getElementById('loginPassword').value;
        state.loginDraft = { email, password };

        if (!email || !isValidEmail(email)) {
          state.authError = 'Informe um e-mail válido.';
          renderAuth();
          return;
        }
        if (!password) {
          state.authError = 'Informe sua senha para entrar.';
          renderAuth();
          return;
        }

        state.authLoading = true;
        state.authError = '';
        renderAuth();

        try {
          const data = await Auth.signIn({ email, password });
          state.session = data.session;
          await loadUserData(data.user);
          state.authLoading = false;
          closeAuth();
          const targetTab = state.authPendingTab || 'home';
          state.authPendingTab = null;
          setActiveTab(targetTab);
          if (state.profileError) {
            showToast('Login realizado, mas houve erro ao carregar seu perfil.');
          } else {
            showToast(`Bem-vindo(a), ${getFirstName()}!`);
          }
        } catch (err) {
          state.authLoading = false;
          state.authError = err.message;
          renderAuth();
        }
      });
    }

    const regPasswordInput = document.getElementById('regPassword');
    if (regPasswordInput) {
      regPasswordInput.addEventListener('input', (e) => {
        const rules = checkPasswordRules(e.target.value);
        Object.entries(rules).forEach(([key, ok]) => {
          const el = els.authOverlay.querySelector(`[data-rule="${key}"]`);
          if (el) el.classList.toggle('is-ok', ok);
        });
      });
    }

    const registerForm = document.getElementById('registerForm');
    if (registerForm) {
      registerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fullName = document.getElementById('regName').value.trim();
        const email = document.getElementById('regEmail').value.trim();
        const phone = document.getElementById('regPhone').value.trim();
        const password = document.getElementById('regPassword').value;
        const confirmPassword = document.getElementById('regConfirm').value;

        state.registerDraft = { fullName, email, phone, password, confirmPassword };

        if (fullName.length < 3) {
          state.authError = 'Informe seu nome completo.';
          renderAuth();
          return;
        }
        if (!isValidEmail(email)) {
          state.authError = 'Informe um endereço de e-mail válido.';
          renderAuth();
          return;
        }
        if (phone.replace(/\D/g, '').length < 10) {
          state.authError = 'Informe um telefone válido com DDD.';
          renderAuth();
          return;
        }

        const rules = checkPasswordRules(password);
        if (!rules.minLen || !rules.upper || !rules.lower || !rules.number) {
          state.authError = 'A senha deve ter no mínimo 8 caracteres, incluindo maiúscula, minúscula e número.';
          renderAuth();
          return;
        }
        if (password !== confirmPassword) {
          state.authError = 'As senhas informadas não conferem.';
          renderAuth();
          return;
        }

        state.authLoading = true;
        state.authError = '';
        renderAuth();

        try {
          const result = await Auth.signUp({ fullName, email, phone, password });
          state.authLoading = false;

          if (result.needsEmailConfirmation) {
            state.confirmEmail = email;
            state.authView = 'confirm';
            renderAuth();
          } else if (result.session) {
            state.session = result.session;
            await loadUserData(result.user);
            closeAuth();
            setActiveTab('home');
            if (state.profileError) {
              showToast('Conta criada! Erro ao carregar perfil — tente recarregar na aba Perfil.');
            } else {
              showToast(`Conta criada com sucesso, ${getFirstName()}!`);
            }
          }
        } catch (err) {
          state.authLoading = false;
          state.authError = err.message;
          renderAuth();
        }
      });
    }

    const recoveryForm = document.getElementById('recoveryForm');
    if (recoveryForm) {
      recoveryForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('recoveryEmail').value.trim();
        state.loginDraft.email = email;

        if (!isValidEmail(email)) {
          state.authError = 'Informe um e-mail válido para recuperação.';
          renderAuth();
          return;
        }

        state.authLoading = true;
        state.authError = '';
        state.authSuccess = '';
        renderAuth();

        try {
          await Auth.resetPassword(email);
          state.authLoading = false;
          state.authSuccess = 'Link de redefinição enviado! Verifique sua caixa de entrada e spam.';
          renderAuth();
        } catch (err) {
          state.authLoading = false;
          state.authError = err.message;
          renderAuth();
        }
      });
    }
  }

  function getUnreadCount() {
    return state.notifications.filter((n) => !n.is_read).length;
  }

  function renderUnreadBadge() {
    const count = getUnreadCount();
    if (!count) return '';
    const label = count > 99 ? '99+' : String(count);
    return `<span class="notif-badge" aria-label="${count} não lidas">${label}</span>`;
  }

  function getTripStatusMeta(status) {
    switch (status) {
      case 'pending':
      case 'Solicitação enviada':
        return { label: 'Solicitação enviada', pillClass: 'status-pill--pending' };
      case 'reviewing':
      case 'Em análise':
      case 'Em curadoria':
        return { label: 'Em análise', pillClass: 'status-pill--reviewing' };
      case 'Proposta enviada':
        return { label: 'Proposta enviada', pillClass: 'status-pill--reviewing' };
      case 'approved':
      case 'Confirmada':
        return { label: 'Confirmada', pillClass: 'status-pill--approved' };
      case 'rejected':
      case 'Cancelada':
        return { label: 'Cancelada', pillClass: 'status-pill--rejected' };
      default:
        return { label: status || 'Em análise', pillClass: '' };
    }
  }

  function formatNotificationDate(isoDate) {
    if (!isoDate) return '';
    const date = new Date(isoDate);
    if (Number.isNaN(date.getTime())) return '';

    const diffMs = Date.now() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'Agora';
    if (diffMin < 60) return `Há ${diffMin} min`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `Há ${diffHours}h`;

    return date.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function getNotificationCategoryLabel(type) {
    const labels = {
      trip_pending: 'Solicitação',
      trip_reviewing: 'Em análise',
      trip_approved: 'Aprovada',
      trip_rejected: 'Atualização',
      new_package: 'Novo pacote',
      package_updated: 'Pacote atualizado',
      general: 'Kaya Mundi'
    };
    return labels[type] || 'Atualização';
  }

  function mapDbTripToUi(row) {
    return {
      id: row.id,
      destId: row.destination_id,
      status: row.status,
      dateRange: row.date_range,
      travelers: row.travelers,
      designer: row.designer || 'Sofia Albuquerque',
      note: row.notes || 'Proposta em elaboração pela curadoria Kaya Mundi.'
    };
  }

  async function loadTripsForUser(userId) {
    if (!userId || !Auth.isConfigured()) return;
    try {
      const rows = await Auth.getTripRequests(userId);
      if (Array.isArray(rows)) {
        state.myTrips = rows;
        state.tripsError = '';
        if (state.activeTab === 'trips') {
          renderCurrentTab();
        }
      }
    } catch (err) {
      console.warn('[KayaMundi] Erro ao atualizar viagens:', err);
    }
  }

  async function loadNotificationsForUser(userId) {
    if (!userId || !Auth.isConfigured()) {
      state.notifications = [];
      state.notificationsError = '';
      return;
    }
    state.notificationsLoading = true;
    state.notificationsError = '';
    if (state.notificationsOpen) renderNotificationsOverlay();

    try {
      const { data, error } = await Auth.getNotifications(userId);
      if (error) {
        state.notifications = [];
        state.notificationsError = error;
      } else {
        state.notifications = (data || []).sort(
          (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
      }
    } catch (err) {
      state.notifications = [];
      state.notificationsError = (err && err.message) || 'Erro ao carregar notificações.';
    } finally {
      state.notificationsLoading = false;
      if (state.notificationsOpen) renderNotificationsOverlay();
      if (state.activeTab === 'home' || state.activeTab === 'profile') {
        renderCurrentTab();
      }
    }
  }

  function stopNotificationsRealtime() {
    if (typeof state.notificationsUnsubscribe === 'function') {
      state.notificationsUnsubscribe();
      state.notificationsUnsubscribe = null;
    }
  }

  function startNotificationsRealtime(userId) {
    stopNotificationsRealtime();
    if (!userId || !Auth.isConfigured()) return;

    state.notificationsUnsubscribe = Auth.subscribeNotifications(userId, {
      onInsert(newNotif) {
        const exists = state.notifications.some((n) => n.id === newNotif.id);
        if (!exists) {
          state.notifications = [newNotif, ...state.notifications];
        }
        if (newNotif.related_trip_id) {
          loadTripsForUser(userId);
        }
        if (state.notificationsOpen) {
          renderNotificationsOverlay();
        } else {
          showToast(newNotif.title || 'Nova notificação Kaya Mundi');
          if (state.activeTab === 'home' || state.activeTab === 'profile') {
            renderCurrentTab();
          }
        }
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try {
            if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
              navigator.serviceWorker.ready.then((reg) => {
                reg.showNotification(newNotif.title || 'Kaya Mundi', {
                  body: newNotif.message || '',
                  icon: 'images/icon-192.png',
                  // Mesmo `tag` usado pelo Web Push: evita notificação duplicada
                  // quando o app está aberto e o push chega pelo servidor.
                  tag: `kaya-${newNotif.id}`,
                  data: {
                    notification_id: newNotif.id,
                    type: newNotif.type || 'general',
                    related_trip_id: newNotif.related_trip_id || ''
                  }
                });
              });
            } else {
              new Notification(newNotif.title || 'Kaya Mundi', {
                body: newNotif.message || '',
                icon: 'images/icon-192.png',
                tag: `kaya-${newNotif.id}`
              });
            }
          } catch (_) {
            // ignora caso o navegador bloqueie Notification fora de SW
          }
        }
      },
      onUpdate(updatedNotif) {
        state.notifications = state.notifications.map((n) =>
          n.id === updatedNotif.id ? updatedNotif : n
        );
        if (state.notificationsOpen) {
          renderNotificationsOverlay();
        } else if (state.activeTab === 'home' || state.activeTab === 'profile') {
          renderCurrentTab();
        }
      }
    });
  }

  async function markNotificationAsRead(notificationId) {
    if (!state.session || !state.session.user) return;
    const target = state.notifications.find((n) => n.id === notificationId);
    if (!target || target.is_read) return;

    // Atualização otimista
    target.is_read = true;
    target.read_at = new Date().toISOString();
    renderNotificationsOverlay();
    if (state.activeTab === 'home' || state.activeTab === 'profile') {
      renderCurrentTab();
    }

    try {
      await Auth.markNotificationRead(state.session.user.id, notificationId);
    } catch (err) {
      target.is_read = false;
      target.read_at = null;
      renderNotificationsOverlay();
      showToast(err.message);
    }
  }

  async function markAllNotificationsAsRead() {
    if (!state.session || !state.session.user) return;
    const unreadIds = state.notifications.filter((n) => !n.is_read).map((n) => n.id);
    if (unreadIds.length === 0) return;

    const nowIso = new Date().toISOString();
    state.notifications = state.notifications.map((n) => ({
      ...n,
      is_read: true,
      read_at: n.read_at || nowIso
    }));
    renderNotificationsOverlay();
    if (state.activeTab === 'home' || state.activeTab === 'profile') {
      renderCurrentTab();
    }

    try {
      await Auth.markAllNotificationsRead(state.session.user.id);
      showToast('Todas as notificações foram marcadas como lidas.');
    } catch (err) {
      await loadNotificationsForUser(state.session.user.id);
      showToast(err.message);
    }
  }

  async function openNotifications() {
    if (!requireAuth(null, 'Entre na sua conta para visualizar suas notificações Kaya Mundi.')) {
      return;
    }
    state.notificationsOpen = true;
    els.notificationsOverlay.classList.add('is-open');
    els.notificationsOverlay.setAttribute('aria-hidden', 'false');
    renderNotificationsOverlay();
    await loadNotificationsForUser(state.session.user.id);
  }

  function closeNotifications() {
    state.notificationsOpen = false;
    els.notificationsOverlay.classList.remove('is-open');
    els.notificationsOverlay.setAttribute('aria-hidden', 'true');
  }

  function renderNotificationsOverlay() {
    if (!els.notificationsOverlay) return;
    const unreadCount = getUnreadCount();
    const canAskWebPush =
      Push &&
      !Push.isNative() &&
      typeof Push.isWebPushSupported === 'function' &&
      Push.isWebPushSupported() &&
      typeof Push.hasVapidKey === 'function' &&
      Push.hasVapidKey() &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'default';

    els.notificationsOverlay.innerHTML = `
      <header class="notif-header">
        <div class="notif-header-left">
          <button class="icon-pill-btn" type="button" aria-label="Voltar" data-action="close-notifications">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
          </button>
          <div>
            <h2 class="notif-title">Notificações</h2>
            <p class="notif-sub">
              ${unreadCount ? `${unreadCount} ${unreadCount === 1 ? 'não lida' : 'não lidas'}` : 'Tudo atualizado'}
            </p>
          </div>
        </div>
        ${
          unreadCount
            ? `<button class="notif-mark-all" type="button" data-action="mark-all-read">Marcar todas</button>`
            : ''
        }
      </header>

      <div class="notif-body">
        ${
          canAskWebPush
            ? `<div class="notif-push-banner">
                <div class="notif-push-banner-text">
                  <strong>Ativar alertas no dispositivo</strong>
                  Receba atualizações imediatas sobre aprovação de viagens e novos roteiros.
                </div>
                <button class="notif-push-btn" type="button" data-action="enable-push">Ativar</button>
              </div>`
            : ''
        }

        ${
          state.notificationsLoading
            ? `
              <div class="notif-skeleton"></div>
              <div class="notif-skeleton"></div>
              <div class="notif-skeleton"></div>
            `
            : state.notificationsError
            ? `<div class="screen-pad" style="padding: 8px 0;">
                <div class="auth-banner auth-banner--error">${escapeHtml(state.notificationsError)}</div>
                <button class="btn-outline-dark" type="button" data-action="reload-notifications">
                  Tentar novamente
                </button>
              </div>`
            : state.notifications.length
            ? `<div class="notif-list">
                ${state.notifications
                  .map((n) => {
                    const catLabel = getNotificationCategoryLabel(n.type);
                    const dateLabel = formatNotificationDate(n.created_at);
                    return `
                      <article class="notif-card ${n.is_read ? '' : 'is-unread'}" data-notif-id="${escapeHtml(n.id)}">
                        <div class="notif-card-top">
                          <span class="notif-cat notif-cat--${escapeHtml(n.type || 'general')}">${escapeHtml(catLabel)}</span>
                          <div class="notif-date-wrap">
                            <span class="notif-date">${escapeHtml(dateLabel)}</span>
                            ${n.is_read ? '' : '<span class="notif-unread-dot" aria-label="Não lida"></span>'}
                          </div>
                        </div>
                        <h3 class="notif-card-title">${escapeHtml(n.title)}</h3>
                        <p class="notif-card-msg">${escapeHtml(n.message)}</p>
                        ${
                          !n.is_read || n.related_trip_id
                            ? `<div class="notif-card-actions">
                                ${
                                  n.related_trip_id
                                    ? `<button class="notif-read-btn" type="button" data-open-trip-from-notif="${escapeHtml(n.id)}">Ver em Minhas viagens</button>`
                                    : ''
                                }
                                ${
                                  !n.is_read
                                    ? `<button class="notif-read-btn" type="button" data-mark-read="${escapeHtml(n.id)}">Marcar como lida</button>`
                                    : ''
                                }
                              </div>`
                            : ''
                        }
                      </article>
                    `;
                  })
                  .join('')}
              </div>`
            : `<div class="empty-state" style="padding: 48px 20px;">
                <div style="width: 52px; height: 52px; border-radius: 50%; background: var(--bg-sand); color: var(--ink-secondary); display: inline-flex; align-items: center; justify-content: center; margin-bottom: 14px;">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
                </div>
                <h3 class="empty-title">Nenhuma notificação por enquanto</h3>
                <p class="empty-desc">Quando houver atualizações sobre suas viagens ou novos pacotes exclusivos, você verá tudo aqui.</p>
              </div>`
        }
      </div>
    `;

    const closeBtn = els.notificationsOverlay.querySelector('[data-action="close-notifications"]');
    if (closeBtn) closeBtn.addEventListener('click', closeNotifications);

    const markAllBtn = els.notificationsOverlay.querySelector('[data-action="mark-all-read"]');
    if (markAllBtn) markAllBtn.addEventListener('click', markAllNotificationsAsRead);

    const reloadNotifBtn = els.notificationsOverlay.querySelector('[data-action="reload-notifications"]');
    if (reloadNotifBtn && state.session && state.session.user) {
      reloadNotifBtn.addEventListener('click', () => loadNotificationsForUser(state.session.user.id));
    }

    const enablePushBtn = els.notificationsOverlay.querySelector('[data-action="enable-push"]');
    if (enablePushBtn && state.session && state.session.user && Push) {
      enablePushBtn.addEventListener('click', async () => {
        const res = await Push.requestPermissionAndRegister(state.session.user.id);
        if (res.granted) {
          showToast('Notificações ativadas neste dispositivo!');
        } else if (res.reason === 'not-configured') {
          showToast('Push web ainda não configurado no servidor.');
        } else if (res.reason === 'unsupported') {
          showToast('Este navegador não suporta notificações push.');
        } else if (res.reason === 'storage-error') {
          showToast('Não foi possível salvar a inscrição de push. Tente novamente.');
        } else {
          showToast('Permissão não concedida no navegador.');
        }
        renderNotificationsOverlay();
      });
    }

    els.notificationsOverlay.querySelectorAll('[data-mark-read]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        markNotificationAsRead(btn.dataset.markRead);
      });
    });

    els.notificationsOverlay.querySelectorAll('[data-open-trip-from-notif]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await markNotificationAsRead(btn.dataset.openTripFromNotif);
        closeNotifications();
        setActiveTab('trips');
      });
    });
  }

  /* ==========================================================================
     Main App Screens (Preserved Visual Identity & Features)
     ========================================================================== */
  function renderHome() {
    const featured = state.destinations.filter((d) => d.featured);
    const authorial = state.destinations.filter((d) => d.authorial).slice(0, 3);
    const greetingName = state.session ? getFirstName() : 'Viajante';

    return `
      <header class="brand-header">
        <div class="brand-lockup">
          <div class="brand-mark" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="9"/>
              <path d="M12 3a14 14 0 0 0 0 18"/>
              <path d="M12 3a14 14 0 0 1 0 18"/>
              <path d="M3.5 12h17"/>
            </svg>
          </div>
          <div>
            <div class="brand-name">Kaya Mundi</div>
            <span class="brand-tag">Viagens sob medida</span>
          </div>
        </div>
        <div class="header-actions">
          <button class="icon-pill-btn" type="button" aria-label="Notificações" data-action="open-notifications">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
            ${renderUnreadBadge()}
          </button>
          <button class="icon-pill-btn" type="button" aria-label="${state.session ? 'Atendimento Concierge' : 'Entrar na conta'}" data-action="${state.session ? 'concierge' : 'open-auth'}">
            ${
              state.session
                ? `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`
                : `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c1.5-3 4-4.5 7-4.5s5.5 1.5 7 4.5"/></svg>`
            }
          </button>
        </div>
      </header>

      <section class="welcome-block">
        <p class="welcome-eyebrow">Boa tarde, ${escapeHtml(greetingName)}</p>
        <h2 class="welcome-headline">Jornadas desenhadas para o seu <em>ritmo</em> de descobrir o mundo.</h2>
      </section>

      <button class="search-trigger" type="button" data-action="go-search">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7.5"/><path d="m20 20-3.5-3.5"/></svg>
        <div class="search-trigger-text">
          <span class="search-trigger-title">Para onde você quer viajar?</span>
          <span class="search-trigger-sub">Destinos, expedições autorais ou experiências</span>
        </div>
      </button>

      ${
        !isPwaInstalled
          ? `
        <button class="home-install-card" type="button" data-action="install-pwa">
          <div class="home-install-left">
            <span class="home-install-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>
            </span>
            <div class="home-install-text">
              <strong>Baixar app completo</strong>
              <span>Libere cadastro, favoritos e solicitações</span>
            </div>
          </div>
          <span class="home-install-pill">Baixar</span>
        </button>
      `
          : ''
      }

      <section class="section-block">
        <div class="section-head">
          <h3 class="section-title">Destinos em destaque</h3>
          <button class="section-link" type="button" data-action="go-explore">
            Explorar
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
          </button>
        </div>
        <div class="h-scroll">
          ${
            state.catalogError
              ? `<div class="screen-pad" style="padding-top: 0; width: 100%;">
                  <div class="auth-banner auth-banner--error">${escapeHtml(state.catalogError)}</div>
                  <button class="btn-outline-dark" type="button" data-action="reload-catalog">Tentar novamente</button>
                </div>`
              : state.catalogLoading && !featured.length
                ? `<div class="screen-pad" style="padding-top: 0; color: var(--ink-secondary); font-size: 14px;">Carregando destinos...</div>`
                : featured
                    .map((d) => {
                      const isFav = state.favorites.has(d.id);
                      return `
                        <article class="hero-card" data-open-detail="${escapeHtml(d.id)}">
                          <img src="${escapeHtml(d.heroImage)}" alt="${escapeHtml(d.name)}" loading="lazy" />
                          <div class="hero-card-scrim"></div>
                          <div class="hero-card-top">
                            <span class="pill-glass">${escapeHtml(d.badge)}</span>
                            <button class="fav-btn ${isFav ? 'is-fav' : ''}" type="button" aria-label="Favoritar ${escapeHtml(d.name)}" data-fav="${escapeHtml(d.id)}">
                              ${heartSvg(isFav)}
                            </button>
                          </div>
                          <div class="hero-card-body">
                            <div class="hero-card-region">${escapeHtml(d.country)}</div>
                            <h4 class="hero-card-title">${escapeHtml(d.name)}</h4>
                            <div class="hero-card-meta">
                              <span>${escapeHtml(d.days)}</span>
                              <span>A partir de ${escapeHtml(d.priceFrom)}</span>
                            </div>
                          </div>
                        </article>
                      `;
                    })
                    .join('')
          }
        </div>
      </section>

      <section class="section-block">
        <div class="section-head">
          <h3 class="section-title">Viagens autorais</h3>
          <button class="section-link" type="button" data-action="go-explore">Ver todas</button>
        </div>
        <div class="authorial-stack">
          ${authorial
            .map(
              (d) => `
              <article class="authorial-card" data-open-detail="${escapeHtml(d.id)}">
                <div class="authorial-media">
                  <img src="${escapeHtml(d.heroImage)}" alt="${escapeHtml(d.name)}" loading="lazy" />
                  <span class="authorial-badge">${escapeHtml(d.badge)}</span>
                </div>
                <div class="authorial-body">
                  <div class="authorial-title-row">
                    <h4 class="authorial-title">${escapeHtml(d.name)}</h4>
                    <span class="authorial-price">${escapeHtml(d.priceFrom)}</span>
                  </div>
                  <p class="authorial-desc">${escapeHtml(d.shortDesc)}</p>
                  <div class="authorial-footer">
                    <span>${escapeHtml(d.days)}</span>
                    <span>Melhor época: ${escapeHtml(d.bestPeriod)}</span>
                  </div>
                </div>
              </article>
            `
            )
            .join('')}
        </div>
      </section>

      <section class="section-block">
        <div class="section-head">
          <h3 class="section-title">Experiências recomendadas</h3>
        </div>
        <div class="h-scroll">
          ${state.experiences
            .map(
              (exp) => `
              <article class="exp-card" data-open-detail="${escapeHtml(exp.destId)}">
                <div class="exp-media">
                  <img src="${escapeHtml(exp.image)}" alt="${escapeHtml(exp.title)}" loading="lazy" />
                </div>
                <div class="exp-body">
                  <div class="exp-kicker">${escapeHtml(exp.kicker)}</div>
                  <h4 class="exp-title">${escapeHtml(exp.title)}</h4>
                  <p class="exp-sub">${escapeHtml(exp.sub)}</p>
                </div>
              </article>
            `
            )
            .join('')}
        </div>
      </section>

      <section class="section-block">
        <div class="inspiration-card">
          <div class="inspiration-kicker">Inspiração Kaya Mundi</div>
          <p class="inspiration-quote">“Viajar bem é dar tempo ao lugar para revelar o que não está nos guias.”</p>
          <p class="inspiration-text">
            Nossa curadoria combina hospedagens intimistas, deslocamentos fluidos e encontros genuínos com a cultura local.
          </p>
          <button class="btn-primary-light" type="button" data-action="go-explore">
            Explorar destinos pelo mundo
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
          </button>
        </div>
      </section>

      <div class="screen-pad" style="padding-bottom: 12px;">
        <button class="btn-outline-dark" type="button" data-action="go-explore">
          Descobrir todos os roteiros
        </button>
      </div>

      <p style="text-align: center; font-size: 11px; color: var(--ink-muted); letter-spacing: 0.04em; padding: 8px 22px 18px; margin: 0;">
        App desenvolvido por <strong>EventHorizon</strong>
      </p>
    `;
  }

  function getFilteredDestinations() {
    const q = state.exploreQuery.trim().toLowerCase();
    return state.destinations.filter((d) => {
      const matchRegion = state.selectedRegion === 'Todos' || d.region === state.selectedRegion;
      const matchStyle = !state.selectedStyle || d.styles.includes(state.selectedStyle);
      const matchQuery =
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.country.toLowerCase().includes(q) ||
        d.region.toLowerCase().includes(q) ||
        d.shortDesc.toLowerCase().includes(q) ||
        d.styles.some((s) => s.toLowerCase().includes(q));
      return matchRegion && matchStyle && matchQuery;
    });
  }

  function renderExplore() {
    const list = getFilteredDestinations();

    return `
      <header class="explore-header">
        <h2 class="page-title">Explorar destinos</h2>
        <p class="page-subtitle">Escolha uma região ou o clima da sua próxima viagem.</p>
      </header>

      <div class="search-input-box">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7.5"/><path d="m20 20-3.5-3.5"/></svg>
        <input
          id="exploreSearchInput"
          type="text"
          placeholder="Buscar destino, país ou experiência..."
          value="${escapeHtml(state.exploreQuery)}"
        />
        ${state.exploreQuery ? `<button class="search-clear" type="button" data-action="clear-search">Limpar</button>` : ''}
      </div>

      <div class="filter-label">Regiões do mundo</div>
      <div class="chip-row">
        ${regions
          .map(
            (reg) => `
            <button class="chip ${state.selectedRegion === reg ? 'is-active' : ''}" type="button" data-region="${reg}">
              ${reg}
            </button>
          `
          )
          .join('')}
      </div>

      <div class="filter-label">Estilo de experiência</div>
      <div class="chip-row">
        ${styles
          .map(
            (st) => `
            <button class="chip chip--soft ${state.selectedStyle === st ? 'is-active' : ''}" type="button" data-style="${st}">
              ${st}
            </button>
          `
          )
          .join('')}
      </div>

      <div class="results-meta">
        <span>${list.length} ${list.length === 1 ? 'roteiro encontrado' : 'roteiros encontrados'}</span>
        ${
          state.selectedRegion !== 'Todos' || state.selectedStyle || state.exploreQuery
            ? `<button class="section-link" type="button" data-action="reset-filters">Limpar filtros</button>`
            : ''
        }
      </div>

      ${
        state.catalogError
          ? `<div class="screen-pad" style="padding-top: 0;">
              <div class="auth-banner auth-banner--error">${escapeHtml(state.catalogError)}</div>
              <button class="btn-outline-dark" type="button" data-action="reload-catalog">Tentar novamente</button>
            </div>`
          : list.length
            ? `<div class="explore-list">
              ${list
                .map((d) => {
                  const isFav = state.favorites.has(d.id);
                  return `
                    <article class="explore-card" data-open-detail="${escapeHtml(d.id)}">
                      <div class="explore-media">
                        <img src="${escapeHtml(d.heroImage)}" alt="${escapeHtml(d.name)}" loading="lazy" />
                        <div class="hero-card-top">
                          <span class="pill-glass">${escapeHtml(d.badge)}</span>
                          <button class="fav-btn ${isFav ? 'is-fav' : ''}" type="button" aria-label="Favoritar ${escapeHtml(d.name)}" data-fav="${escapeHtml(d.id)}">
                            ${heartSvg(isFav)}
                          </button>
                        </div>
                        <div class="explore-tags">
                          ${d.styles
                            .slice(0, 2)
                            .map((s) => `<span class="explore-tag">${escapeHtml(s)}</span>`)
                            .join('')}
                        </div>
                      </div>
                      <div class="explore-body">
                        <div class="explore-top">
                          <span class="explore-region">${escapeHtml(d.region)} · ${escapeHtml(d.country)}</span>
                          <span class="explore-days">${escapeHtml(d.days)}</span>
                        </div>
                        <h3 class="explore-title">${escapeHtml(d.name)}</h3>
                        <p class="explore-desc">${escapeHtml(d.shortDesc)}</p>
                        <div class="explore-bottom">
                          <span>A partir de ${escapeHtml(d.priceFrom)}</span>
                          <span style="color: var(--accent-terra);">Ver roteiro →</span>
                        </div>
                      </div>
                    </article>
                  `;
                })
                .join('')}
            </div>`
            : `<div class="empty-state">
              <h3 class="empty-title">Nenhum roteiro com essa combinação</h3>
              <p class="empty-desc">Experimente limpar os filtros ou falar com nossa equipe para criar uma viagem 100% sob medida.</p>
              <button class="btn-outline-dark" type="button" data-action="reset-filters">Mostrar todos os destinos</button>
            </div>`
      }
    `;
  }

  function renderTrips() {
    return `
      <header class="explore-header">
        <h2 class="page-title">Minhas viagens</h2>
        <p class="page-subtitle">Acompanhe seus roteiros em planejamento e solicitações.</p>
      </header>

      ${
        state.tripsError
          ? `<div class="screen-pad" style="padding-top: 0;">
              <div class="auth-banner auth-banner--error">${escapeHtml(state.tripsError)}</div>
              <button class="btn-outline-dark" type="button" data-action="reload-trips">
                Tentar novamente
              </button>
            </div>`
          : ''
      }

      ${
        !state.tripsError && state.myTrips.length
          ? state.myTrips
              .map((trip) => {
                const dest = getDestById(trip.destination_id);
                if (!dest) return '';
                const statusInfo = getTripStatusMeta(trip.status);
                const noteText =
                  trip.notes || 'Proposta em elaboração pela curadoria Kaya Mundi.';
                return `
                  <article class="trip-status-card">
                    <div class="trip-status-media">
                      <img src="${dest.heroImage}" alt="${escapeHtml(dest.name)}" />
                      <span class="status-pill ${statusInfo.pillClass}">${escapeHtml(statusInfo.label)}</span>
                    </div>
                    <div class="trip-status-body">
                      <div class="explore-region">${escapeHtml(dest.country)}</div>
                      <h3 class="explore-title" style="margin-top: 4px;">${escapeHtml(dest.name)}</h3>
                      <div class="trip-meta-grid">
                        <div>
                          <span class="trip-meta-label">Período</span>
                          <strong>${escapeHtml(trip.date_range)}</strong>
                        </div>
                        <div>
                          <span class="trip-meta-label">Viajantes</span>
                          <strong>${escapeHtml(trip.travelers)}</strong>
                        </div>
                        <div>
                          <span class="trip-meta-label">Travel Designer</span>
                          <strong>${escapeHtml(trip.designer)}</strong>
                        </div>
                        <div>
                          <span class="trip-meta-label">Duração</span>
                          <strong>${escapeHtml(dest.days)}</strong>
                        </div>
                      </div>
                      <p class="explore-desc" style="margin-bottom: 14px;">${escapeHtml(noteText)}</p>
                      <button class="btn-outline-dark" type="button" data-open-detail="${dest.id}">
                        Ver detalhes do roteiro
                      </button>
                    </div>
                  </article>
                `;
              })
              .join('')
          : !state.tripsError
            ? `<div class="empty-state">
              <h3 class="empty-title">Nenhuma viagem ativa ainda</h3>
              <p class="empty-desc">Explore nossas viagens autorais e solicite uma proposta personalizada.</p>
              <button class="btn-outline-dark" type="button" data-action="go-explore">Explorar destinos</button>
            </div>`
            : ''
      }
    `;
  }

  function renderFavorites() {
    const favList = state.destinations.filter((d) => state.favorites.has(d.id));

    return `
      <header class="explore-header">
        <h2 class="page-title">Favoritos</h2>
        <p class="page-subtitle">Sua coleção pessoal de destinos e inspirações Kaya Mundi.</p>
      </header>

      ${
        state.favoritesError
          ? `<div class="screen-pad" style="padding-top: 0;">
              <div class="auth-banner auth-banner--error">${escapeHtml(state.favoritesError)}</div>
              <button class="btn-outline-dark" type="button" data-action="reload-favorites">
                Tentar novamente
              </button>
            </div>`
          : ''
      }

      ${
        !state.favoritesError && favList.length
          ? `<div class="explore-list">
              ${favList
                .map(
                  (d) => `
                  <article class="explore-card" data-open-detail="${d.id}">
                    <div class="explore-media" style="height: 196px;">
                      <img src="${d.heroImage}" alt="${d.name}" loading="lazy" />
                      <div class="hero-card-top">
                        <span class="pill-glass">${d.badge}</span>
                        <button class="fav-btn is-fav" type="button" aria-label="Remover ${d.name}" data-fav="${d.id}">
                          ${heartSvg(true)}
                        </button>
                      </div>
                    </div>
                    <div class="explore-body">
                      <div class="explore-top">
                        <span class="explore-region">${d.country}</span>
                        <span class="explore-days">${d.days}</span>
                      </div>
                      <h3 class="explore-title">${d.name}</h3>
                      <p class="explore-desc">${d.shortDesc}</p>
                      <div class="explore-bottom">
                        <span>A partir de ${d.priceFrom}</span>
                        <span style="color: var(--accent-terra);">Abrir detalhes →</span>
                      </div>
                    </div>
                  </article>
                `
                )
                .join('')}
            </div>`
          : !state.favoritesError
            ? `<div class="empty-state">
              <h3 class="empty-title">Seus favoritos estão vazios</h3>
              <p class="empty-desc">Toque no coração em qualquer destino para salvar aqui suas próximas inspirações de viagem.</p>
              <button class="btn-outline-dark" type="button" data-action="go-explore">Descobrir destinos</button>
            </div>`
            : ''
      }
    `;
  }

  function renderProfile() {
    if (state.profileError) {
      return `
        <header class="explore-header">
          <h2 class="page-title">Perfil</h2>
          <p class="page-subtitle">Seus dados pessoais e atendimento consultivo.</p>
        </header>

        <div class="screen-pad" style="padding-top: 0;">
          <div class="auth-banner auth-banner--error">${escapeHtml(state.profileError)}</div>
          <button class="btn-outline-dark" type="button" data-action="reload-profile" style="margin-bottom: 14px;">
            Tentar novamente
          </button>
          <button class="btn-danger-outline" type="button" data-action="logout">
            Sair da conta
          </button>
        </div>
      `;
    }

    if (!state.profile) {
      return `
        <header class="explore-header">
          <h2 class="page-title">Perfil</h2>
          <p class="page-subtitle">Seus dados pessoais e atendimento consultivo.</p>
        </header>

        <div class="screen-pad" style="padding-top: 0;">
          <div class="auth-banner auth-banner--warn">
            Seu registro de perfil ainda não foi encontrado no banco de dados. Se você acabou de criar sua conta, aguarde um instante e recarregue.
          </div>
          <button class="btn-outline-dark" type="button" data-action="reload-profile" style="margin-bottom: 14px;">
            Recarregar perfil
          </button>
          <button class="btn-danger-outline" type="button" data-action="logout">
            Sair da conta
          </button>
        </div>
      `;
    }

    const p = state.profile;

    return `
      <header class="explore-header">
        <h2 class="page-title">Perfil</h2>
        <p class="page-subtitle">Seus dados pessoais e atendimento consultivo.</p>
      </header>

      <section class="profile-hero">
        <div class="avatar-circle">${escapeHtml(getInitials(p.full_name))}</div>
        <div style="flex: 1; min-width: 0;">
          <h3 class="profile-name">${escapeHtml(p.full_name)}</h3>
          <span class="profile-tier">Viajante Kaya Privé</span>
        </div>
      </section>

      <div class="filter-label">Dados da conta</div>
      <div class="pref-list" style="margin-bottom: 18px;">
        <div class="pref-item">
          <span>Nome completo</span>
          <span class="pref-val">${escapeHtml(p.full_name)}</span>
        </div>
        <div class="pref-item">
          <span>E-mail</span>
          <span class="pref-val">${escapeHtml(p.email)}</span>
        </div>
        <div class="pref-item">
          <span>Telefone</span>
          <span class="pref-val">${escapeHtml(p.phone || 'Não informado')}</span>
        </div>
      </div>

      <div class="screen-pad" style="padding-top: 0; margin-bottom: 20px;">
        <button class="btn-outline-dark" type="button" data-action="edit-profile">
          Editar informações
        </button>
      </div>

      <section class="concierge-card">
        <div class="pillar-kicker">Atendimento Kaya Mundi</div>
        <div class="pillar-title">Fale com a nossa equipe</div>
        <p class="pillar-desc" style="margin-bottom: 12px;">
          Atendimento dedicado para dúvidas e ajustes de roteiro pelo WhatsApp +55 14 99881-9570.
        </p>
        <button class="btn-outline-dark" type="button" data-action="concierge">
          Falar no WhatsApp (+55 14 99881-9570)
        </button>
      </section>

      <div class="filter-label">Seu estilo de viagem</div>
      <div class="pref-list">
        <div class="pref-item">
          <span>Ritmo preferido</span>
          <span class="pref-val">${escapeHtml(p.travel_pace || 'Não definido')}</span>
        </div>
        <div class="pref-item">
          <span>Hospedagem</span>
          <span class="pref-val">${escapeHtml(p.accommodation_pref || 'Não definida')}</span>
        </div>
        <div class="pref-item">
          <span>Favoritos salvos</span>
          <span class="pref-val">${state.favorites.size} destinos</span>
        </div>
      </div>

      <div class="filter-label">Notificações</div>
      <div class="pref-list" style="margin-bottom: 18px;">
        <div class="pref-item">
          <span>Alertas no app (Push)</span>
          <label class="kaya-switch">
            <input type="checkbox" data-notif-pref="push_opt_in" ${p.push_opt_in !== false ? 'checked' : ''} />
            <span class="kaya-switch-slider"></span>
          </label>
        </div>
        <div class="pref-item">
          <span>Atualizações por WhatsApp</span>
          <label class="kaya-switch">
            <input type="checkbox" data-notif-pref="whatsapp_opt_in" ${p.whatsapp_opt_in !== false ? 'checked' : ''} />
            <span class="kaya-switch-slider"></span>
          </label>
        </div>
      </div>

      <div class="screen-pad" style="padding-top: 0; margin-bottom: 12px;">
        <button class="btn-outline-dark" type="button" data-action="open-notifications">
          Central de notificações${getUnreadCount() ? ` (${getUnreadCount()})` : ''}
        </button>
      </div>

      <div class="screen-pad" style="padding-top: 0;">
        <button class="btn-danger-outline" type="button" data-action="logout">
          Sair da conta
        </button>
      </div>

      <p style="text-align: center; font-size: 11px; color: var(--ink-muted); letter-spacing: 0.04em; padding: 0 22px 18px; margin: 0;">
        App desenvolvido por <strong>EventHorizon</strong>
      </p>
    `;
  }

  function renderCurrentTab() {
    const renderers = {
      home: renderHome,
      explore: renderExplore,
      trips: renderTrips,
      favorites: renderFavorites,
      profile: renderProfile
    };
    els.screenContainer.innerHTML = renderers[state.activeTab]();
    bindScreenEvents();
  }

  function renderDetail(destId) {
    const d = getDestById(destId);
    if (!d) return;
    state.activeDetailId = destId;
    const isFav = state.favorites.has(d.id);

    els.detailOverlay.innerHTML = `
      <div class="detail-scroll">
        <div class="detail-hero">
          <img src="${escapeHtml(d.heroImage)}" alt="${escapeHtml(d.name)}" />
          <div class="detail-hero-scrim"></div>
          <div class="detail-topbar">
            <button class="detail-circle-btn" type="button" aria-label="Voltar" data-action="close-detail">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
            </button>
            <button class="detail-circle-btn ${isFav ? 'is-fav' : ''}" type="button" aria-label="Adicionar aos favoritos" data-detail-fav="${escapeHtml(d.id)}">
              ${heartSvg(isFav)}
            </button>
          </div>
          <div class="detail-hero-content">
            <div class="detail-region">${escapeHtml(d.region)} · ${escapeHtml(d.country)}</div>
            <h2 class="detail-title">${escapeHtml(d.name)}</h2>
          </div>
        </div>

        <div class="detail-content">
          <div class="detail-facts">
            <div class="fact-box">
              <span class="fact-label">Duração</span>
              <span class="fact-val">${escapeHtml(d.days)}</span>
            </div>
            <div class="fact-box">
              <span class="fact-label">Período ideal</span>
              <span class="fact-val">${escapeHtml(d.bestPeriod)}</span>
            </div>
            <div class="fact-box">
              <span class="fact-label">A partir de</span>
              <span class="fact-val">${escapeHtml(d.priceFrom)}</span>
            </div>
          </div>

          <section class="detail-section">
            <h3 class="detail-section-title">A experiência</h3>
            <p class="detail-prose">${escapeHtml(d.experienceDesc)}</p>
          </section>

          <section class="detail-section">
            <h3 class="detail-section-title">O que está incluído</h3>
            <div class="included-grid">
              ${d.included
                .map(
                  (item) => `
                  <div class="included-item">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                    <span>${escapeHtml(item)}</span>
                  </div>
                `
                )
                .join('')}
            </div>
          </section>

          <section class="detail-section">
            <h3 class="detail-section-title">Curadoria da viagem</h3>
            <div class="pillar-card">
              <div class="pillar-kicker">Hospedagem</div>
              <div class="pillar-title">${escapeHtml(d.accommodation.title)}</div>
              <p class="pillar-desc">${escapeHtml(d.accommodation.desc)}</p>
            </div>
            <div class="pillar-card">
              <div class="pillar-kicker">Transporte</div>
              <div class="pillar-title">${escapeHtml(d.transport.title)}</div>
              <p class="pillar-desc">${escapeHtml(d.transport.desc)}</p>
            </div>
            <div class="pillar-card">
              <div class="pillar-kicker">Passeios</div>
              <div class="pillar-title">${escapeHtml(d.tours.title)}</div>
              <p class="pillar-desc">${escapeHtml(d.tours.desc)}</p>
            </div>
          </section>

          <section class="detail-section">
            <h3 class="detail-section-title">Roteiro dia a dia</h3>
            <div class="itinerary-list">
              ${d.itinerary
                .map(
                  (step, idx) => `
                  <div class="day-card ${idx === 0 ? 'is-open' : ''}">
                    <button class="day-head" type="button" data-toggle-day>
                      <div>
                        <span class="day-num">${escapeHtml(step.day)}</span>
                        <span class="day-title">${escapeHtml(step.title)}</span>
                      </div>
                      <svg class="day-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
                    </button>
                    <div class="day-body">${escapeHtml(step.desc)}</div>
                  </div>
                `
                )
                .join('')}
            </div>
          </section>

          <section class="detail-section">
            <h3 class="detail-section-title">Galeria de fotos</h3>
            <div class="gallery-row">
              ${d.gallery
                .map(
                  (imgSrc) => `
                  <div class="gallery-thumb" data-lightbox="${escapeHtml(imgSrc)}">
                    <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(d.name)}" loading="lazy" />
                  </div>
                `
                )
                .join('')}
            </div>
          </section>
        </div>
      </div>

      <div class="detail-cta-bar">
        <div>
          <span class="cta-price-label">A partir de</span>
          <span class="cta-price-val">${escapeHtml(d.priceFrom)}</span>
        </div>
        <button class="btn-reserve" type="button" data-open-reserve="${escapeHtml(d.id)}">
          Solicitar reserva
        </button>
      </div>
    `;

    els.detailOverlay.classList.add('is-open');
    els.detailOverlay.setAttribute('aria-hidden', 'false');
    bindDetailEvents();
  }

  function closeDetail() {
    els.detailOverlay.classList.remove('is-open');
    els.detailOverlay.setAttribute('aria-hidden', 'true');
    state.activeDetailId = null;
  }

  function openEditProfileSheet() {
    if (!state.session || !state.profile) return;
    const p = state.profile;

    els.bottomSheet.innerHTML = `
      <div class="sheet-handle"></div>
      <div class="explore-region" style="margin-bottom: 4px;">Dados do viajante</div>
      <h3 class="detail-section-title" style="font-size: 26px; margin-bottom: 12px;">Editar informações</h3>
      <form id="editProfileForm">
        <div class="form-group">
          <label class="form-label" for="editFullName">Nome completo</label>
          <input class="form-control" id="editFullName" type="text" value="${escapeHtml(p.full_name)}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="editPhone">Telefone</label>
          <input class="form-control" id="editPhone" type="tel" value="${escapeHtml(p.phone || '')}" placeholder="(11) 99999-9999" required />
        </div>
        <div id="editProfileError" class="auth-banner auth-banner--error" style="display: none;"></div>
        <button class="btn-reserve" style="width: 100%; margin-top: 4px;" type="submit" id="saveProfileBtn">
          Salvar alterações
        </button>
      </form>
    `;

    els.sheetBackdrop.classList.add('is-open');
    els.sheetBackdrop.setAttribute('aria-hidden', 'false');

    document.getElementById('editProfileForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fullName = document.getElementById('editFullName').value.trim();
      const phone = document.getElementById('editPhone').value.trim();
      const errEl = document.getElementById('editProfileError');
      const saveBtn = document.getElementById('saveProfileBtn');

      if (fullName.length < 3) {
        errEl.textContent = 'Informe seu nome completo.';
        errEl.style.display = 'block';
        return;
      }
      if (phone.replace(/\D/g, '').length < 10) {
        errEl.textContent = 'Informe um telefone válido com DDD.';
        errEl.style.display = 'block';
        return;
      }

      saveBtn.disabled = true;
      saveBtn.innerHTML = '<span class="btn-spinner"></span>Salvando...';
      errEl.style.display = 'none';

      try {
        const updatedProfile = await Auth.updateProfile(state.session.user.id, { fullName, phone });
        if (!updatedProfile) {
          throw new Error('Não foi possível confirmar os dados atualizados do perfil.');
        }
        state.profile = updatedProfile;
        state.profileError = '';
        closeSheet();
        renderCurrentTab();
        showToast('Perfil atualizado com sucesso');
      } catch (err) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Salvar alterações';
        errEl.textContent = err.message;
        errEl.style.display = 'block';
      }
    });
  }

  function openReserveSheet(destId) {
    if (!requireAuth(null, 'Entre na sua conta para solicitar uma reserva personalizada.')) {
      return;
    }

    const d = getDestById(destId);
    if (!d) return;

    els.bottomSheet.innerHTML = `
      <div class="sheet-handle"></div>
      <div class="explore-region" style="margin-bottom: 4px;">Solicitação personalizada</div>
      <h3 class="detail-section-title" style="font-size: 26px; margin-bottom: 6px;">${d.name}</h3>
      <p class="detail-prose" style="margin-bottom: 16px;">
        Nossa equipe de Travel Designers prepara sua proposta sob medida em até 24 horas úteis, sem compromisso.
      </p>
      <form id="reserveForm">
        <div class="form-group">
          <label class="form-label" for="resMonth">Período desejado</label>
          <input class="form-control" id="resMonth" type="text" value="${d.bestPeriod.split(' ')[0]} / 2027" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="resGuests">Número de viajantes</label>
          <select class="form-control" id="resGuests">
            <option value="2 viajantes">2 viajantes (Casal / Dupla)</option>
            <option value="1 viajante">1 viajante (Solo)</option>
            <option value="4 viajantes">4 viajantes (Família / Amigos)</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="resNotes">Preferências ou pedidos especiais</label>
          <textarea class="form-control" id="resNotes" rows="2" placeholder="Ex.: comemoração especial, ritmo mais tranquilo, hotel boutique..."></textarea>
        </div>
        <div id="reserveError" class="auth-banner auth-banner--error" style="display: none;"></div>
        <button class="btn-reserve" style="width: 100%; margin-top: 4px;" type="submit" id="reserveSubmitBtn">
          Enviar solicitação de reserva
        </button>
      </form>
    `;

    els.sheetBackdrop.classList.add('is-open');
    els.sheetBackdrop.setAttribute('aria-hidden', 'false');

    document.getElementById('reserveForm').addEventListener('submit', async (e) => {
      e.preventDefault();

      const dateRange = document.getElementById('resMonth').value.trim() || d.bestPeriod;
      const travelers = document.getElementById('resGuests').value;
      const notes = document.getElementById('resNotes').value.trim();
      const errEl = document.getElementById('reserveError');
      const submitBtn = document.getElementById('reserveSubmitBtn');

      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span class="btn-spinner"></span>Enviando solicitação...';
      errEl.style.display = 'none';

      try {
        const createdTrip = await Auth.createTripRequest(state.session.user.id, {
          destinationId: d.id,
          dateRange,
          travelers,
          notes
        });
        state.myTrips.unshift(createdTrip);
        state.tripsError = '';
        loadNotificationsForUser(state.session.user.id);

        els.bottomSheet.innerHTML = `
          <div class="sheet-handle"></div>
          <div style="text-align: center; padding: 12px 4px 8px;">
            <div style="width: 52px; height: 52px; border-radius: 50%; background: var(--accent-terra-soft); color: var(--accent-terra); display: inline-flex; align-items: center; justify-content: center; margin-bottom: 14px;">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>
            </div>
            <h3 class="detail-section-title" style="font-size: 26px;">Solicitação recebida</h3>
            <p class="detail-prose" style="margin-bottom: 18px;">
              Sua intenção de viagem para <strong>${escapeHtml(d.name)}</strong> já aparece em <strong>Minhas viagens</strong>. Nossa equipe entrará em contato em breve.
            </p>
            <button class="btn-reserve" style="width: 100%;" type="button" id="goTripsAfterReserve">
              Ver em Minhas viagens
            </button>
          </div>
        `;

        document.getElementById('goTripsAfterReserve').addEventListener('click', () => {
          closeSheet();
          closeDetail();
          setActiveTab('trips');
        });
      } catch (err) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Enviar solicitação de reserva';
        errEl.textContent = err.message || 'Não foi possível enviar sua solicitação. Tente novamente.';
        errEl.style.display = 'block';
      }
    });
  }

  function closeSheet() {
    els.sheetBackdrop.classList.remove('is-open');
    els.sheetBackdrop.setAttribute('aria-hidden', 'true');
  }

  function bindScreenEvents() {
    els.screenContainer.querySelectorAll('[data-open-detail]').forEach((el) => {
      el.addEventListener('click', () => renderDetail(el.dataset.openDetail));
    });

    els.screenContainer.querySelectorAll('[data-fav]').forEach((btn) => {
      btn.addEventListener('click', (e) => toggleFavorite(btn.dataset.fav, e));
    });

    els.screenContainer.querySelectorAll('[data-action="go-search"]').forEach((btn) => {
      btn.addEventListener('click', () => setActiveTab('explore', { focusSearch: true }));
    });

    els.screenContainer.querySelectorAll('[data-action="go-explore"]').forEach((btn) => {
      btn.addEventListener('click', () => setActiveTab('explore'));
    });

    els.screenContainer.querySelectorAll('[data-action="concierge"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const msg = encodeURIComponent('Olá! Vim pelo app da Kaya Mundi. Gostaria de conversar sobre uma viagem.');
        window.open(`https://wa.me/5514998819570?text=${msg}`, '_blank', 'noopener');
      });
    });

    els.screenContainer.querySelectorAll('[data-action="open-notifications"]').forEach((btn) => {
      btn.addEventListener('click', openNotifications);
    });

    els.screenContainer.querySelectorAll('[data-notif-pref]').forEach((input) => {
      input.addEventListener('change', async () => {
        if (!state.session || !state.session.user || !state.profile) return;
        const field = input.dataset.notifPref;
        const checked = input.checked;
        input.disabled = true;
        try {
          if (field === 'push_opt_in' && Push) {
            if (checked) {
              const res = await Push.requestPermissionAndRegister(state.session.user.id);
              if (!res.granted) {
                input.checked = false;
                showToast(
                  res.reason === 'not-configured'
                    ? 'Push web ainda não configurado no servidor.'
                    : res.reason === 'unsupported'
                      ? 'Este navegador não suporta notificações push.'
                      : res.reason === 'storage-error'
                        ? 'Não foi possível salvar a inscrição de push. Tente novamente.'
                        : 'Permissão de notificação não concedida.'
                );
                return;
              }
            } else {
              await Push.disableWebPush(state.session.user.id);
            }
          }

          const updated = await Auth.updateNotificationPreferences(state.session.user.id, {
            pushOptIn: field === 'push_opt_in' ? checked : undefined,
            whatsappOptIn: field === 'whatsapp_opt_in' ? checked : undefined
          });
          state.profile = { ...state.profile, ...updated };
          showToast('Preferência de notificação atualizada.');
        } catch (err) {
          input.checked = !checked;
          showToast(err.message || 'Erro ao salvar preferência.');
        } finally {
          input.disabled = false;
        }
      });
    });

    els.screenContainer.querySelectorAll('[data-action="open-auth"]').forEach((btn) => {
      btn.addEventListener('click', () => openAuth('welcome'));
    });

    els.screenContainer.querySelectorAll('[data-action="install-pwa"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (triggerPwaInstall) triggerPwaInstall();
      });
    });

    els.screenContainer.querySelectorAll('[data-action="edit-profile"]').forEach((btn) => {
      btn.addEventListener('click', openEditProfileSheet);
    });

    els.screenContainer.querySelectorAll('[data-action="reload-catalog"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        await loadCatalog();
        renderCurrentTab();
      });
    });

    els.screenContainer.querySelectorAll('[data-action="reload-profile"], [data-action="reload-favorites"], [data-action="reload-trips"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!state.session || !state.session.user) return;
        btn.disabled = true;
        await loadUserData(state.session.user);
        renderCurrentTab();
      });
    });

    els.screenContainer.querySelectorAll('[data-action="logout"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const userId =
            state.session && state.session.user ? state.session.user.id : null;
          if (Push && Push.clearForUser && userId) {
            await Push.clearForUser(userId);
          }
          await Auth.signOut();
          state.session = null;
          state.profile = null;
          state.profileError = '';
          state.favorites = new Set();
          state.favoritesError = '';
          state.myTrips = [];
          state.tripsError = '';
          state.activeTab = 'home';
          document.querySelectorAll('.nav-item').forEach((nav) => {
            nav.classList.toggle('is-active', nav.dataset.tab === 'home');
          });
          renderCurrentTab();
          openAuth('welcome');
          showToast('Você saiu da sua conta.');
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    els.screenContainer.querySelectorAll('[data-region]').forEach((chip) => {
      chip.addEventListener('click', () => {
        state.selectedRegion = chip.dataset.region;
        renderCurrentTab();
      });
    });

    els.screenContainer.querySelectorAll('[data-style]').forEach((chip) => {
      chip.addEventListener('click', () => {
        state.selectedStyle = state.selectedStyle === chip.dataset.style ? null : chip.dataset.style;
        renderCurrentTab();
      });
    });

    const searchInput = document.getElementById('exploreSearchInput');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        const pos = e.target.selectionStart;
        state.exploreQuery = e.target.value;
        renderCurrentTab();
        const restored = document.getElementById('exploreSearchInput');
        if (restored) {
          restored.focus();
          restored.setSelectionRange(pos, pos);
        }
      });
    }

    const clearBtn = els.screenContainer.querySelector('[data-action="clear-search"]');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        state.exploreQuery = '';
        renderCurrentTab();
      });
    }

    const resetBtn = els.screenContainer.querySelector('[data-action="reset-filters"]');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        state.exploreQuery = '';
        state.selectedRegion = 'Todos';
        state.selectedStyle = null;
        renderCurrentTab();
      });
    }
  }

  function bindDetailEvents() {
    const closeBtn = els.detailOverlay.querySelector('[data-action="close-detail"]');
    if (closeBtn) closeBtn.addEventListener('click', closeDetail);

    const favBtn = els.detailOverlay.querySelector('[data-detail-fav]');
    if (favBtn) {
      favBtn.addEventListener('click', (e) => toggleFavorite(favBtn.dataset.detailFav, e));
    }

    els.detailOverlay.querySelectorAll('[data-toggle-day]').forEach((btn) => {
      btn.addEventListener('click', () => {
        btn.closest('.day-card').classList.toggle('is-open');
      });
    });

    els.detailOverlay.querySelectorAll('[data-lightbox]').forEach((thumb) => {
      thumb.addEventListener('click', () => {
        els.lightbox.innerHTML = `
          <button class="lightbox-close" type="button" aria-label="Fechar foto">✕</button>
          <img src="${thumb.dataset.lightbox}" alt="Galeria Kaya Mundi" />
        `;
        els.lightbox.classList.add('is-open');
        els.lightbox.querySelector('.lightbox-close').addEventListener('click', () => {
          els.lightbox.classList.remove('is-open');
        });
      });
    });

    const reserveBtn = els.detailOverlay.querySelector('[data-open-reserve]');
    if (reserveBtn) {
      reserveBtn.addEventListener('click', () => openReserveSheet(reserveBtn.dataset.openReserve));
    }
  }

  els.bottomNav.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeDetail();
      setActiveTab(btn.dataset.tab);
    });
  });

  els.sheetBackdrop.addEventListener('click', (e) => {
    if (e.target === els.sheetBackdrop) closeSheet();
  });

  els.lightbox.addEventListener('click', (e) => {
    if (e.target === els.lightbox) els.lightbox.classList.remove('is-open');
  });

  if (els.toggleFrameBtn) {
    els.toggleFrameBtn.addEventListener('click', () => {
      els.desktopStage.classList.toggle('is-expanded');
    });
  }

  async function syncNotificationsAndPush(user) {
    if (!user) return;
    await loadNotificationsForUser(user.id);
    startNotificationsRealtime(user.id);

    if (Push) {
      Push.initForUser(user.id, {
        pushOptIn: !state.profile || state.profile.push_opt_in !== false,
        onForegroundNotification(notif) {
          loadNotificationsForUser(user.id);
          if (notif && notif.title) {
            showToast(notif.title);
          }
        },
        onNotificationTap() {
          setActiveTab('trips');
        }
      });
    }
  }

  function requestNotificationPermissionOnLaunch() {
    // No Web Push a permissão é solicitada somente por ação do usuário
    // (botão "Ativar" na Central de Notificações ou toggle do Perfil).
    // No app nativo, `syncNotificationsAndPush` chama Push.initForUser no login.
  }

  async function handleNotificationClick(data) {
    if (!state.session || !data) return;

    if (data.related_trip_id) {
      closeNotifications();
      setActiveTab('trips');
    } else {
      await openNotifications();
    }

    if (data.notification_id) {
      markNotificationAsRead(data.notification_id);
    }
  }

  async function handleNotificationDeepLink() {
    try {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get('tab');
      const notificationId = params.get('notif');

      if (!tab && !notificationId) return;
      if (!state.session) return;

      if (tab === 'trips') setActiveTab('trips');
      if (notificationId) await openNotifications();

      const url = new URL(window.location.href);
      url.searchParams.delete('tab');
      url.searchParams.delete('notif');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch (_) {
      // ignora URL malformada
    }
  }

  function bindServiceWorkerMessages() {
    if (!('serviceWorker' in navigator)) return;

    navigator.serviceWorker.ready
      .then((registration) => {
        registration.addEventListener('message', (event) => {
          const payload = event.data || {};

          if (payload.type === 'kaya-push-subscription-change') {
            if (state.session && state.session.user && Push && Push.resubscribeWebPush) {
              Push.resubscribeWebPush(state.session.user.id);
            }
            return;
          }

          if (payload.type === 'kaya-notification-click') {
            handleNotificationClick(payload.data || {});
          }
        });
      })
      .catch(() => {});
  }

  async function initApp() {
    bindServiceWorkerMessages();
    requestNotificationPermissionOnLaunch();
    renderCurrentTab();

    if (!isPwaInstalled) {
      await loadCatalog();
      renderCurrentTab();
      return;
    }

    const [session] = await Promise.all([
      Auth.getSession(),
      loadCatalog()
    ]);

    if (session) {
      state.session = session;
      await loadUserData(session.user);
      await syncNotificationsAndPush(session.user);
      closeAuth();
      renderCurrentTab();
      handleNotificationDeepLink();
    } else {
      renderCurrentTab();
      openAuth('welcome');
    }

    Auth.onAuthStateChange((event, nextSession) => {
      const previousUserId =
        state.session && state.session.user ? state.session.user.id : null;
      state.session = nextSession || null;

      if (nextSession && nextSession.user) {
        // Adia chamadas ao Supabase para fora do lock interno de onAuthStateChange (evita deadlock no supabase-js v2)
        setTimeout(async () => {
          try {
            await loadUserData(nextSession.user);
            await syncNotificationsAndPush(nextSession.user);
            if (event === 'SIGNED_IN') {
              closeAuth();
            }
            renderCurrentTab();
            handleNotificationDeepLink();
          } catch (err) {
            console.warn('[KayaMundi] Erro ao sincronizar sessão:', err);
          }
        }, 0);
      } else if (event === 'SIGNED_OUT') {
        if (Push && Push.clearForUser && previousUserId) {
          Push.clearForUser(previousUserId);
        }
        stopNotificationsRealtime();
        state.profile = null;
        state.profileError = '';
        state.favorites = new Set();
        state.favoritesError = '';
        state.myTrips = [];
        state.tripsError = '';
        state.notifications = [];
        renderCurrentTab();
      }
    });
  }

  function initPwaInstall() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('[KayaMundi] Falha ao registrar Service Worker:', err);
      });
    }

    const banner = document.getElementById('pwaInstallBanner');
    const installBtn = document.getElementById('pwaInstallBtn');
    const dismissBtn = document.getElementById('pwaInstallDismiss');
    const desktopBtn = document.getElementById('desktopInstallBtn');
    if (!banner || !installBtn) return;

    // Já está rodando instalado como PWA: mantém botões ocultos
    if (isPwaInstalled) {
      banner.hidden = true;
      if (desktopBtn) desktopBtn.hidden = true;
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const wantsInstallFromPreview = params.has('instalar') || params.has('install');
    const isIos =
      /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    let deferredPrompt = null;
    let dismissed = false;

    function showInstallUi(highlight) {
      if (desktopBtn) desktopBtn.hidden = false;
      if (dismissed) return;
      banner.hidden = false;
      banner.classList.toggle('is-highlighted', Boolean(highlight));
    }

    function hideInstallUi() {
      banner.hidden = true;
      if (desktopBtn) desktopBtn.hidden = true;
    }

    function openManualInstallSheet(customMessage) {
      const intro =
        customMessage ||
        'Baixe o app completo para liberar cadastro, favoritos, minhas viagens e solicitações de reserva.';
      const hasNativePrompt = Boolean(deferredPrompt);
      const stepsHtml = hasNativePrompt
        ? ''
        : isIos
          ? `
            <ol class="pwa-ios-steps">
              <li>Toque no ícone <strong>Compartilhar</strong> (quadrado com seta para cima) na barra do Safari.</li>
              <li>Role as opções e toque em <strong>Adicionar à Tela de Início</strong>.</li>
              <li>Confirme tocando em <strong>Adicionar</strong> no canto superior direito.</li>
            </ol>
          `
          : `
            <ol class="pwa-ios-steps">
              <li>Abra o menu do navegador (<strong>⋮</strong> no canto superior direito).</li>
              <li>Toque em <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.</li>
              <li>Confirme para criar o ícone do <strong>Kaya Mundi</strong> no seu aparelho.</li>
            </ol>
          `;

      els.bottomSheet.innerHTML = `
        <div class="sheet-handle"></div>
        <div class="explore-region" style="margin-bottom: 4px;">Aplicativo completo</div>
        <h3 class="detail-section-title" style="font-size: 26px; margin-bottom: 6px;">Baixar app completo</h3>
        <p style="font-size: 13px; color: var(--ink-secondary); line-height: 1.45; margin-bottom: 14px;">
          ${escapeHtml(intro)}
        </p>
        ${stepsHtml}
        ${
          hasNativePrompt
            ? `<button class="btn-reserve" style="width: 100%;" type="button" id="sheetNativeInstallBtn">Baixar app completo</button>`
            : `<button class="btn-reserve" style="width: 100%;" type="button" id="closePwaSheetBtn">Entendi</button>`
        }
      `;
      els.sheetBackdrop.classList.add('is-open');
      els.sheetBackdrop.setAttribute('aria-hidden', 'false');

      const nativeBtn = document.getElementById('sheetNativeInstallBtn');
      if (nativeBtn) {
        nativeBtn.addEventListener('click', async () => {
          if (!deferredPrompt) return;
          deferredPrompt.prompt();
          const choice = await deferredPrompt.userChoice;
          deferredPrompt = null;
          closeSheet();
          if (choice && choice.outcome === 'accepted') {
            hideInstallUi();
          }
        });
      }

      const closeBtn = document.getElementById('closePwaSheetBtn');
      if (closeBtn) closeBtn.addEventListener('click', closeSheet);
    }

    async function handleInstallClick(customMessage) {
      const msg = typeof customMessage === 'string' ? customMessage : '';
      if (msg) {
        openManualInstallSheet(msg);
        return;
      }
      if (deferredPrompt) {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        deferredPrompt = null;
        if (choice && choice.outcome === 'accepted') {
          hideInstallUi();
        }
        return;
      }
      openManualInstallSheet('');
    }

    triggerPwaInstall = handleInstallClick;

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      showInstallUi(wantsInstallFromPreview);
    });

    window.addEventListener('appinstalled', () => {
      deferredPrompt = null;
      hideInstallUi();
      showToast('Kaya Mundi instalado! Abra pelo ícone na tela inicial para liberar sua conta.');
    });

    installBtn.addEventListener('click', () => handleInstallClick());
    if (desktopBtn) desktopBtn.addEventListener('click', () => handleInstallClick());

    if (dismissBtn) {
      dismissBtn.addEventListener('click', () => {
        dismissed = true;
        banner.hidden = true;
      });
    }

    // No modo prévia (navegador), sempre exibe o convite de instalação
    showInstallUi(wantsInstallFromPreview);
  }

  initPwaInstall();
  initApp();
})();
