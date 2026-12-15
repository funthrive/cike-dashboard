import { copy } from './translations';
import { chooseLanguage, type LanguageChoice } from './locale';
import { useLanguageChoice, useUiLanguage } from './useUiLanguage';
import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { Navigate, NavLink, Link, Route, Routes, useLocation } from 'react-router-dom';
import { api, TZ } from './api';
import Status from './pages/Status';
import { useStatusWeather } from './components/useStatusWeather';
import { sceneTone } from './components/sceneWeather';
import { Brand, Icon, type IconName } from './components/Icon';
import { Seascape } from './components/Seascape';

const routes = {
  '/history': () => import('./pages/History'),
  '/settings': () => import('./pages/Settings'),
  '/ai': () => import('./pages/AiPage'),
};
const History = lazy(routes['/history']);
const Settings = lazy(routes['/settings']);
const AiPage = lazy(routes['/ai']);

// Only warm the public code of the selected, already-authorized tab. All
// private data remains fetched after navigation by its own guarded endpoint.
function warmRoute(path: string) {
  if (Object.hasOwn(routes, path))
    void routes[path as keyof typeof routes]().catch(() => {});
}
const base = import.meta.env.BASE_URL;
type Identity = {
  user: { name: string; openId: string } | null;
  role?: 'admin' | 'member';
  authDisabled?: boolean;
  previewMember?: boolean;
  previewMemberName?: string;
  canLive: boolean;
  canHistory: boolean;
  canAiUsage?: boolean;
};
const bootstrap = window as Window & { __momentIdentity?: Promise<Identity | null> };
let initialIdentity = bootstrap.__momentIdentity;
delete bootstrap.__momentIdentity;

const menu: [string, IconName, string][] = [
  ['/', 'status', '状态'],
  ['/history', 'history', '复盘'],
  ['/ai', 'ai', 'AI 用量'],
  ['/settings', 'settings', '设置'],
];

class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <div className="card center">
          {copy("页面暂时无法显示，可能已有新版本。")}
          <button className="btn" onClick={() => location.reload()}>
            {copy("重新加载")}
          </button>
        </div>
      );
    return this.props.children;
  }
}

function syncBrowserColor() {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(document.documentElement).backgroundColor;
}

function shieldIdentity() {
  const label = document.getElementById('start-label');
  if (label) label.textContent = copy("正在核对登录状态…");
  delete document.documentElement.dataset.guestEntry;
  document.documentElement.dataset.rechecking = '';
}

function Profile({ me }: { me: Identity }) {
  const [open, setOpen] = useState(false);
  const language = useLanguageChoice();
  const ref = useRef<HTMLDivElement>(null);
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'system');
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  const name = me.user?.name || copy("我");
  return (
    <div ref={ref} className="account">
      <button className="profile" aria-label={copy("账户与外观")} aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>{Array.from(name)[0]}</b>
        <span>{name}</span>
        <Icon name="down" size={14} />
      </button>
      {open && (
        <div className="account-menu card">
          <strong>{name}</strong>
          <small>{me.previewMember ? copy("正在预览家人视角") : me.role === 'admin' ? copy("管理员") : copy("观察成员")}</small>
          <div className="switcher" aria-label={copy("外观")}>
            {[
              ['system', copy("跟随系统")],
              ['light', copy("浅色")],
              ['dark', copy("深色")],
            ].map(([key, label]) => (
              <button
                key={key}
                aria-pressed={key === theme}
                onClick={() => {
                  setTheme(key);
                  document.documentElement.dataset.theme = key;
                  syncBrowserColor();
                  try {
                    localStorage.setItem('moment-theme', key);
                  } catch {
                    /* private browsing */
                  }
                }}
              >
                {copy(label)}
              </button>
            ))}
          </div>
          <label className="app-language">
            {copy("语言")}
            <select aria-label={copy("语言")} value={language}
              onChange={event => chooseLanguage(event.currentTarget.value as LanguageChoice)}>
              <option value="system">{copy("随系统")}</option>
              <option value="zh-CN">简体中文</option>
              <option value="en">English</option>
            </select>
          </label>
          {me.role === 'admin' && (
            <Link to="/settings?tab=people" onClick={(e) => {
              if (!window.dispatchEvent(new Event('before-navigate', { cancelable: true }))) e.preventDefault();
              else setOpen(false);
            }}>
              <Icon name="eye" />
              {copy("选择家人视角")}
            </Link>
          )}
          {me.previewMember && (
            <a href={base + 'auth/preview-member/exit'}>
              <Icon name="eye" />
              {copy("退出预览")}
            </a>
          )}
          <a href={base + 'auth/logout'}>
            <Icon name="logout" />
            {copy("退出登录")}
          </a>
        </div>
      )}
    </div>
  );
}

