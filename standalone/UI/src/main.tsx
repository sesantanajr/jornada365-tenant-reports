import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiError, errorText, logout, readReport, readSession } from './api';
import { Brand, Icon } from './Icon';
import { areas, formatDate, normalize, type Area, type Info, type Report, type Session } from './model';
import { prepareEngine } from './engine';
import { Results } from './Results';
import './style.css';

const pageTitle = 'Relatórios do Microsoft 365 · Jornada365';
const themeKey = 'j365.color';
function currentTheme() {
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch { /* The browser may prohibit local storage. */ }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
document.documentElement.dataset.theme = currentTheme();

function Theme() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark');
  const title = dark ? 'Usar tema claro' : 'Usar tema escuro';
  return <button type="button" className="icon-button" aria-label={title} title={title} onClick={() => {
    const mode = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = mode;
    try { localStorage.setItem(themeKey, mode); } catch { /* Session-only preference. */ }
    setDark(!dark);
  }}><Icon name={dark ? 'sun' : 'moon'} /></button>;
}

function SignIn({ demo, expired }: { demo: boolean; expired: boolean }) {
  const failed = new URLSearchParams(location.search).get('login') === 'failed';
  return <div className="entry">
    <header className="entry-header"><Brand /><Theme /></header>
    <main className="entry-main">
      <div className="entry-inner">
        <div className="intro">
          <p className="eyebrow"><Icon name="chart" /> Relatórios e segurança</p>
          <h1>Seu Microsoft 365 <span>em detalhes.</span></h1>
          <p>Confira quem tem acesso, quais licenças estão em uso e o que os aplicativos de IA podem fazer na sua organização.</p>
        </div>
        <section className="access" aria-labelledby="access-heading">
          {demo && <span className="demo">Dados fictícios</span>}
          <h2 id="access-heading">{demo ? 'Conheça o portal' : 'Acessar o portal'}</h2>
          {expired || failed ? <p role="alert" className="error-message">
            {expired ? 'Sua sessão terminou. Entre novamente para continuar.' :
              'Não foi possível entrar. Confirme se sua conta corporativa tem acesso ao portal ou fale com a administração da organização.'}
          </p> : null}
          <p>{demo ? 'Navegue pelos relatórios de uma organização de exemplo. Experimente os filtros e a exportação de registros.' :
            'Use sua conta corporativa da Microsoft para consultar os relatórios da sua organização.'}</p>
          <a className="action primary signin" href="/auth/login">
            {demo ? <>Explorar demonstração<Icon name="arrow" /></> :
              <><span className="ms-mark" aria-hidden="true"><i /><i /><i /><i /></span>Continuar com a Microsoft</>}
          </a>
          <p className="trust"><Icon name="security" />{demo ? 'A demonstração funciona sem acesso ao seu Microsoft 365.' :
            'Você digita sua senha apenas na página de entrada da Microsoft.'}</p>
        </section>
      </div>
    </main>
    <footer className="entry-footer"><span>Jornada365</span><span>Portal de relatórios</span></footer>
  </div>;
}

function Failure({ message, retry }: { message: string; retry: () => void }) {
  return <div className="failure" role="alert">
    <Icon name="warning" size={24} />
    <div><strong>Não foi possível carregar os dados</strong><p>{message}</p></div>
    <button className="action" onClick={retry}><Icon name="refresh" />Tentar novamente</button>
  </div>;
}

function Loading({ label }: { label: string }) {
  return <div className="loading" role="status"><span aria-hidden="true" />{label}</div>;
}

function Query({ info, expire }: { info: Info; expire: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ data?: Report; error?: string }>({});
  const refresh = () => { setState({}); setAttempt(n => n + 1); };
  const busy = !state.data && !state.error;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    readReport(info.id, signal).then(data => {
      if (!signal.aborted) setState({ data });
    }).catch(err => {
      if (signal.aborted) return;
      if (err instanceof ApiError && err.status === 401) expire();
      else setState({ error: errorText(err) });
    });
    return () => controller.abort();
  }, [attempt, info.id, expire]);

  return <>
    <header className="report-intro">
      <div>
        <div className="eyebrow"><Icon name={info.area} />{areas[info.area] === info.title ? 'Microsoft 365' : areas[info.area]}</div>
        <h1>{info.title}</h1>
        <p>{info.description}</p>
      </div>
      <div className="report-actions">
        <button className="action primary" disabled={busy} onClick={refresh}>
          <Icon name="refresh" size={16} />Atualizar
        </button>
        {info.scopes.length > 0 && <details className="permissions">
          <summary className="action"><Icon name="security" size={16} />Permissões<Icon name="chevron" size={13} /></summary>
          <div>
            <strong>Permissões desta consulta</strong>
            <p>O Microsoft Graph exige os seguintes acessos para gerar o relatório.</p>
            <ul>{info.scopes.map(scope => <li key={scope}><code>{scope}</code></li>)}</ul>
          </div>
        </details>}
      </div>
      {state.data && <div className="timestamp"><Icon name="clock" size={14} />
        Atualizado em <time dateTime={state.data.generatedAt}>{formatDate(state.data.generatedAt)}</time>
      </div>}
    </header>
    {busy && <Loading label="Consultando o relatório…" />}
    {state.error && <Failure message={state.error} retry={refresh} />}
    {state.data && <Results id={info.id} data={state.data} />}
  </>;
}

type MenuProps = {
  reports: Info[]; active?: Info; close: () => void; mobile?: boolean;
};

