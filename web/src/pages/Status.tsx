import { copy } from './../translations';
import { Nearby } from '../components/Nearby';
import { AppIcon } from '../components/AppIcon';
import { lazy, startTransition, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ago, api, ApiError, errorText, fmtClock, fmtDay, fmtDur, midnight, todayStr } from '../api';
import { Icon } from '../components/Icon';
import { Seascape } from '../components/Seascape';
import { daylightWindowAt, sceneAt, type SolarInstants } from '../components/sceneTime';
import type { SceneWeather } from '../components/sceneWeather';
import { NO_WEATHER, type StatusWeather } from '../components/useStatusWeather';
import { sceneTone } from '../components/sceneWeather';
import { WeatherAttribution } from '../components/WeatherAttribution';
import type { LocInfo } from '../components/LocCard';
import { Overview, Ranking, type Summary } from '../components/Activity';

const LocCard = lazy(() => import('../components/LocCard'));

type Device = {
  id: string;
  name: string;
  type: string;
  state: string;
  app: string | null;
  appLabel?: string | null;
  icon?: string | null;
  title: string;
  since: number | null;
  activitySince?: number | null;
  inputAge: number | null;
  hbAge: number | null;
  notify?: { app: string; ts: number } | null;
  comms?: string[] | null;
  stepsToday?: number | null;
};
import { HeroDailyShare, DailyWordCard, type DailyCardData, type DailyWordData } from '../components/DailyShare';
type Current = {
  dailyShare?: DailyCardData | null;
  dailyWord?: DailyWordData | null;
  status: string;
  primary: Device | null;
  secondary: Device[];
  devices: Device[];
  loc?: LocInfo | null;
  ai?: { status: string } | null;
  stealth: boolean;
};
const labels: Record<string, string> = {
  active: '使用中',
  idle: '空闲',
  away: '离开',
  'screen-off': '已锁屏',
  offline: '离线',
};
const deviceIcon = (d: Device) => (d.type === 'pc' ? 'pc' : /平板|pad|tablet/i.test(d.name) ? 'tablet' : 'mobile');

function Devices({ cur }: { cur: Current }) {
  const online = cur.devices.filter((d) => d.state !== 'offline').length;
  return (
    <section className="card devices">
      <div className="section-head">
        <h2>{copy("我的设备")}</h2>
        <span className="muted">
          {online} / {cur.devices.length} {copy("在线")}
        </span>
      </div>
      {!cur.devices.length && <p className="empty-line muted">{copy("还没有设备上报")}</p>}
      {cur.devices
        .slice()
        .sort(
          (a, b) =>
            Number(b.id === cur.primary?.id) - Number(a.id === cur.primary?.id) ||
            Number(a.state === 'offline') - Number(b.state === 'offline')
        )
        .map((d) => (
          <div className={'device-row ' + d.state} key={d.id}>
            <div className="device-main">
              <div className="device-icon">
                <Icon name={deviceIcon(d)} size={21} />
              </div>
              <div className="device-info">
                <b>{d.name}</b>
                <span className="device-now">
                  {d.appLabel && !cur.stealth && (d.state === 'active' || d.state === 'idle') && (
                    <AppIcon hash={d.icon} label={d.appLabel} size={17} />
                  )}
                  {d.state === 'offline'
                    ? d.hbAge != null
                      ? (copy("上次联络 ·") + " ") + ago(d.hbAge)
                      : copy("暂无心跳")
                    : d.state === 'screen-off'
                      ? copy("屏幕已关闭")
                      : cur.stealth
                        ? copy("隐身中")
                        : d.appLabel || copy("暂无前台信息")}
                </span>
              </div>
              <span className="device-state">
                <i />
                {copy(labels[d.state] || "未知")}
              </span>
            </div>
            {d.id !== cur.primary?.id && d.title && d.state === 'active' && (
              <div className="extra title-line">{d.title}</div>
            )}
            {!!d.comms?.length && <div className="extra">{copy("运行中 ·")} {d.comms.join('、')}</div>}
            {d.notify && (
              <div className="extra">
                <Icon name="bell" size={13} />
                {d.notify.app} · {fmtClock(d.notify.ts)}
              </div>
            )}
            {d.stepsToday != null && (
              <div className="extra">
                <Icon name="steps" size={14} />
                {copy("今天")} {d.stepsToday.toLocaleString('zh-CN')} {copy("步")}
              </div>
            )}
          </div>
        ))}
    </section>
  );
}

