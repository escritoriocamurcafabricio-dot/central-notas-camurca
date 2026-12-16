import { useMemo, useState } from "react";
import {
  Activity, ArrowDownToLine, Bell, CalendarDays, Check, ChevronDown,
  CircleHelp, Clock3, Command, FileDown, FileText, Filter, LayoutDashboard,
  Menu, MoreHorizontal, Search, Settings2, ShieldCheck, Store, X
} from "lucide-react";
import { demoInvoices, stores } from "./data/demo.js";

const money = (value) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
const date = (value) => value
  ? new Intl.DateTimeFormat("pt-BR").format(new Date(`${value}T12:00:00`))
  : "—";

function App() {
  const [page, setPage] = useState("Visão geral");
  const [storeFilter, setStoreFilter] = useState("todas");
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState("30 dias");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [adminToken, setAdminToken] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  const filtered = useMemo(() => demoInvoices.filter((item) => {
    const matchesStore = storeFilter === "todas" || item.storeId === storeFilter;
    const term = search.trim().toLocaleLowerCase("pt-BR");
    const matchesSearch = !term || [item.issuer, item.number, item.key].some((v) => String(v).toLocaleLowerCase("pt-BR").includes(term));
    return matchesStore && matchesSearch;
  }), [storeFilter, search]);

  const total = filtered.reduce((sum, item) => sum + item.amount, 0);
  const upcoming = filtered.filter((item) => item.status === "Vencimento próximo").length;

  const navItems = [
    { label: "Visão geral", icon: LayoutDashboard },
    { label: "Notas fiscais", icon: FileText },
    { label: "Lojas", icon: Store }
  ];

  function navigate(label) {
    setPage(label);
    setMobileOpen(false);
  }

  async function login(event) {
    event.preventDefault();
    setAuthError("");
    if (adminToken.length < 32) {
      setAuthError("O token precisa ter pelo menos 32 caracteres.");
      return;
    }
    setAuthBusy(true);
    try {
      const response = await fetch("/api/auth/check", {
        method: "GET",
        headers: { "X-Admin-Token": adminToken },
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) throw new Error("Token não reconhecido. Confira se digitou exatamente o mesmo valor cadastrado no Cloudflare.");
      if (response.status === 503) throw new Error(data.erro || "O Worker está sem um ADMIN_TOKEN válido (mínimo de 32 caracteres).");
      if (!response.ok || data.autenticado !== true) throw new Error(data.erro || "Não foi possível validar o acesso.");
      setAuthenticated(true);
      setAuthError("");
    } catch (error) {
      setAuthError(error.message || "Falha de conexão com o Worker.");
    } finally {
      setAuthBusy(false);
    }
  }

  function logout() {
    setAuthenticated(false);
    setAdminToken("");
    setAuthError("");
    setUserMenuOpen(false);
  }

  if (!authenticated) {
    return (
      <main className="auth-screen">
        <form className="auth-card" onSubmit={login}>
          <div className="auth-brand-mark"><FileText size={24}/></div>
          <div className="auth-eyebrow">CENTRAL DE NOTAS CAMURÇA</div>
          <h1>Acesso administrativo</h1>
          <p>Informe seu token administrativo para validar a conexão segura com o Worker.</p>
          <label className="auth-label" htmlFor="admin-token">Token administrativo</label>
          <input id="admin-token" className="auth-input" type="password" autoComplete="current-password"
            value={adminToken} onChange={(event) => { setAdminToken(event.target.value); setAuthError(""); }}
            placeholder="Cole seu token do Cloudflare" spellCheck="false" />
          <div className="auth-counter"><span>{adminToken.length} caracteres digitados</span><strong>Mínimo: 32</strong></div>
          {authError && <div className="auth-error" role="alert">{authError}</div>}
          <button className="auth-submit" type="submit" disabled={authBusy || adminToken.length < 32}>
            {authBusy ? "Validando..." : "Entrar com segurança"}
          </button>
          <div className="auth-footnote"><ShieldCheck size={15}/> O token fica somente na memória desta página e não é salvo no navegador.</div>
        </form>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><FileText size={21} strokeWidth={2.2} /></div>
          <div><strong>CAMURÇA</strong><span>Central de Notas</span></div>
          <button className="icon-button mobile-close" onClick={() => setMobileOpen(false)} aria-label="Fechar menu"><X size={18}/></button>
        </div>

        <div className="workspace-label">ESCRITÓRIO</div>
        <div className="workspace-card">
          <div className="workspace-avatar">C</div>
          <div><strong>Camurça</strong><span>Área de trabalho</span></div>
          <ChevronDown size={15} className="muted-icon"/>
        </div>

        <div className="nav-label">MENU PRINCIPAL</div>
        <nav className="main-nav">
          {navItems.map(({ label, icon: Icon }) => (
            <button key={label} className={`nav-item ${page === label ? "active" : ""}`} onClick={() => navigate(label)}>
              <Icon size={18}/><span>{label}</span>{label === "Notas fiscais" && <span className="nav-count">{demoInvoices.length}</span>}
            </button>
          ))}
        </nav>

        <div className="nav-label stores-label">SUAS LOJAS <span>5</span></div>
        <div className="store-nav">
          {stores.map((store, i) => (
            <button key={store.id} className={`store-item ${storeFilter === store.id ? "selected" : ""}`} onClick={() => { setStoreFilter(store.id); setPage("Notas fiscais"); }}>
              <span className={`store-dot dot-${i+1}`}></span><span>{store.name}</span>
              {i === 0 && <span className="connected-dot" title="Loja configurada no momento"/>}
            </button>
          ))}
        </div>

        <div className="sidebar-bottom">
          <div className="secure-card"><ShieldCheck size={17}/><div><strong>Ambiente protegido</strong><span>Conexão segura</span></div></div>
          <button className="nav-item" onClick={() => navigate("Configurações")}><Settings2 size={18}/><span>Configurações</span></button>
          <div className="profile"><div className="profile-avatar">A</div><div><strong>Administrador</strong><span>Acesso pessoal</span></div><MoreHorizontal size={18}/></div>
        </div>
      </aside>

      {mobileOpen && <button className="mobile-scrim" onClick={() => setMobileOpen(false)} aria-label="Fechar menu"/>}

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Abrir menu"><Menu size={20}/></button>
            <div className="breadcrumb">Central de Notas <span>/</span> <strong>{page}</strong></div>
          </div>
          <div className="topbar-actions">
            <div className="demo-indicator"><span/> AMBIENTE DE DEMONSTRAÇÃO</div>
            <div className="topbar-menu-wrap notification-wrap">
              <button
                className="icon-button notification-button"
                type="button"
                aria-label="Notificações"
                aria-expanded={notificationsOpen}
                aria-controls="notifications-menu"
                onClick={() => { setNotificationsOpen((open) => !open); setUserMenuOpen(false); }}
              >
                <Bell size={19}/><i/>
              </button>
              {notificationsOpen && (
                <div className="topbar-popover notifications-popover" id="notifications-menu" role="dialog" aria-label="Notificações">
                  <div className="popover-heading">
                    <div><strong>Notificações</strong><span>Central de avisos</span></div>
                    <button className="popover-close" type="button" onClick={() => setNotificationsOpen(false)} aria-label="Fechar notificações"><X size={16}/></button>
                  </div>
                  <div className="notification-empty">
                    <span className="notification-empty-icon"><Bell size={19}/></span>
                    <strong>Nenhuma notificação nova</strong>
                    <p>Os avisos de novas notas e vencimentos aparecerão aqui quando a integração estiver ativa.</p>
                    <small>Prévia visual · notificações reais ainda não conectadas</small>
                  </div>
                  <button className="popover-action" type="button" onClick={() => setNotificationsOpen(false)}>Entendi</button>
                </div>
              )}
            </div>
            <div className="topbar-divider"/>
            <div className="topbar-menu-wrap user-menu-wrap">
              <button
                className="top-user top-user-button"
                type="button"
                aria-label="Abrir menu do administrador"
                aria-expanded={userMenuOpen}
                aria-controls="user-menu"
                onClick={() => { setUserMenuOpen((open) => !open); setNotificationsOpen(false); }}
              >
                <span className="profile-avatar small">A</span><ChevronDown size={15}/>
              </button>
              {userMenuOpen && (
                <div className="topbar-popover user-popover" id="user-menu" role="menu" aria-label="Menu do administrador">
                  <div className="user-popover-heading"><span className="profile-avatar small">A</span><div><strong>Administrador</strong><small>Acesso pessoal</small></div></div>
                  <button type="button" role="menuitem" onClick={() => { navigate("Configurações"); setUserMenuOpen(false); }}><Settings2 size={16}/> Configurações</button>
                  <button type="button" role="menuitem" onClick={logout}><X size={16}/> Sair com segurança</button>
                  <p>Acesso validado pelo Worker · dados do painel ainda demonstrativos</p>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="content">
          {page === "Configurações" ? (
            <section className="page-placeholder">
              <div className="eyebrow">PREFERÊNCIAS</div><h1>Configurações</h1>
              <p>Esta área será implementada nas próximas etapas, depois da conexão segura com o Worker.</p>
              <div className="notice"><ShieldCheck size={19}/> As credenciais NFEmail e o token administrativo ficarão somente no Cloudflare Worker. Nunca no navegador.</div>
            </section>
          ) : page === "Lojas" ? (
            <StoresPage onSelect={(id) => { setStoreFilter(id); setPage("Notas fiscais"); }} />
          ) : (
            <>
              <div className="page-heading">
                <div><div className="eyebrow">PAINEL DE CONTROLE</div><h1>{page}</h1><p>Acompanhe as notas fiscais recebidas e os documentos das suas lojas.</p></div>
                <div className="heading-actions">
                  <button className="secondary-button" onClick={() => { setSearch(""); setStoreFilter("todas"); }}><Activity size={16}/> Limpar filtros</button>
                  <button className="primary-button" onClick={() => setPage("Notas fiscais")}><FileText size={16}/> Ver notas fiscais</button>
                </div>
              </div>

              <div className="demo-banner"><div className="demo-icon"><CircleHelp size={18}/></div><div><strong>Prévia visual — dados fictícios</strong><span>O site está em construção. Nenhuma consulta à NFEmail ou gravação no banco é feita nesta versão.</span></div><span className="banner-tag">SEM INTEGRAÇÃO</span></div>

              <div className="filter-row">
                <label className="search-box"><Search size={17}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar fornecedor, número ou chave..." /><kbd>⌘ K</kbd></label>
                <label className="select-wrap"><Store size={16}/><select value={storeFilter} onChange={(e) => setStoreFilter(e.target.value)}><option value="todas">Todas as lojas</option>{stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select><ChevronDown size={15}/></label>
                <label className="select-wrap"><CalendarDays size={16}/><select value={period} onChange={(e) => setPeriod(e.target.value)}><option>30 dias</option><option>7 dias</option><option>Este mês</option><option>Este ano</option></select><ChevronDown size={15}/></label>
                <button className="filter-button" title="Filtros"><Filter size={17}/></button>
              </div>

              <div className="stats-grid">
                <StatCard title="Notas no painel" value={String(filtered.length).padStart(2, "0")} note="Registros de demonstração" icon={FileText} tone="blue"/>
                <StatCard title="Valor total listado" value={money(total)} note="Soma dos registros exibidos" icon={ArrowDownToLine} tone="green"/>
                <StatCard title="Vencimentos próximos" value={String(upcoming).padStart(2, "0")} note="Acompanhar datas de pagamento" icon={Clock3} tone="amber"/>
                <StatCard title="Lojas no projeto" value="05" note="Estrutura preparada para cinco lojas" icon={Store} tone="purple"/>
              </div>

              <section className="panel invoice-panel">
                <div className="panel-heading">
                  <div><h2>{page === "Visão geral" ? "Notas recentes" : "Todas as notas"}</h2><p>Visualização demonstrativa dos registros</p></div>
                  <button className="text-button" onClick={() => setPage("Notas fiscais")}>Ver todas <span>→</span></button>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead><tr><th>FORNECEDOR</th><th>LOJA</th><th>Nº DA NOTA</th><th>EMISSÃO</th><th>VENCIMENTO</th><th>VALOR</th><th>STATUS</th><th></th></tr></thead>
                    <tbody>
                      {filtered.map((item) => {
                        const store = stores.find(s => s.id === item.storeId);
                        return <tr key={item.id}>
                          <td><div className="supplier-cell"><div className="supplier-icon"><FileText size={16}/></div><div><strong>{item.issuer}</strong><span>NF-e · {item.key.slice(0, 12)}...</span></div></div></td>
                          <td><span className="store-pill">{store?.name}</span></td>
                          <td className="mono">{item.number}</td><td>{date(item.date)}</td><td>{item.due ? date(item.due) : <span className="status status-warn"><i/>Pendente de conferência</span>}</td><td className="amount">{money(item.amount)}</td>
                          <td><span className={`status ${item.status === "Recebida" ? "status-ok" : "status-warn"}`}><i/>{item.status}</span></td>
                          <td><button className="row-more" aria-label="Mais opções"><MoreHorizontal size={18}/></button></td>
                        </tr>;
                      })}
                      {filtered.length === 0 && <tr><td colSpan="8" className="empty-state">Nenhuma nota encontrada com esses filtros.</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div className="table-footer"><span>Exibindo <strong>{filtered.length}</strong> registros fictícios</span><span>Dados de exemplo <Check size={14}/></span></div>
              </section>

              <div className="bottom-grid">
                <section className="panel integration-panel">
                  <div className="panel-heading"><div><h2>Integrações</h2><p>Conexões previstas para o sistema</p></div><span className="soft-tag">EM PREPARAÇÃO</span></div>
                  <div className="integration-row"><div className="integration-logo cloud">☁</div><div className="integration-copy"><strong>Cloudflare Worker</strong><span>API segura da aplicação</span></div><span className="connection-status"><i/> Estrutura existente</span></div>
                  <div className="integration-row"><div className="integration-logo nf">N</div><div className="integration-copy"><strong>NFEmail</strong><span>Recebimento de notas fiscais</span></div><span className="pending-status">A integrar</span></div>
                  <div className="integration-row"><div className="integration-logo db">▦</div><div className="integration-copy"><strong>D1 + R2</strong><span>Dados e arquivos dos documentos</span></div><span className="pending-status">Conexão em etapas</span></div>
                </section>
                <section className="panel next-panel">
                  <div className="panel-heading"><div><h2>Próximas etapas</h2><p>Construção do sistema</p></div></div>
                  <div className="step-list">
                    <div className="step done"><span><Check size={13}/></span><div><strong>Validar armazenamento R2</strong><small>Teste de gravar, ler e excluir concluído</small></div><em>Concluído</em></div>
                    <div className="step current"><span>2</span><div><strong>Construir a interface</strong><small>Estrutura visual e navegação</small></div><em>Agora</em></div>
                    <div className="step"><span>3</span><div><strong>Conectar as cinco lojas</strong><small>Separação de dados e credenciais</small></div></div>
                    <div className="step"><span>4</span><div><strong>Conectar notas e documentos</strong><small>API, D1 e arquivos PDF/XML</small></div></div>
                  </div>
                </section>
              </div>
              <footer className="footer"><span>© 2026 Central de Notas Camurça</span><span><ShieldCheck size={14}/> Acesso pessoal · Dados protegidos</span></footer>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function StatCard({ title, value, note, icon: Icon, tone }) {
  return <section className="stat-card"><div className="stat-top"><span>{title}</span><div className={`stat-icon ${tone}`}><Icon size={18}/></div></div><strong className="stat-value">{value}</strong><span className="stat-note">{note}</span></section>;
}

function StoresPage({ onSelect }) {
  return <section className="stores-page"><div className="eyebrow">ORGANIZAÇÃO</div><h1>Suas lojas</h1><p>O sistema será preparado para manter os dados de cada loja separados.</p><div className="stores-grid">{stores.map((s, i) => <button className="store-card" key={s.id} onClick={() => onSelect(s.id)}><div className={`store-card-icon dot-${i+1}`}><Store size={20}/></div><strong>{s.name}</strong><span>{i === 0 ? "Integração NFEmail configurada no Worker atual" : "Cadastro e credenciais pendentes"}</span><small>{i === 0 ? "Ver notas de demonstração →" : "Preparada para configuração →"}</small></button>)}</div><div className="notice"><ShieldCheck size={19}/> Cada loja terá identificação própria. As credenciais serão mantidas no servidor, nunca no código do site.</div></section>;
}

export default App;