function Menu({ reports, active, close, mobile }: MenuProps) {
  const [term, setTerm] = useState('');
  const filter = normalize(term);
  const list = reports.filter(r => !filter || normalize([r.title, r.description, areas[r.area]].join(' ')).includes(filter));
  return <>
    <div className="rail-head">
      <Brand />
      {mobile && <button aria-label="Fechar menu" className="icon-button" onClick={close}><Icon name="close" /></button>}
    </div>
    <label className="search">
      <Icon name="search" size={16} /><span className="sr">Buscar relatório</span>
      <input value={term} onChange={e => setTerm(e.target.value)} placeholder="Buscar relatório" type="search" autoComplete="off" />
    </label>
    <nav aria-label="Relatórios">
      {(Object.keys(areas) as Area[]).map(area => {
        const items = list.filter(item => item.area === area);
        if (!items.length) return null;
        return <section key={area}>
          <h2><Icon name={area} size={16} />{area === 'overview' ? 'Geral' : areas[area]}</h2>
          {items.map(info => <a key={info.id} href={'#/reports/' + info.id}
            aria-current={active?.id === info.id ? 'page' : undefined}
            onClick={close}>{info.title}<Icon name="next" size={14} /></a>)}
        </section>;
      })}
      {!list.length && <div className="no-results" role="status">
        <p>Nenhum relatório encontrado.</p>
        {term && <button className="text-button" onClick={() => setTerm('')}>Limpar busca</button>}
      </div>}
    </nav>
  </>;
}

function Drawer(props: MenuProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const media = matchMedia('(min-width: 981px)');
    const resize = () => { if (media.matches) dialog.close(); };
    media.addEventListener('change', resize);
    return () => { media.removeEventListener('change', resize); dialog.close(); };
  }, []);
  return <dialog aria-label="Menu de relatórios" ref={ref} onClose={props.close}
    onClick={e => { if (e.target === e.currentTarget) props.close(); }}>
    <div className="rail"><Menu {...props} mobile /></div>
  </dialog>;
}

function activeId() { return location.hash.replace(/^#(?:\/reports\/)?/, ''); }
function initials(value: string) {
  return value.split(/[\s.@-]+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toLocaleUpperCase('pt-BR');
}

function Workspace({ session, expire }: { session: Session; expire: () => void }) {
  const [drawer, setDrawer] = useState(false);
  const [route, setRoute] = useState(activeId);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const main = useRef<HTMLElement>(null);
  const active = session.reports.find(r => r.id === route) ?? session.reports[0];
  const close = () => setDrawer(false);
  const props = { active, reports: session.reports, close };
  useEffect(() => {
    void prepareEngine();
    const onHash = () => {
      setRoute(activeId());
      setDrawer(false);
      window.scrollTo(0, 0);
      main.current?.focus({ preventScroll: true });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => { document.title = active ? active.title + ' · Jornada365' : pageTitle; }, [active]);

  async function signOut() {
    setSigningOut(true);
    try {
      await logout();
      location.replace('/');
    } catch {
      setSigningOut(false);
      setLogoutError(true);
    }
  }

  return <div className="workspace">
    <a href="#content" className="skip" onClick={e => { e.preventDefault(); main.current?.focus(); }}>Pular para o relatório</a>
    <aside className="rail desktop"><Menu {...props} /></aside>
    {drawer && <Drawer {...props} />}
    <div className="stage">
      <header className="top">
        <button type="button" aria-label="Abrir menu" aria-expanded={drawer} onClick={() => setDrawer(true)}
          className="icon-button mobile-menu"><Icon name="menu" /></button>
        <div className="organization"><Icon name="building" size={19} />
          <strong title={session.organization}>{session.organization || 'Microsoft 365'}</strong>
        </div>
        {session.demo && <span className="demo">Demonstração</span>}
        <div className="account" title={session.user}>
          <span className="avatar" aria-hidden="true">{initials(session.user)}</span>
          <span>{session.user}</span>
        </div>
        <Theme />
        <button className="icon-button" aria-label="Sair do portal" title="Sair do portal" onClick={signOut}
          disabled={signingOut}><Icon name="exit" /></button>
      </header>
      <main id="content" ref={main} tabIndex={-1}>
        {logoutError && <p role="alert" className="error-message">Não foi possível encerrar a sessão. Tente sair novamente.</p>}
        {active ? <Query key={active.id} info={active} expire={expire} /> :
          <p role="status" className="notice">Não há relatórios disponíveis para esta conta. Consulte a administração da organização.</p>}
      </main>
    </div>
  </div>;
}

function App() {
  const [session, setSession] = useState<Session>();
  const [expired, setExpired] = useState(false);
  const [problem, setProblem] = useState('');
  const expire = useCallback(() => {
    setSession(undefined);
    setExpired(true);
    history.replaceState(null, '', '/');
    document.title = pageTitle;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    readSession(controller.signal).then(setSession).catch(err => {
      if (controller.signal.aborted) return;
      if (err instanceof ApiError && err.status === 401) expire();
      else setProblem(errorText(err));
    });
    return () => controller.abort();
  }, [expire]);

  if (problem) return <Failure message={problem} retry={() => location.reload()} />;
  if (expired || (session && !session.authenticated)) return <SignIn demo={!!session?.demo} expired={expired} />;
  if (!session) return <Loading label="Verificando sessão…" />;
  return <Workspace session={session} expire={expire} />;
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <Failure message="Não foi possível exibir o portal." retry={() => location.reload()} />
      : this.props.children;
  }
}

window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
createRoot(document.getElementById('root')!).render(<Boundary><App /></Boundary>);