function Hero({
  cur, now, stale, weather, previousWeather, weatherChange, solar, share,
}: {
  cur: Current; now: number; stale: boolean; weather: SceneWeather; share?: DailyCardData | null;
  previousWeather: SceneWeather | null; weatherChange: number; solar: SolarInstants | null;
}) {
  const p = cur.primary;
  const heading = useRef<HTMLHeadingElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const supporting = useRef<HTMLDivElement>(null);
  const previousMotion = useRef<{ app: string | null; signal: string | null } | null>(null);
  const live = !cur.stealth && !stale && cur.status !== 'away';
  const liveApp = live && p?.app ? p.id + '/' + p.app : null;
  const signal = live && p ? p.id + '/' + p.state : null;
  const pillTone = stale ? 'stale' : cur.stealth ? 'hidden' : p?.state;
  useLayoutEffect(() => {
    const previous = previousMotion.current;
    previousMotion.current = { app: liveApp, signal };
    // No entrance, resync, or concealment animation. Animate the changed
    // element only, without retaining any previous private caption.
    if (!previous?.signal || !signal) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (preference.matches) return;
    const frames = [{ opacity: .78, transform: 'translateY(2px)' }, { opacity: 1, transform: 'translateY(0)' }];
    const timing = { duration: 165, easing: 'cubic-bezier(.2,.7,.24,1)' };
    const animations: (Animation | undefined)[] = [];
    if (previous.app && liveApp && liveApp !== previous.app) {
      animations.push(heading.current?.animate?.(frames, timing));
    } else if (previous.signal !== signal) {
      animations.push(pill.current?.animate?.(frames, timing));
      animations.push(supporting.current?.animate?.([{ opacity: .76 }, { opacity: 1 }], timing));
    }
    if (!animations.some(Boolean)) return;
    const stop = () => animations.forEach(animation => animation?.cancel());
    preference.addEventListener?.('change', stop);
    return () => {
      stop();
      preference.removeEventListener?.('change', stop);
    };
  }, [liveApp, signal]);
  const labelChanged = !!previousWeather && (previousWeather.label !== weather.label || previousWeather.city !== weather.city);
  const solarTime = Math.floor(now / 15000) * 15000;
  const daylightWindow = useMemo(() => daylightWindowAt(solarTime, solar), [solarTime, solar]);
  const scene = useMemo(() => sceneAt(solarTime, daylightWindow, sceneTone(weather)), [solarTime, daylightWindow, weather]);
  const night = scene.night >= .58;
  const away = cur.status === 'away';
  const online = cur.devices.some((d) => d.state !== 'offline');
  const unreported = cur.devices.length === 0;
  const waitingForApp = online && !away && !p?.appLabel;
  let title: string;
  let subtitle = '';
  if (cur.stealth) {
    title = copy("隐身中");
    subtitle = copy("仅显示设备状态");
  } else if (unreported) {
    title = copy("等待设备上报");
    subtitle = copy("还没有设备上报");
  } else if (!online) {
    title = copy("设备离线");
    subtitle = copy("等待设备重新连接");
  } else if (away) {
    title = copy("已离开");
    subtitle = copy("近期没有检测到操作");
  } else if (waitingForApp) {
    title = copy("设备已连接");
    subtitle = copy("等待应用上报");
  } else {
    title = p?.appLabel || (p?.state === 'idle' ? copy("暂时空闲") : copy("使用中"));
    if (p?.title && p.title.toLowerCase() !== title.toLowerCase()) subtitle = p.title;
  }
  return (
    <article className={'hero cover'+(share?' hero-has-share':'')} style={{ '--cape': scene.palette.cape } as CSSProperties}>
      <Seascape
        now={solarTime} weather={weather} previousWeather={previousWeather}
        weatherChange={weatherChange} daylightWindow={daylightWindow}
      />
      <div className="hero-copy">
        <div className="hero-source">
          <Icon name={p ? deviceIcon(p) : cur.stealth ? 'hide' : night ? 'moon' : 'sun'} />
          <span className="hero-source-name" title={p?.name}>{p?.name || copy("当前状态")}</span>
          {p && <span ref={pill} className="hero-pill" data-tone={pillTone}><i aria-hidden="true" />{stale ? copy("上次同步") : copy(labels[p.state] ?? "未知")}</span>}
        </div>
        <h2 ref={heading} title={title}>
          {p?.appLabel && !cur.stealth && online && !away && <AppIcon hash={p.icon} label={p.appLabel} size={36} />}
          <span>{title}</span>
        </h2>
        <div ref={supporting} className="hero-title" title={subtitle || undefined}>{subtitle}</div>
        <div className="hero-meta">
        <div className="hero-foot">
          {stale ? (
            copy("连接已中断，显示上次记录")
          ) : cur.stealth ? (
            copy("应用与位置已隐藏")
          ) : waitingForApp ? null : p?.state === 'idle' ? (
            p.inputAge == null ? (
              copy("未收到交互信号")
            ) : (
              copy("{0}有操作", [ago(p.inputAge)])
            )
          ) : p?.activitySince ? (
            <>
              <Icon name="clock" size={15} />
              {now - p.activitySince < 1000 ? copy("刚刚打开") : copy("前台已持续 {0}", [fmtDur(now - p.activitySince)])}
            </>
          ) : p ? (
            copy("等待应用上报")
          ) : online ? (
            copy("设备仍有连接")
          ) : (
            copy("暂无实时数据")
          )}
        </div>
        <div className="hero-weather-slot" aria-hidden={weather.label ? undefined : true}>
          {labelChanged && previousWeather?.label && (
            <div className="hero-weather-reading weather-fade-out" aria-hidden="true" key={JSON.stringify([previousWeather.city, previousWeather.label])}>
              {previousWeather.city ? previousWeather.city + ' · ' : ''}{copy(previousWeather.label)}
            </div>
          )}
          {weather.label && (
            <div
              className={'hero-weather-reading' + (labelChanged ? ' weather-fade-in' : '')}
              key={JSON.stringify([weather.city, weather.label])}
              title={[weather.city, copy(weather.label)].filter(Boolean).join(' · ')}
            >
              {weather.city ? weather.city + ' · ' : ''}{copy(weather.label)}
            </div>
          )}
        </div>
      </div>
      </div>
      {share && <HeroDailyShare card={share}/>}
    </article>
  );
}

