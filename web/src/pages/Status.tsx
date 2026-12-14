import { Nearby } from '../components/Nearby';
import { AppIcon } from '../components/AppIcon';
import { lazy, startTransition, Suspense, useEffect, useLayoutEffect, useState, type CSSProperties } from 'react';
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
        <h2>我的设备</h2>
        <span className="muted">
          {online} / {cur.devices.length} 在线
        </span>
      </div>
      {!cur.devices.length && <p className="empty-line muted">还没有设备上报</p>}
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
                      ? '上次联络 · ' + ago(d.hbAge)
                      : '暂无心跳'
                    : d.state === 'screen-off'
                      ? '屏幕已关闭'
                      : cur.stealth
                        ? '隐身中'
                        : d.appLabel || '暂无前台信息'}
                </span>
              </div>
              <span className="device-state">
                <i />
                {labels[d.state] || '未知'}
              </span>
            </div>
            {d.id !== cur.primary?.id && d.title && d.state === 'active' && (
              <div className="extra title-line">{d.title}</div>
            )}
            {!!d.comms?.length && <div className="extra">运行中 · {d.comms.join('、')}</div>}
            {d.notify && (
              <div className="extra">
                <Icon name="bell" size={13} />
                {d.notify.app} · {fmtClock(d.notify.ts)}
              </div>
            )}
            {d.stepsToday != null && (
              <div className="extra">
                <Icon name="steps" size={14} />
                今天 {d.stepsToday.toLocaleString('zh-CN')} 步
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
  const labelChanged = !!previousWeather && (previousWeather.label !== weather.label || previousWeather.city !== weather.city);
  const daylightWindow = daylightWindowAt(now, solar);
  const scene = sceneAt(now, daylightWindow, sceneTone(weather));
  const night = scene.night >= .58;
  const away = cur.status === 'away';
  const online = cur.devices.some((d) => d.state !== 'offline');
  const title = cur.stealth
    ? '隐身中'
    : !online
      ? '设备离线'
      : away
        ? '已离开'
        : p?.appLabel || (p?.state === 'idle' ? '暂时空闲' : '使用中');
  const subtitle = cur.stealth
    ? '仅显示设备状态'
    : !online
      ? '等待设备重新连接'
      : away
        ? '近期没有检测到操作'
        : p?.title && p.title.toLowerCase() !== title.toLowerCase()
          ? p.title
          : '';
  return (
    <article className={'hero cover'+(share?' hero-has-share':'')} style={{ '--cape': scene.palette.cape } as CSSProperties}>
      <Seascape
        now={now} weather={weather} previousWeather={previousWeather}
        weatherChange={weatherChange} daylightWindow={daylightWindow}
      />
      <div className="hero-copy">
        <div className="hero-source">
          <Icon name={p ? deviceIcon(p) : cur.stealth ? 'hide' : night ? 'moon' : 'sun'} />
          {p?.name || '当前状态'}
          {p && <span className="hero-pill">{stale ? '上次同步' : labels[p.state]}</span>}
        </div>
        <h2 title={title} key={p?.app || title}>
          {p?.appLabel && !cur.stealth && online && !away && <AppIcon hash={p.icon} label={p.appLabel} size={36} />}
          <span>{title}</span>
        </h2>
        {subtitle && (
          <div className="hero-title" title={subtitle}>
            {subtitle}
          </div>
        )}
        <div className="hero-foot">
          {stale ? (
            '连接已中断，显示上次记录'
          ) : cur.stealth ? (
            '应用与位置已隐藏'
          ) : p?.state === 'idle' ? (
            p.inputAge == null ? (
              '未收到交互信号'
            ) : (
              ago(p.inputAge) + '有操作'
            )
          ) : p?.activitySince ? (
            <>
              <Icon name="clock" size={15} />
              前台已持续 {fmtDur(Math.max(0, now - p.activitySince))}
            </>
          ) : p ? (
            '等待应用上报'
          ) : online ? (
            '设备仍有连接'
          ) : (
            '暂无实时数据'
          )}
        </div>
        <div className="hero-weather-slot" aria-hidden={weather.label ? undefined : true}>
          {labelChanged && previousWeather?.label && (
            <div className="hero-weather-reading weather-fade-out" aria-hidden="true" key={JSON.stringify([previousWeather.city, previousWeather.label])}>
              {previousWeather.city ? previousWeather.city + ' · ' : ''}{previousWeather.label}
            </div>
          )}
          {weather.label && (
            <div
              className={'hero-weather-reading' + (labelChanged ? ' weather-fade-in' : '')}
              key={JSON.stringify([weather.city, weather.label])}
              title={[weather.city, weather.label].filter(Boolean).join(' · ')}
            >
              {weather.city ? weather.city + ' · ' : ''}{weather.label}
            </div>
          )}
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
          <h1>实时状态</h1>
          <span className="date-label">{fmtDay(clock)}</span>
        </div>
        <div className="sync">
          <span className={'live-dot' + (offline || denied ? ' bad' : '')} />
          {denied ? '权限变更' : offline ? '正在重连' : loading ? '正在同步' : `${fmtClock(last)} 已同步`}
          <button
            className={'icon-btn' + (loading ? ' spinning' : '')}
            aria-label="立即刷新"
            onClick={refresh}
            disabled={loading}
          >
            <Icon name="refresh" />
          </button>
        </div>
      </div>
      {!cur ? (
        denied || offline ? (
          <div className="card center">
            {denied ? '暂时无法查看当前状态' : '无法连接，正在重试'}
            <button className="btn" onClick={refresh}>
              重试
            </button>
          </div>
        ) : (
          <div className="card skeleton" aria-label="连接中" />
        )
      ) : (
        <div className="dashboard">
          <div className="stack dash-main">
            <Hero
              cur={cur} now={clock} stale={offline} weather={weather.appearance}
              share={!denied && !cur.stealth && cur.dailyShare?.date === todayStr() ? cur.dailyShare : null}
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
                    重试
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
                AI {cur.ai.status === 'generating' ? '正在生成' : '正在执行任务'}
              </div>
            )}
          </div>
        </div>
      )}
      <WeatherAttribution credit={weather.credit} previous={weather.previousCredit} />
    </>
  );
}