function Welcome({ failed, retry, retrying }: { failed: boolean; retry: () => void; retrying: boolean }) {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!leaving) return;
    // If the browser cancels navigation, the sign-in control must not
    // stay disabled. This only re-enables the link; it never retries OAuth.
    const returned = () => setLeaving(false);
    const timer = window.setTimeout(returned, 8000);
    window.addEventListener('pageshow', returned);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pageshow', returned);
    };
  }, [leaving]);
  const h = new Date(Date.now() + TZ).getUTCHours();
  const night = h >= 18 || h < 6;
  return (
    <main className="welcome">
      <section className="intro card">
        <div className={'cover' + (night ? ' night' : '')}>
          <Seascape night={night} />
          <Brand />
        </div>
        <div className="signin">
          <h1>{failed ? copy("暂时无法确认登录状态") : copy("欢迎回来")}</h1>
          <p>{failed ? copy("请检查网络连接后重试。") : copy("登录后查看设备状态、活动记录与每日轨迹。")}</p>
          {failed ? (
            <button className="btn primary" onClick={retry} disabled={retrying} aria-busy={retrying}>
              {retrying ? copy("正在核对登录状态…") : copy("重新连接")}
              <Icon name="refresh" />
            </button>
          ) : (
            <a className="btn primary" href={base + 'auth/login'} aria-busy={leaving}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                if (leaving) event.preventDefault();
                else setLeaving(true);
              }}>
              {leaving ? copy("正在打开飞书…") : copy("使用飞书登录")}
              <Icon name="arrow" />
            </a>
          )}
          <small>
            <Icon name="shield" size={15} />
            {copy("仅限本人和已授权的家人")}
          </small>
        </div>
      </section>
    </main>
  );
}