export default function Status({ historyAllowed, weather: sharedWeather, reportStatusWeather }: {
  historyAllowed: boolean;
  weather: StatusWeather;
  reportStatusWeather: (state: 'safe' | 'blocked' | null) => void;
}) {
  const [cur, setCur] = useState<Current | null>(null);
  const [sum, setSum] = useState<Summary | null>(null);
  const [offline, setOffline] = useState(false);
  const [denied, setDenied] = useState(false);
  const [last, setLast] = useState(0);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [epoch, setEpoch] = useState(0);
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    let active = true,
      es: EventSource | undefined,
      seen = 0,
      revision = 0,
      firstDataTimer: number | undefined,
      fallbackRequest: AbortController | undefined,
      deniedAccess = false,
      lastSummary = 0,
      busy = false;
    const summary = async () => {
      if (!historyAllowed || busy || document.hidden) return;
      const from = midnight(todayStr()),
        to = Math.max(from + 1, Date.now());
      busy = true;
      lastSummary = Date.now();
      try {
        const r = await api<Summary>(`/api/summary?from=${from}&to=${to}`);
        if (active && !deniedAccess) {
          startTransition(() => {
            setSum(r);
            setErr('');
          });
        }
      } catch (e) {
        if (active) {
          setSum(null);
          setErr(errorText(e));
        }
      } finally {
        busy = false;
      }
    };
    const accept = (value: Current) => {
      if (!active) return;
      seen = Date.now();
      revision++;
      setCur(value);
      setLast(seen);
      setClock(seen);
      setOffline(false);
      setDenied(false);
      setLoading(false);
      if (!lastSummary) void summary();
    };
    const blocked = (fromStream = false) => {
      if (!active) return;
      deniedAccess = true;
      es?.close();
      window.clearTimeout(firstDataTimer);
      fallbackRequest?.abort();
      setCur(null);
      setSum(null);
      setDenied(true);
      setLoading(false);
      // HTTP 401/403 is handled in api(); only SSE needs a separate identity refresh.
      if (fromStream) window.dispatchEvent(new Event('access-changed'));
    };
    const fallback = async () => {
      if (!active || fallbackRequest || deniedAccess || document.hidden) return;
      const request = new AbortController();
      fallbackRequest = request;
      const at = revision;
      const deadline = window.setTimeout(() => request.abort('timeout'), 12_000);
      try {
        const value = await api<Current>('/api/current', { signal: request.signal });
        if (!request.signal.aborted && !deniedAccess && revision === at) accept(value);
      } catch (e) {
        if (!active || revision !== at || (request.signal.aborted && request.signal.reason !== 'timeout')) return;
        if (e instanceof ApiError && [401, 403].includes(e.status)) blocked();
        else {
          setOffline(true);
          setLoading(false);
        }
      } finally {
        window.clearTimeout(deadline);
        if (fallbackRequest === request) fallbackRequest = undefined;
      }
    };
    const connect = () => {
      es?.close();
      window.clearTimeout(firstDataTimer);
      if (document.hidden || deniedAccess) return;
      if (!window.EventSource) {
        void fallback();
        return;
      }
      const stream = new EventSource(import.meta.env.BASE_URL + 'api/stream');
      es = stream;
      // On a healthy stream the first event wins, so no duplicate GET.
      // A buffering proxy or a stalled stream must not leave a blank card.
      firstDataTimer = window.setTimeout(() => {
        if (es === stream) void fallback();
      }, 800);
      stream.onmessage = (e) => {
        if (es !== stream) return;
        try {
          const value = JSON.parse(e.data) as Current;
          window.clearTimeout(firstDataTimer);
          fallbackRequest?.abort();
          accept(value);
        } catch {
          void fallback();
        }
      };
      stream.addEventListener('ping', () => {
        if (active && es === stream) {
          seen = Date.now();
          setLast(seen);
          setOffline(false);
        }
      });
      stream.addEventListener('access-changed', () => {
        if (active && es === stream) {
          setSum(null);
          window.dispatchEvent(new Event('access-changed'));
        }
      });
      stream.addEventListener('access-denied', () => {
        if (es === stream) blocked(true);
      });
      stream.onerror = () => {
        if (active && es === stream) void fallback();
      };
    };
    const visible = () => {
      if (document.hidden) {
        es?.close();
        es = undefined;
        window.clearTimeout(firstDataTimer);
        fallbackRequest?.abort();
        fallbackRequest = undefined;
      } else {
        setClock(Date.now());
        lastSummary = 0;
        connect();
      }
    };
    setLoading(true);
    connect();
    const timer = setInterval(() => {
      if (document.hidden || deniedAccess) return;
      const now = Date.now();
      setClock(now);
      if (seen && (now - lastSummary >= 60000 || lastSummary < midnight(todayStr()))) void summary();
      if (!es || es.readyState === EventSource.CLOSED || !seen || now - seen > 35000) {
        if (!es || es.readyState === EventSource.CLOSED) connect();
        else {
          setOffline(true);
          connect();
          void fallback();
        }
      }
    }, 10000);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', visible);
    return () => {
      active = false;
      es?.close();
      clearInterval(timer);
      window.clearTimeout(firstDataTimer);
      fallbackRequest?.abort();
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', visible);
    };
  }, [historyAllowed, epoch]);
  const statusWeatherSafe = !!cur && !cur.stealth && !denied;
  const statusWeatherBlocked = denied || !!cur?.stealth;
  const weather = statusWeatherSafe ? sharedWeather : NO_WEATHER;
  useLayoutEffect(() => {
    reportStatusWeather(statusWeatherBlocked ? 'blocked' : statusWeatherSafe ? 'safe' : null);
  }, [reportStatusWeather, statusWeatherBlocked, statusWeatherSafe]);
  const refresh = () => setEpoch((n) => n + 1);
  const steps = cur?.devices.find((d) => d.stepsToday != null)?.stepsToday;
  const today = sum && sum.from === midnight(todayStr()) ? sum : null;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{copy("实时状态")}</h1>
          <span className="date-label">{fmtDay(clock)}</span>
        </div>
        <div className="sync">
          <span className={'live-dot' + (offline || denied ? ' bad' : '')} />
          {denied ? copy("权限变更") : offline ? copy("正在重连") : loading ? copy("正在同步") : copy("{0} 已同步", [fmtClock(last)])}
          <button
            className={'icon-btn' + (loading && cur ? ' spinning' : '')}
            aria-label={copy("立即刷新")}
            aria-busy={loading}
            aria-disabled={loading}
            onClick={() => { if (!loading) refresh(); }}
          >
            <Icon name="refresh" />
          </button>
        </div>
      </div>
      {!cur ? (
        denied || offline ? (
          <div className="card center">
            {denied ? copy("暂时无法查看当前状态") : copy("无法连接，正在重试")}
            <button className="btn" onClick={refresh}>
              {copy("重试")}
            </button>
          </div>
        ) : (
          <div className="card skeleton" aria-label={copy("连接中")} />
        )
      ) : (
        <div className="dashboard">
          <div className="stack dash-main">
            <Hero
              cur={cur} now={clock} stale={offline} weather={weather.appearance}
              share={!denied && !cur.stealth ? cur.dailyShare : null}
              previousWeather={weather.previous} weatherChange={weather.change} solar={weather.solar}
            />

            {!denied && !cur.stealth && cur.dailyWord?.date === todayStr() && <DailyWordCard key={cur.dailyWord.date+cur.dailyWord.word} entry={cur.dailyWord}/>}
            {historyAllowed &&
              (today ? (
                <Overview sum={today} steps={steps} />
              ) : err ? (
                <div className="card feedback">
                  {err}
                  <button className="btn" onClick={refresh}>
                    {copy("重试")}
                  </button>
                </div>
              ) : (
                <div className="card skeleton" />
              ))}
            {today && <Ranking sum={today} compact />}
          </div>
          <div className="stack dash-side">
            <Devices cur={cur} />
            {cur.loc && (
              <Nearby>
                <Suspense fallback={<div className="card skeleton loc-card" />}>
                  <LocCard loc={cur.loc} clockMinute={Math.floor(clock / 60000)} />
                </Suspense>
              </Nearby>
            )}
            {cur.ai && (
              <div className="card row">
                <Icon name="ai" />
                AI {cur.ai.status === 'generating' ? copy("正在生成") : copy("正在执行任务")}
              </div>
            )}
          </div>
        </div>
      )}
      <WeatherAttribution credit={weather.credit} previous={weather.previousCredit} />
    </>
  );
}
