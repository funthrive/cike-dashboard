import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { Navigate, NavLink, Link, Route, Routes, useLocation } from 'react-router-dom';
import { api, TZ } from './api';
import Status from './pages/Status';
import { useStatusWeather } from './components/useStatusWeather';
import { sceneTone } from './components/sceneWeather';
import { Brand, Icon, type IconName } from './components/Icon';
import { Seascape } from './components/Seascape';

const History = lazy(() => import('./pages/History'));
const Settings = lazy(() => import('./pages/Settings'));
const AiPage = lazy(() => import('./pages/AiPage'));
const base = import.meta.env.BASE_URL;
type Identity = {
  user: { name: string; openId: string } | null;
  role?: 'admin' | 'member';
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
          页面暂时无法显示，可能已有新版本。
          <button className="btn" onClick={() => location.reload()}>
            重新加载
          </button>
        </div>
      );
    return this.props.children;
  }
}

function Profile({ me }: { me: Identity }) {
  const [open, setOpen] = useState(false);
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
  const name = me.user?.name || '我';
  return (
    <div ref={ref} className="account">
      <button className="profile" aria-label="账户与外观" aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>{Array.from(name)[0]}</b>
        <span>{name}</span>
        <Icon name="down" size={14} />
      </button>
      {open && (
        <div className="account-menu card">
          <strong>{name}</strong>
          <small>{me.previewMember ? '正在预览家人视角' : me.role === 'admin' ? '管理员' : '观察成员'}</small>
          <div className="switcher" aria-label="外观">
            {[
              ['system', '跟随系统'],
              ['light', '浅色'],
              ['dark', '深色'],
            ].map(([key, label]) => (
              <button
                key={key}
                aria-pressed={key === theme}
                onClick={() => {
                  setTheme(key);
                  document.documentElement.dataset.theme = key;
                  try {
                    localStorage.setItem('moment-theme', key);
                  } catch {
                    /* private browsing */
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {me.role === 'admin' && (
            <Link to="/settings?tab=people" onClick={(e) => {
              if (!window.dispatchEvent(new Event('before-navigate', { cancelable: true }))) e.preventDefault();
              else setOpen(false);
            }}>
              <Icon name="eye" />
              选择家人视角
            </Link>
          )}
          {me.previewMember && (
            <a href={base + 'auth/preview-member/exit'}>
              <Icon name="eye" />
              退出预览
            </a>
          )}
          <a href={base + 'auth/logout'}>
            <Icon name="logout" />
            退出登录
          </a>
        </div>
      )}
    </div>
  );
}

function Welcome({ failed, retry }: { failed: boolean; retry: () => void }) {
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
          <h1>{failed ? '暂时连不上此刻' : '欢迎回来'}</h1>
          <p>{failed ? '请检查网络连接后重试。' : '登录后查看设备状态、活动记录与每日轨迹。'}</p>
          {failed ? (
            <button className="btn primary" onClick={retry}>
              重新连接
              <Icon name="refresh" />
            </button>
          ) : (
            <a className="btn primary" href={base + 'auth/login'}>
              使用飞书登录
              <Icon name="arrow" />
            </a>
          )}
          <small>
            <Icon name="shield" size={15} />
            仅限本人和已授权的家人
          </small>
        </div>
      </section>
    </main>
  );
}

export default function App() {
  const [me, setMe] = useState<Identity | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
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
  }, [tone]);
  useEffect(() => {
    let active = true,
      ticket = 0;
    let refreshing = false;
    let first = true;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      const n = ++ticket;
      const early = first && attempt === 0 ? initialIdentity : undefined;
      first = false;
      try {
        const preloaded = await early;
        if (!active || n !== ticket) return;
        if (early) initialIdentity = undefined;
        const value = preloaded ?? await api<Identity>('/auth/me');
        if (active && n === ticket) {
          setMe(value);
          setFailed(false);
        }
      } catch {
        if (active && n === ticket) setFailed(true);
      } finally {
        refreshing = false;
      }
    };
    const visible = () => {
      if (!document.hidden) void refresh();
    };
    // Initial mount already checks identity. pageshow only needs to revalidate
    // a document restored from the back-forward cache.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) visible();
    };
    const end = () => {
      ++ticket;
      setMe({ user: null, canLive: false, canHistory: false });
      setFailed(false);
    };
    void refresh();
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('access-changed', refresh);
    window.addEventListener('session-ended', end);
    window.addEventListener('online', visible);
    window.addEventListener('pageshow', restored);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('access-changed', refresh);
      window.removeEventListener('session-ended', end);
      window.removeEventListener('online', visible);
      window.removeEventListener('pageshow', restored);
    };
  }, [attempt]);
  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = `${menu.find((m) => m[0] === path)?.[2] || '状态'} · 此刻`;
  }, [path]);
  const verifyMemberAccess = !!me?.previewMember || (path === '/ai' && me?.role === 'member' && me.canAiUsage === true);
  useEffect(() => {
    if (!verifyMemberAccess) return;
    const timer = setInterval(() => {
      if (!document.hidden) window.dispatchEvent(new Event('access-changed'));
    }, 15000);
    return () => clearInterval(timer);
  }, [verifyMemberAccess]);
  if (!me && !failed)
    return (
      <div className="welcome">
        <Brand />
      </div>
    );
  if (!me?.user)
    return (
      <Welcome
        failed={failed}
        retry={() => {
          setFailed(false);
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
      这一页暂未向你开放。
      <button className="btn" onClick={() => setAttempt((n) => n + 1)}>
        重新检查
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
            aria-label="主导航"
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
                end
                onClick={(e) => {
                  if (path !== url && !window.dispatchEvent(new Event('before-navigate', { cancelable: true })))
                    e.preventDefault();
                }}
              >
                <Icon name={icon} size={19} />
                {label}
              </NavLink>
            ))}
          </nav>}
          <Profile me={me} />
        </div>
      </header>
      {me.previewMember && (
        <div className="preview">
          {me.previewMemberName ? `正在预览「${me.previewMemberName}」的视角` : '家人视角预览中'} <a href={base + 'auth/preview-member/exit'}>退出预览</a>
        </div>
      )}
      <main className="wrap page" key={[me.user.openId, me.role, me.canLive, me.canHistory, canAiUsage].join('/')}>
        <PageBoundary key={path}>
          <Suspense fallback={<div className="card skeleton" aria-label="加载中" />}>
            <Routes>
              <Route path="/" element={me.canLive ? <Status historyAllowed={me.canHistory} weather={weather} reportStatusWeather={reportStatusWeather} /> : homePath !== '/' ? <Navigate to={homePath} replace /> : noAccess} />
              <Route path="/history" element={me.canHistory ? <History liveAllowed={me.canLive} /> : noAccess} />
              <Route path="/ai" element={canAiUsage ? <AiPage shared={!admin} /> : noAccess} />
              <Route path="/settings" element={admin ? <Settings /> : noAccess} />
            </Routes>
          </Suspense>
        </PageBoundary>
      </main>
    </div>
  );
}