export default function App() {
  const locale = useUiLanguage();
  const [me, setMe] = useState<Identity | null>(null);
  // A second failed check after a bfcache restore must still commit a
  // fresh public error screen and lift the privacy shield.
  const [failures, setFailures] = useState(0);
  const failed = failures > 0;
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const path = useLocation().pathname;
  const onStatus = path === '/';
  const weatherScope = me?.canLive && me.user ? JSON.stringify([me.user.openId, me.role, !!me.previewMember]) : null;
  const [feed, setFeed] = useState<{ scope: string | null; state: 'safe' | 'blocked' } | null>(null);
  const reportStatusWeather = useCallback((state: 'safe' | 'blocked' | null) => {
    setFeed(current => state === null
      ? null
      : current?.scope === weatherScope && current.state === state ? current : { scope: weatherScope, state });
  }, [weatherScope]);
  // Reset the home's readiness after navigating away. Keep weather in the
  // app, not in the route, so a navigation never resets the paint to fallback.
  useLayoutEffect(() => {
    if (!onStatus) setFeed(null);
  }, [onStatus, weatherScope]);
  const statusFeed = feed && feed.scope === weatherScope ? feed.state : null;
  const readMode = !onStatus ? 'cached' : statusFeed === 'safe' ? 'visit' : statusFeed === 'blocked' ? 'blocked' : 'hold';
  const weather = useStatusWeather(weatherScope, readMode);
  const tone = weather.appearance.label ? sceneTone(weather.appearance) : 'neutral';
  useLayoutEffect(() => {
    document.documentElement.dataset.siteWeatherTone = tone;
    syncBrowserColor();
    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    dark.addEventListener('change', syncBrowserColor);
    return () => dark.removeEventListener('change', syncBrowserColor);
  }, [tone]);
  const guestEntry = !failed && me?.user === null && me.authDisabled === false
    && me.canLive === false && me.canHistory === false && me.canAiUsage !== true;
  useLayoutEffect(() => {
    if (!me && !failures) return;
    // Uncover a restored document only after the new identity is committed.
    delete document.documentElement.dataset.rechecking;
    if (guestEntry) document.documentElement.dataset.guestEntry = '';
    else delete document.documentElement.dataset.guestEntry;
  }, [me, failures, guestEntry]);
  useEffect(() => {
    let active = true,
      ticket = 0;
    let refreshing = false;
    let first = true;
    let request: AbortController | undefined;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      const n = ++ticket;
      const early = first && attempt === 0 ? initialIdentity : undefined;
      first = false;
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 10_000);
      try {
        const value = early ? await early : await api<Identity>('/auth/me', { signal: controller.signal });
        if (!active || n !== ticket) return;
        if (early) initialIdentity = undefined;
        if (!value || typeof value.canLive !== 'boolean' || typeof value.canHistory !== 'boolean')
          throw new Error('No verified identity');
        setMe(value);
        setFailures(0);
      } catch {
        if (active && n === ticket) {
          if (document.documentElement.hasAttribute('data-rechecking')) setMe(null);
          setFailures((n) => n + 1);
        }
      } finally {
        window.clearTimeout(timeout);
        if (active && n === ticket) {
          refreshing = false;
          setRetrying(false);
        }
      }
    };
    const visible = () => {
      if (!document.hidden) void refresh();
    };
    // Initial mount already checks identity. pageshow only needs to revalidate
    // a document restored from the back-forward cache.
    const suspend = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      shieldIdentity();
      ++ticket;
      request?.abort();
      refreshing = false;
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) visible();
    };
    const end = () => {
      ++ticket;
      request?.abort();
      refreshing = false;
      setMe({ user: null, authDisabled: false, canLive: false, canHistory: false });
      setFailures(0);
    };
    void refresh();
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('access-changed', refresh);
    window.addEventListener('session-ended', end);
    window.addEventListener('online', visible);
    window.addEventListener('pageshow', restored);
    window.addEventListener('pagehide', suspend);
    return () => {
      active = false;
      request?.abort();
      window.removeEventListener('pagehide', suspend);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('access-changed', refresh);
      window.removeEventListener('session-ended', end);
      window.removeEventListener('online', visible);
      window.removeEventListener('pageshow', restored);
    };
  }, [attempt]);
  useEffect(() => { window.scrollTo(0, 0); }, [path]);
  useEffect(() => {
    document.title = copy("{0} · 此刻", [copy(menu.find((m) => m[0] === path)?.[2] || '状态')]);
  }, [path, locale]);
  const verifyMemberAccess = !!me?.previewMember || (path === '/ai' && me?.role === 'member' && me.canAiUsage === true);
  useEffect(() => {
    if (!verifyMemberAccess) return;
    const timer = setInterval(() => {
      if (!document.hidden) window.dispatchEvent(new Event('access-changed'));
    }, 15000);
    return () => clearInterval(timer);
  }, [verifyMemberAccess]);
  // Leave the same public HTML shell in place while checking. It contains
  // neither previous snapshots nor any assumption about the viewer's role.
  if ((!me && !failed) || guestEntry) return null;
  if (!me?.user)
    return (
      <Welcome
        failed={failed}
        retrying={retrying}
        retry={() => {
          setRetrying(true);
          setAttempt((n) => n + 1);
        }}
      />
    );
  const admin = me.role === 'admin';
  const canAiUsage = admin || !!me.canAiUsage;
  const allowedPages = new Set([
    ...(me.canLive ? ['/'] : []),
    ...(me.canHistory ? ['/history'] : []),
    ...(canAiUsage ? ['/ai'] : []),
    ...(admin ? ['/settings'] : []),
  ]);
  const visibleMenu = menu.filter(([url]) => allowedPages.has(url));
  const homePath = visibleMenu[0]?.[0] ?? '/';
  const noAccess = (
    <div className="card center">
      <Icon name="shield" />
      {copy("这一页暂未向你开放。")}
      <button className="btn" onClick={() => setAttempt((n) => n + 1)}>
        {copy("重新检查")}
      </button>
    </div>
  );
  return (
    <div className="shell">
      <header className="topbar">
        <div className="wrap top-inner">
          <NavLink
            to={homePath}
            className="home-link"
            onClick={(e) => {
              if (path !== homePath && !window.dispatchEvent(new Event('before-navigate', { cancelable: true })))
                e.preventDefault();
            }}
          >
            <Brand />
          </NavLink>
          {visibleMenu.length > 0 && <nav
            aria-label={copy("主导航")}
            style={
              {
                '--tab-count': visibleMenu.length,
                '--tab-index': Math.max(
                  0,
                  visibleMenu.findIndex((x) => x[0] === path)
                ),
              } as CSSProperties
            }
          >
            <i className="nav-glider" aria-hidden="true" />
            {visibleMenu.map(([url, icon, label]) => (
              <NavLink
                to={url}
                key={url}
                onPointerDown={() => warmRoute(url)}
                onFocus={() => warmRoute(url)}
                end
                onClick={(e) => {
                  if (path !== url && !window.dispatchEvent(new Event('before-navigate', { cancelable: true })))
                    e.preventDefault();
                }}
              >
                <Icon name={icon} size={19} />
                {copy(label)}
              </NavLink>
            ))}
          </nav>}
          <Profile me={me} />
        </div>
      </header>
      {me.previewMember && (
        <div className="preview">
          {me.previewMemberName ? copy("正在预览「{0}」的视角", [me.previewMemberName]) : copy("家人视角预览中")} <a href={base + 'auth/preview-member/exit'}>{copy("退出预览")}</a>
        </div>
      )}
      <main className="wrap page" key={[me.user.openId, me.role, !!me.previewMember, me.canLive, me.canHistory, canAiUsage].join('/')}>
        <Suspense fallback={<div className="card center" role="status">{copy("正在打开…")}</div>}>
          <PageBoundary key={path}>
            <Routes>
              <Route path="/" element={me.canLive ? <Status historyAllowed={me.canHistory} weather={weather} reportStatusWeather={reportStatusWeather} /> : homePath !== '/' ? <Navigate to={homePath} replace /> : noAccess} />
              <Route path="/history" element={me.canHistory ? <History liveAllowed={me.canLive} /> : noAccess} />
              <Route path="/ai" element={canAiUsage ? <AiPage shared={!admin} /> : noAccess} />
              <Route path="/settings" element={admin ? <Settings /> : noAccess} />
            </Routes>
          </PageBoundary>
        </Suspense>
      </main>
    </div>
  );
}
