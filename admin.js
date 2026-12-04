(function () {
  const Auth = window.KayaAuth;
  const Admin = window.KayaAdmin;
  const StaticData = window.KAYA_DATA || { destinations: [], experiences: [] };

  const TRIP_STATUSES = [
    'Solicitação enviada',
    'Em análise',
    'Proposta enviada',
    'Confirmada',
    'Cancelada'
  ];

  const state = {
    session: null,
    profile: null,
    loading: true,
    error: '',
    activeTab: 'requests', // 'requests' | 'destinations' | 'experiences' | 'packages'
    statusFilter: 'Todas',
    requests: [],
    destinations: [],
    experiences: [],
    packages: [],
    modal: null // { type: 'destination' | 'experience', item: object | null }
  };

  const root = document.getElementById('adminApp');
  const toastEl = document.getElementById('adminToast');
  let toastTimer = null;

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2800);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function statusTagClass(status) {
    if (status === 'Confirmada') return 'status-tag--confirmed';
    if (status === 'Cancelada') return 'status-tag--canceled';
    if (status === 'Solicitação enviada' || status === 'Em análise') return 'status-tag--pending';
    return '';
  }

  function getDestinationName(destId) {
    const dbMatch = state.destinations.find((d) => d.id === destId);
    if (dbMatch) return dbMatch.name;
    const staticMatch = (StaticData.destinations || []).find((d) => d.id === destId);
    return staticMatch ? staticMatch.name : destId;
  }

  async function loadAdminData() {
    state.error = '';
    const [reqRes, destRes, expRes, pkgRes] = await Promise.allSettled([
      Admin.getAllTripRequests(),
      Admin.getDestinations(),
      Admin.getExperiences(),
      Admin.getTravelPackages()
    ]);

    const errors = [];

    if (reqRes.status === 'fulfilled') state.requests = reqRes.value;
    else errors.push(reqRes.reason?.message || 'Erro ao carregar solicitações.');

    // Converte data.js para o formato snake_case da tabela destinations do Supabase
    const localDests = (window.KAYA_DATA && window.KAYA_DATA.destinations) || [];
    if (localDests.length) {
      const dbMap = {};
      if (destRes.status === 'fulfilled') {
        (destRes.value || []).forEach((d) => {
          if (d.id) dbMap[d.id] = d;
        });
      }
      state.destinations = localDests.map((d, idx) => {
        const dbRow = dbMap[d.id] || {};
        return {
          id: d.id,
          name: d.name,
          country: d.country,
          region: d.region,
          featured: Boolean(d.featured),
          authorial: Boolean(d.authorial),
          badge: d.badge || 'Viagem Autoral',
          days: d.days,
          best_period: d.bestPeriod || '',
          price_from: dbRow.price_from || d.priceFrom || '',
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
          active: dbRow.active !== undefined ? Boolean(dbRow.active) : true,
          sort_order: idx + 1
        };
      });
    } else if (destRes.status === 'fulfilled') {
      state.destinations = destRes.value;
    } else {
      errors.push(destRes.reason?.message || 'Erro ao carregar destinos.');
    }

    if (expRes.status === 'fulfilled') state.experiences = expRes.value;
    else errors.push(expRes.reason?.message || 'Erro ao carregar experiências.');

    if (pkgRes.status === 'fulfilled') state.packages = pkgRes.value;
    else state.packages = [];

    if (errors.length) state.error = errors.join(' ');
  }

  function renderLogin(errorMsg = '') {
    root.innerHTML = `
      <div class="admin-gate">
        <div class="admin-gate-card">
          <div class="brand-kicker">Kaya Mundi</div>
          <h1 class="serif-title">Painel Administrativo</h1>
          <p class="gate-sub">Entre com sua conta de administrador para gerenciar solicitações, destinos, experiências e preços.</p>
          ${errorMsg ? `<div class="banner banner--error">${escapeHtml(errorMsg)}</div>` : ''}
          <form id="adminLoginForm">
            <div class="form-group">
              <label class="form-label" for="adminEmail">E-mail</label>
              <input class="form-control" id="adminEmail" type="email" autocomplete="email" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="adminPassword">Senha</label>
              <input class="form-control" id="adminPassword" type="password" autocomplete="current-password" required />
            </div>
            <button class="btn-primary" style="width: 100%; margin-top: 6px;" type="submit" id="adminLoginBtn">
              Entrar no painel
            </button>
          </form>
          <div style="margin-top: 16px; text-align: center;">
            <a class="btn-secondary" href="index.html">Voltar para o aplicativo</a>
          </div>
        </div>
      </div>
    `;

    document.getElementById('adminLoginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('adminEmail').value.trim();
      const password = document.getElementById('adminPassword').value;
      const btn = document.getElementById('adminLoginBtn');
      btn.disabled = true;
      btn.textContent = 'Entrando...';

      try {
        const data = await Auth.signIn({ email, password });
        state.session = data.session;
        state.profile = await Auth.getProfile(data.user);
        if (state.profile && state.profile.role === 'admin') {
          await loadAdminData();
        }
        render();
      } catch (err) {
        renderLogin(err.message || 'Falha ao autenticar.');
      }
    });
  }

  function renderAccessDenied() {
    const email = (state.session && state.session.user && state.session.user.email) || '';
    root.innerHTML = `
      <div class="admin-gate">
        <div class="admin-gate-card">
          <div class="brand-kicker">Acesso restrito</div>
          <h1 class="serif-title">Permissão necessária</h1>
          <p class="gate-sub">
            A conta <strong>${escapeHtml(email)}</strong> não possui papel de administrador (<code>role = 'admin'</code>) no banco de dados.
          </p>
          <div style="display: flex; gap: 10px; flex-wrap: wrap;">
            <button class="btn-danger" type="button" id="deniedLogoutBtn">Sair da conta</button>
            <a class="btn-secondary" href="index.html">Ir para o aplicativo</a>
          </div>
        </div>
      </div>
    `;

    document.getElementById('deniedLogoutBtn').addEventListener('click', async () => {
      await Auth.signOut();
      state.session = null;
      state.profile = null;
      render();
    });
  }

  function renderRequestsTab() {
    const filtered =
      state.statusFilter === 'Todas'
        ? state.requests
        : state.requests.filter((r) => r.status === state.statusFilter);

    return `
      <div class="toolbar">
        <div class="filter-pills">
          ${['Todas', ...TRIP_STATUSES]
            .map(
              (st) => `
              <button class="pill-btn ${state.statusFilter === st ? 'is-active' : ''}" type="button" data-status-filter="${escapeHtml(st)}">
                ${escapeHtml(st)}
              </button>
            `
            )
            .join('')}
        </div>
        <button class="btn-secondary" type="button" id="refreshDataBtn">Atualizar lista</button>
      </div>

      ${
        filtered.length
          ? `<div class="cards-grid">
              ${filtered
                .map((req) => {
                  const client = req.client_profile || {};
                  const created = req.created_at
                    ? new Date(req.created_at).toLocaleDateString('pt-BR')
                    : '';
                  return `
                    <article class="admin-card" data-request-id="${escapeHtml(req.id)}">
                      <div class="card-head">
                        <div>
                          <div class="brand-kicker" style="margin-bottom: 2px;">${escapeHtml(created)}</div>
                          <h3 class="card-title">${escapeHtml(getDestinationName(req.destination_id))}</h3>
                        </div>
                        <span class="status-tag ${statusTagClass(req.status)}">${escapeHtml(req.status)}</span>
                      </div>

                      <div class="card-meta">
                        <strong>Cliente:</strong> ${escapeHtml(client.full_name || 'Não identificado')}<br />
                        <strong>Contato:</strong> ${escapeHtml(client.email || '—')} ${client.phone ? '· ' + escapeHtml(client.phone) : ''}<br />
                        <strong>Período:</strong> ${escapeHtml(req.date_range)} · <strong>Viajantes:</strong> ${escapeHtml(req.travelers)}
                      </div>

                      <div class="form-group" style="margin-bottom: 6px;">
                        <label class="form-label">Status da solicitação</label>
                        <select class="form-control req-status">
                          ${TRIP_STATUSES.map(
                            (st) => `<option value="${escapeHtml(st)}" ${req.status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
                          ).join('')}
                        </select>
                      </div>

                      <div class="form-group" style="margin-bottom: 6px;">
                        <label class="form-label">Travel Designer</label>
                        <input class="form-control req-designer" type="text" value="${escapeHtml(req.designer || '')}" />
                      </div>

                      <div class="form-group" style="margin-bottom: 6px;">
                        <label class="form-label">Observações / Notas da curadoria</label>
                        <textarea class="form-control req-notes" rows="2">${escapeHtml(req.notes || '')}</textarea>
                      </div>

                      <div class="card-actions">
                        <button class="btn-primary save-req-btn" type="button" data-save-req="${escapeHtml(req.id)}">
                          Salvar alterações
                        </button>
                      </div>
                    </article>
                  `;
                })
                .join('')}
            </div>`
          : `<div class="banner banner--warn">Nenhuma solicitação encontrada para este filtro.</div>`
      }
    `;
  }

  function renderDestinationsTab() {
    const canSeed = (StaticData.destinations || []).length > 0;
    return `
      <div class="toolbar">
        <div style="font-size: 14px; color: var(--ink-secondary);">
          ${state.destinations.length} destino(s) cadastrado(s) no Supabase
        </div>
        <div style="display: flex; gap: 10px; flex-wrap: wrap;">
          ${
            canSeed
              ? `<button class="btn-secondary" type="button" id="seedCatalogBtn">Importar catálogo do data.js</button>`
              : ''
          }
          <button class="btn-primary" type="button" id="newDestBtn">+ Novo destino</button>
        </div>
      </div>

      ${
        state.destinations.length
          ? `<div class="cards-grid">
              ${state.destinations
                .map(
                  (d) => `
                  <article class="admin-card">
                    <div class="card-head">
                      <div>
                        <div class="brand-kicker" style="margin-bottom: 2px;">${escapeHtml(d.region)} · ${escapeHtml(d.country)}</div>
                        <h3 class="card-title">${escapeHtml(d.name)}</h3>
                      </div>
                      <span class="status-tag ${d.active ? 'status-tag--confirmed' : 'status-tag--canceled'}">
                        ${d.active ? 'Ativo' : 'Oculto'}
                      </span>
                    </div>
                    <p class="card-meta">${escapeHtml(d.days)} · Melhor época: ${escapeHtml(d.best_period)}</p>

                    <div class="form-group" style="margin-bottom: 4px;">
                      <label class="form-label">Preço ("A partir de")</label>
                      <div class="inline-price-row">
                        <input class="form-control dest-price-input" type="text" value="${escapeHtml(d.price_from)}" data-price-input="${escapeHtml(d.id)}" />
                        <button class="btn-secondary" type="button" data-save-price="${escapeHtml(d.id)}">Salvar preço</button>
                      </div>
                    </div>

                    <div class="card-actions">
                      <button class="btn-secondary" type="button" data-edit-dest="${escapeHtml(d.id)}">Editar completo</button>
                      <button class="btn-danger" type="button" data-del-dest="${escapeHtml(d.id)}">Excluir</button>
                    </div>
                  </article>
                `
                )
                .join('')}
            </div>`
          : `<div class="banner banner--warn">Nenhum destino cadastrado ainda no banco. Clique em <strong>Importar catálogo do data.js</strong> para popular os destinos iniciais ou crie um novo.</div>`
      }
    `;
  }

  function renderExperiencesTab() {
    return `
      <div class="toolbar">
        <div style="font-size: 14px; color: var(--ink-secondary);">
          ${state.experiences.length} experiência(s) cadastrada(s) no Supabase
        </div>
        <button class="btn-primary" type="button" id="newExpBtn">+ Nova experiência</button>
      </div>

      ${
        state.experiences.length
          ? `<div class="cards-grid">
              ${state.experiences
                .map(
                  (exp) => `
                  <article class="admin-card">
                    <div class="card-head">
                      <div>
                        <div class="brand-kicker" style="margin-bottom: 2px;">${escapeHtml(exp.kicker)}</div>
                        <h3 class="card-title">${escapeHtml(exp.title)}</h3>
                      </div>
                      <span class="status-tag ${exp.active ? 'status-tag--confirmed' : 'status-tag--canceled'}">
                        ${exp.active ? 'Ativa' : 'Oculta'}
                      </span>
                    </div>
                    <p class="card-meta">
                      <strong>Destino:</strong> ${escapeHtml(getDestinationName(exp.destination_id))}<br />
                      ${escapeHtml(exp.sub)}
                    </p>
                    <div class="card-actions">
                      <button class="btn-secondary" type="button" data-edit-exp="${escapeHtml(exp.id)}">Editar</button>
                      <button class="btn-danger" type="button" data-del-exp="${escapeHtml(exp.id)}">Excluir</button>
                    </div>
                  </article>
                `
                )
                .join('')}
            </div>`
          : `<div class="banner banner--warn">Nenhuma experiência cadastrada no banco. Use o botão <strong>Importar catálogo do data.js</strong> na aba Destinos ou crie uma nova experiência.</div>`
      }
    `;
  }

  function renderModal() {
    if (!state.modal) return '';

    if (state.modal.type === 'destination') {
      const d = state.modal.item || {};
      const isEdit = Boolean(d.id);
      return `
        <div class="modal-backdrop" id="modalBackdrop">
          <div class="modal-card">
            <h2 class="serif-title" style="margin-bottom: 14px;">${isEdit ? 'Editar destino' : 'Novo destino'}</h2>
            <form id="destModalForm">
              <div class="modal-grid-2">
                <div class="form-group">
                  <label class="form-label">ID (slug único)</label>
                  <input class="form-control" name="id" value="${escapeHtml(d.id || '')}" ${isEdit ? 'readonly' : 'required'} placeholder="ex.: fernando-de-noronha" />
                </div>
                <div class="form-group">
                  <label class="form-label">Nome</label>
                  <input class="form-control" name="name" value="${escapeHtml(d.name || '')}" required />
                </div>
                <div class="form-group">
                  <label class="form-label">País / Estado</label>
                  <input class="form-control" name="country" value="${escapeHtml(d.country || '')}" required />
                </div>
                <div class="form-group">
                  <label class="form-label">Região</label>
                  <input class="form-control" name="region" value="${escapeHtml(d.region || 'Brasil')}" required />
                </div>
                <div class="form-group">
                  <label class="form-label">Duração</label>
                  <input class="form-control" name="days" value="${escapeHtml(d.days || '')}" placeholder="6 dias / 5 noites" required />
                </div>
                <div class="form-group">
                  <label class="form-label">Melhor época</label>
                  <input class="form-control" name="best_period" value="${escapeHtml(d.best_period || '')}" required />
                </div>
                <div class="form-group">
                  <label class="form-label">Preço ("A partir de")</label>
                  <input class="form-control" name="price_from" value="${escapeHtml(d.price_from || '')}" placeholder="R$ 14.900" required />
                </div>
                <div class="form-group">
                  <label class="form-label">Badge</label>
                  <input class="form-control" name="badge" value="${escapeHtml(d.badge || 'Viagem Autoral')}" />
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">Imagem principal (URL ou caminho)</label>
                <input class="form-control" name="hero_image" value="${escapeHtml(d.hero_image || 'images/lencois.jpg')}" required />
              </div>
              <div class="form-group">
                <label class="form-label">Estilos (separados por vírgula)</label>
                <input class="form-control" name="styles" value="${escapeHtml((d.styles || []).join(', '))}" placeholder="Praia, Natureza, Relaxamento" />
              </div>
              <div class="form-group">
                <label class="form-label">Descrição curta</label>
                <textarea class="form-control" name="short_desc" rows="2" required>${escapeHtml(d.short_desc || '')}</textarea>
              </div>
              <div class="form-group">
                <label class="form-label">Descrição da experiência</label>
                <textarea class="form-control" name="experience_desc" rows="3" required>${escapeHtml(d.experience_desc || '')}</textarea>
              </div>
              <div class="checkbox-row">
                <label><input type="checkbox" name="active" ${d.active !== false ? 'checked' : ''} /> Ativo na vitrine</label>
                <label><input type="checkbox" name="featured" ${d.featured ? 'checked' : ''} /> Em destaque</label>
                <label><input type="checkbox" name="authorial" ${d.authorial ? 'checked' : ''} /> Viagem autoral</label>
              </div>
              <div style="display: flex; gap: 10px; justify-content: flex-end;">
                <button class="btn-secondary" type="button" id="closeModalBtn">Cancelar</button>
                <button class="btn-primary" type="submit" id="saveModalBtn">Salvar destino</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (state.modal.type === 'package') {
      const p = state.modal.item || {};
      return `
        <div class="modal-backdrop" id="modalBackdrop">
          <div class="modal-card">
            <h2 class="serif-title" style="margin-bottom: 14px;">Editar pacote</h2>
            <form id="pkgModalForm">
              <div class="form-group">
                <label class="form-label">Título</label>
                <input class="form-control" name="title" value="${escapeHtml(p.title || '')}" required />
              </div>
              <div class="form-group">
                <label class="form-label">Subtítulo</label>
                <input class="form-control" name="subtitle" value="${escapeHtml(p.subtitle || '')}" />
              </div>
              <div class="modal-grid-2">
                <div class="form-group">
                  <label class="form-label">País</label>
                  <input class="form-control" name="country" value="${escapeHtml(p.country || '')}" />
                </div>
                <div class="form-group">
                  <label class="form-label">Região</label>
                  <input class="form-control" name="region" value="${escapeHtml(p.region || '')}" />
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">Descrição</label>
                <textarea class="form-control" name="description" rows="3">${escapeHtml(p.description || '')}</textarea>
              </div>
              <div style="display: flex; gap: 10px; justify-content: flex-end;">
                <button class="btn-secondary" type="button" id="closeModalBtn">Cancelar</button>
                <button class="btn-primary" type="submit" id="saveModalBtn">Salvar pacote</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    const exp = state.modal.item || {};
    const isEditExp = Boolean(exp.id);
    const destOptions = state.destinations.length
      ? state.destinations
      : StaticData.destinations || [];

    return `
      <div class="modal-backdrop" id="modalBackdrop">
        <div class="modal-card">
          <h2 class="serif-title" style="margin-bottom: 14px;">${isEditExp ? 'Editar experiência' : 'Nova experiência'}</h2>
          <form id="expModalForm">
            <div class="modal-grid-2">
              <div class="form-group">
                <label class="form-label">ID (slug único)</label>
                <input class="form-control" name="id" value="${escapeHtml(exp.id || '')}" ${isEditExp ? 'readonly' : 'required'} placeholder="ex.: exp-noronha" />
              </div>
              <div class="form-group">
                <label class="form-label">Destino vinculado</label>
                <select class="form-control" name="destination_id" required>
                  ${destOptions
                    .map(
                      (d) => `<option value="${escapeHtml(d.id)}" ${exp.destination_id === d.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Kicker (categoria curta)</label>
              <input class="form-control" name="kicker" value="${escapeHtml(exp.kicker || '')}" required />
            </div>
            <div class="form-group">
              <label class="form-label">Título</label>
              <input class="form-control" name="title" value="${escapeHtml(exp.title || '')}" required />
            </div>
            <div class="form-group">
              <label class="form-label">Subtítulo</label>
              <textarea class="form-control" name="sub" rows="2" required>${escapeHtml(exp.sub || '')}</textarea>
            </div>
            <div class="form-group">
              <label class="form-label">Imagem (URL ou caminho)</label>
              <input class="form-control" name="image" value="${escapeHtml(exp.image || 'images/lencois.jpg')}" required />
            </div>
            <div class="checkbox-row">
              <label><input type="checkbox" name="active" ${exp.active !== false ? 'checked' : ''} /> Ativa na vitrine</label>
            </div>
            <div style="display: flex; gap: 10px; justify-content: flex-end;">
              <button class="btn-secondary" type="button" id="closeModalBtn">Cancelar</button>
              <button class="btn-primary" type="submit" id="saveModalBtn">Salvar experiência</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  function renderPackagesTab() {
    return `
      <div class="admin-card" style="margin-bottom: 20px;">
        <div class="card-head">
          <div>
            <div class="brand-kicker" style="margin-bottom: 2px;">Novo pacote</div>
            <h3 class="card-title">Publicar pacote e notificar clientes</h3>
          </div>
        </div>
        <form id="newPackageForm">
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="pkgTitle">Título do pacote</label>
              <input class="form-control" id="pkgTitle" name="title" placeholder="Ex.: Patagônia Privativa 2026" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="pkgSubtitle">Subtítulo</label>
              <input class="form-control" id="pkgSubtitle" name="subtitle" placeholder="Ex.: 7 noites em lodges exclusivos" />
            </div>
            <div class="form-group">
              <label class="form-label" for="pkgCountry">País</label>
              <input class="form-control" id="pkgCountry" name="country" placeholder="Ex.: Chile & Argentina" />
            </div>
            <div class="form-group">
              <label class="form-label" for="pkgRegion">Região</label>
              <input class="form-control" id="pkgRegion" name="region" placeholder="Ex.: América do Sul" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="pkgDescription">Descrição</label>
            <textarea class="form-control" id="pkgDescription" name="description" rows="2" placeholder="Resumo do roteiro para referência interna"></textarea>
          </div>
          <div class="card-actions" style="justify-content: flex-end;">
            <button class="btn-primary" type="submit" id="createPkgBtn">Salvar pacote publicado</button>
          </div>
        </form>
      </div>

      ${
        state.packages.length
          ? `<div class="cards-grid">
              ${state.packages
                .map((pkg) => {
                  const isPublished = pkg.status === 'published';
                  return `
                    <article class="admin-card">
                      <div class="card-head">
                        <div>
                          <div class="brand-kicker" style="margin-bottom: 2px;">${escapeHtml(pkg.region || 'Kaya Mundi')}${pkg.country ? ' · ' + escapeHtml(pkg.country) : ''}</div>
                          <h3 class="card-title">${escapeHtml(pkg.title)}</h3>
                        </div>
                        <span class="status-tag ${isPublished ? 'status-tag--confirmed' : 'status-tag--pending'}">
                          ${isPublished ? 'Publicado' : escapeHtml(pkg.status)}
                        </span>
                      </div>
                      ${pkg.subtitle ? `<p class="card-meta">${escapeHtml(pkg.subtitle)}</p>` : ''}
                      <div class="card-actions">
                        <button class="btn-secondary" type="button" data-edit-pkg="${escapeHtml(pkg.id)}">Editar</button>
                        ${
                          !isPublished
                            ? `<button class="btn-secondary" type="button" data-publish-pkg="${escapeHtml(pkg.id)}">Publicar</button>`
                            : ''
                        }
                        <button class="btn-primary" type="button" data-notify-pkg="${escapeHtml(pkg.id)}" ${!isPublished ? 'disabled title="Publique o pacote antes de notificar"' : ''}>
                          Notificar todos os clientes
                        </button>
                      </div>
                    </article>
                  `;
                })
                .join('')}
            </div>`
          : `<div class="banner banner--warn">Nenhum pacote cadastrado ainda em <code>travel_packages</code>. Crie um pacote acima (após rodar o SQL de notificações no Supabase).</div>`
      }
    `;
  }

  function renderDashboard() {
    const adminName = (state.profile && state.profile.full_name) || 'Admin';

    root.innerHTML = `
      <div class="admin-shell">
        <header class="admin-topbar">
          <div>
            <div class="brand-kicker">Kaya Mundi · Curadoria &amp; Operação</div>
            <h1 class="admin-brand-title">Painel Administrativo</h1>
          </div>
          <div class="admin-user-actions">
            <span class="user-badge">${escapeHtml(adminName)}</span>
            <a class="btn-secondary" href="index.html">Ver aplicativo</a>
            <button class="btn-danger" type="button" id="adminLogoutBtn">Sair</button>
          </div>
        </header>

        <nav class="admin-tabs" aria-label="Seções administrativas">
          <button class="tab-btn ${state.activeTab === 'requests' ? 'is-active' : ''}" type="button" data-admin-tab="requests">
            Solicitações (${state.requests.length})
          </button>
          <button class="tab-btn ${state.activeTab === 'destinations' ? 'is-active' : ''}" type="button" data-admin-tab="destinations">
            Destinos &amp; Preços (${state.destinations.length})
          </button>
          <button class="tab-btn ${state.activeTab === 'experiences' ? 'is-active' : ''}" type="button" data-admin-tab="experiences">
            Experiências (${state.experiences.length})
          </button>
          <button class="tab-btn ${state.activeTab === 'packages' ? 'is-active' : ''}" type="button" data-admin-tab="packages">
            Pacotes &amp; Avisos (${state.packages.length})
          </button>
        </nav>

        ${state.error ? `<div class="banner banner--error">${escapeHtml(state.error)}</div>` : ''}

        <main>
          ${
            state.activeTab === 'requests'
              ? renderRequestsTab()
              : state.activeTab === 'destinations'
                ? renderDestinationsTab()
                : state.activeTab === 'experiences'
                  ? renderExperiencesTab()
                  : renderPackagesTab()
          }
        </main>
      </div>
      ${renderModal()}
    `;

    bindDashboardEvents();
  }

  function bindDashboardEvents() {
    document.getElementById('adminLogoutBtn')?.addEventListener('click', async () => {
      await Auth.signOut();
      state.session = null;
      state.profile = null;
      render();
    });

    root.querySelectorAll('[data-admin-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.adminTab;
        renderDashboard();
      });
    });

    root.querySelectorAll('[data-status-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.statusFilter = btn.dataset.statusFilter;
        renderDashboard();
      });
    });

    document.getElementById('refreshDataBtn')?.addEventListener('click', async () => {
      await loadAdminData();
      renderDashboard();
      showToast('Dados atualizados');
    });

    root.querySelectorAll('[data-save-req]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.saveReq;
        const card = btn.closest('[data-request-id]');
        const status = card.querySelector('.req-status').value;
        const designer = card.querySelector('.req-designer').value;
        const notes = card.querySelector('.req-notes').value;

        btn.disabled = true;
        btn.textContent = 'Salvando...';
        try {
          const updated = await Admin.updateTripRequest(id, { status, designer, notes });
          const idx = state.requests.findIndex((r) => r.id === id);
          if (idx !== -1) {
            state.requests[idx] = { ...state.requests[idx], ...updated };
          }
          renderDashboard();
          showToast('Solicitação atualizada');
        } catch (err) {
          btn.disabled = false;
          btn.textContent = 'Salvar alterações';
          showToast(err.message || 'Erro ao atualizar solicitação');
        }
      });
    });

    document.getElementById('seedCatalogBtn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Importando...';
      try {
        const staticDests = StaticData.destinations || [];
        const staticExps = StaticData.experiences || [];
        await Admin.seedCatalog({
          destinations: staticDests,
          experiences: staticExps
        });

        const validIds = new Set(staticDests.map((d) => d.id));
        const legacyIds = new Set([
          'patagonia-torres',
          'toscana-italia',
          'kyoto-japao',
          'marrakech-deserto',
          'bora-bora-polinesia',
          'banff-rochosas'
        ]);
        const toRemove = state.destinations.filter(
          (d) => legacyIds.has(d.id) && !validIds.has(d.id)
        );
        for (const oldDest of toRemove) {
          await Admin.deleteDestination(oldDest.id);
        }

        await loadAdminData();
        renderDashboard();
        showToast('Catálogo sincronizado com o site oficial no Supabase!');
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Importar catálogo do data.js';
        showToast(err.message || 'Erro ao importar catálogo');
      }
    });

    root.querySelectorAll('[data-save-price]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.savePrice;
        const dest = state.destinations.find((d) => d.id === id);
        const input = root.querySelector(`[data-price-input="${id}"]`);
        if (!dest || !input) return;

        btn.disabled = true;
        try {
          const updated = await Admin.upsertDestination({
            ...dest,
            price_from: input.value.trim()
          });
          const idx = state.destinations.findIndex((d) => d.id === id);
          if (idx !== -1) state.destinations[idx] = updated;
          showToast('Preço atualizado');
        } catch (err) {
          showToast(err.message || 'Erro ao atualizar preço');
        } finally {
          btn.disabled = false;
        }
      });
    });

    document.getElementById('newDestBtn')?.addEventListener('click', () => {
      state.modal = { type: 'destination', item: null };
      renderDashboard();
    });

    root.querySelectorAll('[data-edit-dest]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.destinations.find((d) => d.id === btn.dataset.editDest);
        state.modal = { type: 'destination', item };
        renderDashboard();
      });
    });

    root.querySelectorAll('[data-del-dest]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.delDest;
        if (!window.confirm('Tem certeza que deseja excluir este destino?')) return;
        try {
          await Admin.deleteDestination(id);
          state.destinations = state.destinations.filter((d) => d.id !== id);
          state.experiences = state.experiences.filter((e) => e.destination_id !== id);
          renderDashboard();
          showToast('Destino excluído');
        } catch (err) {
          showToast(err.message || 'Erro ao excluir destino');
        }
      });
    });

    document.getElementById('newExpBtn')?.addEventListener('click', () => {
      state.modal = { type: 'experience', item: null };
      renderDashboard();
    });

    root.querySelectorAll('[data-edit-exp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.experiences.find((e) => e.id === btn.dataset.editExp);
        state.modal = { type: 'experience', item };
        renderDashboard();
      });
    });

    root.querySelectorAll('[data-del-exp]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.delExp;
        if (!window.confirm('Tem certeza que deseja excluir esta experiência?')) return;
        try {
          await Admin.deleteExperience(id);
          state.experiences = state.experiences.filter((e) => e.id !== id);
          renderDashboard();
          showToast('Experiência excluída');
        } catch (err) {
          showToast(err.message || 'Erro ao excluir experiência');
        }
      });
    });

    document.getElementById('newPackageForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const btn = document.getElementById('createPkgBtn');
      const fd = new FormData(form);
      btn.disabled = true;
      btn.textContent = 'Salvando...';
      try {
        const created = await Admin.saveTravelPackage({
          title: fd.get('title'),
          subtitle: fd.get('subtitle'),
          country: fd.get('country'),
          region: fd.get('region'),
          description: fd.get('description'),
          status: 'published'
        });
        state.packages = [created, ...state.packages];
        renderDashboard();
        showToast('Pacote salvo! Os clientes serão notificados automaticamente.');
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Salvar pacote publicado';
        showToast(err.message || 'Erro ao salvar pacote');
      }
    });

    root.querySelectorAll('[data-publish-pkg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.publishPkg;
        btn.disabled = true;
        try {
          const updated = await Admin.publishTravelPackage(id);
          state.packages = state.packages.map((p) => (p.id === id ? updated : p));
          renderDashboard();
          showToast('Pacote publicado');
        } catch (err) {
          btn.disabled = false;
          showToast(err.message || 'Erro ao publicar pacote');
        }
      });
    });

    root.querySelectorAll('[data-edit-pkg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.packages.find((p) => p.id === btn.dataset.editPkg);
        if (!item) return;
        state.modal = { type: 'package', item };
        renderDashboard();
      });
    });

    root.querySelectorAll('[data-notify-pkg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.notifyPkg;
        if (!window.confirm('Enviar notificação deste pacote para todos os clientes?')) return;
        btn.disabled = true;
        btn.textContent = 'Enviando...';
        try {
          const res = await Admin.notifyNewPackage(id, 'all');
          const count = res && typeof res.created_notifications === 'number' ? res.created_notifications : 0;
          showToast(
            count > 0
              ? `Notificação enviada (${count} cliente(s) notificado(s)).`
              : 'Os clientes já foram notificados deste pacote.'
          );
        } catch (err) {
          showToast(err.message || 'Erro ao notificar clientes');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Notificar todos os clientes';
        }
      });
    });

    document.getElementById('pkgModalForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const existing = state.modal?.item || {};
      const btn = document.getElementById('saveModalBtn');
      btn.disabled = true;
      btn.textContent = 'Salvando...';

      try {
        const saved = await Admin.updateTravelPackage(existing.id, {
          title: fd.get('title'),
          subtitle: fd.get('subtitle'),
          country: fd.get('country'),
          region: fd.get('region'),
          description: fd.get('description')
        });
        state.packages = state.packages.map((p) => (p.id === saved.id ? saved : p));
        state.modal = null;
        renderDashboard();
        showToast(
          saved.status === 'published'
            ? 'Pacote atualizado! Os clientes serão notificados.'
            : 'Pacote atualizado.'
        );
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Salvar pacote';
        showToast(err.message || 'Erro ao atualizar pacote');
      }
    });

    document.getElementById('closeModalBtn')?.addEventListener('click', () => {
      state.modal = null;
      renderDashboard();
    });

    document.getElementById('modalBackdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'modalBackdrop') {
        state.modal = null;
        renderDashboard();
      }
    });

    document.getElementById('destModalForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const existing = state.modal?.item || {};
      const btn = document.getElementById('saveModalBtn');
      btn.disabled = true;
      btn.textContent = 'Salvando...';

      const payload = {
        ...existing,
        id: String(fd.get('id') || '').trim(),
        name: String(fd.get('name') || '').trim(),
        country: String(fd.get('country') || '').trim(),
        region: String(fd.get('region') || '').trim(),
        days: String(fd.get('days') || '').trim(),
        best_period: String(fd.get('best_period') || '').trim(),
        price_from: String(fd.get('price_from') || '').trim(),
        badge: String(fd.get('badge') || 'Viagem Autoral').trim(),
        hero_image: String(fd.get('hero_image') || '').trim(),
        styles: String(fd.get('styles') || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        short_desc: String(fd.get('short_desc') || '').trim(),
        experience_desc: String(fd.get('experience_desc') || '').trim(),
        active: fd.get('active') === 'on',
        featured: fd.get('featured') === 'on',
        authorial: fd.get('authorial') === 'on'
      };

      try {
        const saved = await Admin.upsertDestination(payload);
        const idx = state.destinations.findIndex((d) => d.id === saved.id);
        if (idx !== -1) state.destinations[idx] = saved;
        else state.destinations.push(saved);
        state.modal = null;
        renderDashboard();
        showToast('Destino salvo com sucesso');
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Salvar destino';
        showToast(err.message || 'Erro ao salvar destino');
      }
    });

    document.getElementById('expModalForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const existing = state.modal?.item || {};
      const btn = document.getElementById('saveModalBtn');
      btn.disabled = true;
      btn.textContent = 'Salvando...';

      const payload = {
        ...existing,
        id: String(fd.get('id') || '').trim(),
        destination_id: String(fd.get('destination_id') || '').trim(),
        kicker: String(fd.get('kicker') || '').trim(),
        title: String(fd.get('title') || '').trim(),
        sub: String(fd.get('sub') || '').trim(),
        image: String(fd.get('image') || '').trim(),
        active: fd.get('active') === 'on'
      };

      try {
        const saved = await Admin.upsertExperience(payload);
        const idx = state.experiences.findIndex((x) => x.id === saved.id);
        if (idx !== -1) state.experiences[idx] = saved;
        else state.experiences.push(saved);
        state.modal = null;
        renderDashboard();
        showToast('Experiência salva com sucesso');
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Salvar experiência';
        showToast(err.message || 'Erro ao salvar experiência');
      }
    });
  }

  function render() {
    if (state.loading) {
      root.innerHTML = `
        <div class="admin-gate">
          <div class="admin-gate-card" style="text-align: center;">
            <div class="brand-kicker">Kaya Mundi</div>
            <p class="gate-sub" style="margin-bottom: 0;">Carregando painel administrativo...</p>
          </div>
        </div>
      `;
      return;
    }

    if (!state.session) {
      renderLogin();
      return;
    }

    if (!state.profile || state.profile.role !== 'admin') {
      renderAccessDenied();
      return;
    }

    renderDashboard();
  }

  async function initAdmin() {
    render();
    try {
      const session = await Auth.getSession();
      state.session = session;
      if (session && session.user) {
        state.profile = await Auth.getProfile(session.user);
        if (state.profile && state.profile.role === 'admin') {
          await loadAdminData();
        }
      }
    } catch (err) {
      state.error = err.message || 'Erro ao inicializar painel.';
    } finally {
      state.loading = false;
      render();
    }

    Auth.onAuthStateChange((event, nextSession) => {
      state.session = nextSession || null;
      if (event === 'SIGNED_OUT') {
        state.profile = null;
        state.requests = [];
        state.destinations = [];
        state.experiences = [];
        render();
      } else if (nextSession && nextSession.user && event === 'SIGNED_IN') {
        setTimeout(async () => {
          try {
            state.profile = await Auth.getProfile(nextSession.user);
            if (state.profile && state.profile.role === 'admin') {
              await loadAdminData();
            }
            render();
          } catch (err) {
            state.error = err.message || 'Erro ao sincronizar sessão.';
            render();
          }
        }, 0);
      }
    });
  }

  initAdmin();
})();
