import { Nearby } from '../components/Nearby';
import { AppIcon } from '../components/AppIcon';
import { lazy, Suspense, useEffect, useMemo, useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  api,
  errorText,
  DAY,
  HOUR,
  appColor,
  dateKey,
  fmtClock,
  fmtDay,
  fmtDur,
  midnight,
  pad,
  todayStr,
} from '../api';
import { Icon } from '../components/Icon';
import { Duration, Metric, Overview, Ranking, type Summary } from '../components/Activity';
import type { Track } from '../track';
import { useResource } from '../useResource';
import './History.css';

const TrackMap = lazy(() => import('../components/TrackMap'));
type Segment = {
  start: number;
  end: number;
  kind: 'away' | 'activity';
  role?: 'primary' | 'secondary';
  app?: string;
  title?: string;
  deviceName?: string;
  device?: string;
  appLabel?: string;
  idle?: boolean;
};
type Review = { summary: Summary; segments: Segment[] };
type Day = Pick<Summary, 'activeMs' | 'foregroundMs' | 'apps'> & { dayStart: number; steps?: number | null };
type Week = { metrics: { steps?: { week?: { date: string; value: number }[] } } };
type TrackResult = Track & { hidden?: boolean };

const seconds = (ts: number) => fmtClock(ts) + ':' + pad(new Date(ts).getUTCSeconds());
const precise = (ms: number) =>
  ms < 60000 ? (ms < 1000 ? '不足 1 秒' : Math.round(ms / 1000) + ' 秒') : fmtDur(ms);

function Retry({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div className="card feedback" role="alert">
      {error}
      <button className="btn" onClick={retry}>
        重试
      </button>
    </div>
  );
}

function Routine({ r }: { r: Summary['routine'] }) {
  if (r.firstOn == null || r.lastOn == null) return null;
  return (
    <section className="card routine">
      <div className="section-head">
        <h2>手机亮屏</h2>
        <Icon name="mobile" />
      </div>
      <div className="light-times">
        <div>
          <Icon name="sun" />
          首次记录<b>{fmtClock(r.firstOn)}</b>
        </div>
        <div>
          <Icon name="moon" />
          最后记录<b>{fmtClock(r.lastOn)}</b>
        </div>
      </div>
      {r.nap && (
        <p className="hint">
          {fmtClock(r.nap.from)}–{fmtClock(r.nap.to)} 没有亮屏记录，可能休息或设备离线。
        </p>
      )}
    </section>
  );
}

function StepsWeek({ week, select }: { week: Week; select: (date: string) => void }) {
  const rows = week.metrics.steps?.week;
  if (!rows?.length) return null;
  const max = Math.max(1, ...rows.map((r) => r.value));
  const today = midnight(todayStr());
  return (
    <section className="card week">
      <div className="section-head">
        <h2>近 7 天步数</h2>
        <Icon name="steps" />
      </div>
      {Array.from({ length: 7 }, (_, i) => {
        const date = dateKey(today - (6 - i) * DAY);
        const value = rows.find((r) => r.date === date)?.value;
        return (
          <button key={date} onClick={() => select(date)}>
            <span>{i === 6 ? '今天' : date.slice(5).replace('-', '/')}</span>
            <span className="bar">
              <i style={{ width: `${((value ?? 0) / max) * 100}%` }} />
            </span>
            <b>{value == null ? '—' : value.toLocaleString('zh-CN')}</b>
          </button>
        );
      })}
    </section>
  );
}

function ActivityDetail({
  segments,
  icons,
  from,
  hour,
  choose,
  last,
}: {
  segments: Segment[];
  icons: Map<string, string>;
  from: number;
  hour: number;
  choose: (h: number) => void;
  last: number;
}) {
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const [limit, setLimit] = useState(6);
  const [lane, setLane] = useState<'primary' | 'secondary'>('primary');
  const [search, setSearch] = useState('');
  const begin = from + hour * HOUR,
    end = begin + HOUR;
  const visible = useMemo(
    () =>
      segments
        .filter((x) => x.kind === 'activity' && x.end > begin && x.start < end)
        .map((x) => ({ ...x, start: Math.max(begin, x.start), end: Math.min(end, x.end) })),
    [segments, begin, end]
  );
  const hasSecondary = visible.some((x) => x.role === 'secondary');
  const selected = hasSecondary ? lane : 'primary';
  const records = visible.filter((x) => x.role === selected);
  const list = records.filter(
    (x) =>
      !search || [x.appLabel, x.title, x.deviceName].join(' ').toLowerCase().includes(search.trim().toLowerCase())
  );
  const total = list.reduce((t, a) => t + a.end - a.start, 0);
  return (
    <section
      className="card details"
      onTouchStart={(e) => {
        const p = e.touches[0];
        swipe.current = null;
        if (
          e.touches.length !== 1 ||
          p.clientX < 30 ||
          p.clientX > window.innerWidth - 30 ||
          (e.target as Element).closest('input,button,a')
        )
          return;
        swipe.current = { x: p.clientX, y: p.clientY };
      }}
      onTouchCancel={() => {
        swipe.current = null;
      }}
      onTouchEnd={(e) => {
        const p = swipe.current;
        swipe.current = null;
        if (!p || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - p.x,
          dy = e.changedTouches[0].clientY - p.y;
        if (Math.abs(dx) > 65 && Math.abs(dy) < Math.abs(dx) * 0.4) {
          const target = hour + (dx < 0 ? 1 : -1);
          if (target >= 0 && target <= last) choose(target);
        }
      }}
    >
      <div className="section-head">
        <h2>活动明细</h2>
        <div className="row interval">
          <button className="icon-btn" aria-label="上一个小时" disabled={!hour} onClick={() => choose(hour - 1)}>
            <Icon name="left" />
          </button>
          <b>
            {pad(hour)}:00 – {pad(hour + 1)}:00
          </b>
          <button
            className="icon-btn"
            aria-label="下一个小时"
            disabled={hour >= last}
            onClick={() => choose(hour + 1)}
          >
            <Icon name="right" />
          </button>
        </div>
      </div>
      <div className="swipe-tip">左右滑动切换小时</div>
      {hasSecondary && (
        <div className="switcher small">
          <button aria-pressed={selected === 'primary'} onClick={() => setLane('primary')}>
            主活动
          </button>
          <button aria-pressed={selected === 'secondary'} onClick={() => setLane('secondary')}>
            同时使用
          </button>
        </div>
      )}
      <div className="time-band">
        {records.map((x, i) => (
          <span
            key={i}
            style={{
              left: `${((x.start - begin) / HOUR) * 100}%`,
              width: `${((x.end - x.start) / HOUR) * 100}%`,
              background: appColor(x.app || ''),
              opacity: x.idle ? 0.35 : 1,
            }}
            title={x.appLabel + ' · ' + precise(x.end - x.start)}
          />
        ))}
      </div>
      <div className="axis">
        {['00', '15', '30', '45', '60'].map((x) => (
          <span key={x}>{x}</span>
        ))}
      </div>
      {records.length > 0 && (
        <>
          <div className="detail-meta">
            <span>
              {list.length} 段 · {precise(total)}
            </span>
            <span>浅色为未检测到近期交互</span>
          </div>
          {(records.length > 8 || search) && (
            <label className="search">
              <Icon name="search" size={16} />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="筛选这一小时的应用、窗口或设备"
                aria-label="筛选明细"
              />
            </label>
          )}
        </>
      )}
      {list.slice(0, limit).map((x, i) => (
        <div className="detail-row" key={i}>
          <time>{seconds(x.start)}</time>
          <div>
            <b>
              <AppIcon
                label={x.appLabel || x.app || ''}
                hash={icons.get((x.appLabel || '') + '/' + x.device)}
                size={21}
              />
              {x.appLabel}
            </b>
            <small>
              {x.deviceName}
              {x.idle ? ' · 无近期交互' : ''}
            </small>
            {x.title && x.title !== x.appLabel && <p>{x.title}</p>}
          </div>
          <span>{precise(x.end - x.start)}</span>
        </div>
      ))}
      {!list.length && <p className="muted empty-line">{search ? '没有匹配的活动' : '这一小时没有前台记录'}</p>}
      {list.length > limit && (
        <button className="more list-more" onClick={() => setLimit((n) => n + 30)}>
          再看 {Math.min(30, list.length - limit)} 条<Icon name="down" />
        </button>
      )}
    </section>
  );
}

function DayTrack({ range }: { range: string }) {
  const track = useResource<TrackResult>('/api/track' + range);
  if (track.error) return <Retry error={track.error} retry={track.retry} />;
  const fallback = <div className="card skeleton track-card" aria-label="正在读取轨迹" />;
  if (!track.data) return fallback;
  return !track.data.hidden && !!track.data.total ? (
    <Suspense fallback={fallback}>
      <TrackMap track={track.data} />
    </Suspense>
  ) : null;
}

function DayView({
  date,
  requested,
  choose,
  select,
  week,
}: {
  date: string;
  requested: number;
  choose: (h: number) => void;
  select: (d: string) => void;
  week?: Week;
}) {
  const from = midnight(date);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (date !== todayStr()) return;
    const update = () => {
      if (!document.hidden) setNow(Date.now());
    };
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, [date]);
  const to = Math.min(from + DAY, Math.max(from + 1, now));
  const range = `?from=${from}&to=${to}`;
  const result = useResource<Review>('/api/review' + range);
  if (result.error) return <Retry error={result.error} retry={result.retry} />;
  if (!result.data) return <div className="card skeleton" aria-label="正在加载当日复盘" />;
  const { summary, segments } = result.data;
  const icons = new Map<string, string>();
  for (const a of summary.apps)
    for (const d of a.devices ?? []) if (d.icon) icons.set(a.label + '/' + d.id, d.icon);
  const last = summary.hourly.length - 1;
  const mostRecent = summary.hourly.reduce((i, v, n) => (v.foregroundMs > 0 ? n : i), -1);
  const hour =
    Number.isInteger(requested) && requested >= 0 && requested <= last
      ? requested
      : mostRecent >= 0
        ? mostRecent
        : last;
  const steps = summary.steps ?? week?.metrics.steps?.week?.find((x) => x.date === date)?.value;
  return (
    <div className="dashboard review-grid">
      <div className="stack daily-main">
        <Overview sum={summary} steps={steps} selected={hour} onSelect={choose} />
        <ActivityDetail
          icons={icons}
          key={hour}
          segments={segments}
          from={from}
          hour={hour}
          last={last}
          choose={choose}
        />
        <Nearby>
          <DayTrack range={range} />
        </Nearby>
      </div>
      <div className="stack daily-aside">
        <Ranking sum={summary} />
        <Routine r={summary.routine} />
        {week && <StepsWeek week={week} select={select} />}
      </div>
    </div>
  );
}

function Recent({ select }: { select: (date: string) => void }) {
  const [now] = useState(Date.now);
  const start = midnight(dateKey(now)) - 13 * DAY;
  const [days, setDays] = useState<Day[]>([]);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const load = async () => {
      // Show the two most recent days first. Navigating to one of them cancels
      // outstanding work and never schedules the remaining groups.
      let end = Math.max(now, start + 13 * DAY + 1);
      let seen: Day[] = [];
      for (const offset of [12, 9, 5, 0]) {
        const from = start + offset * DAY;
        const { days: chunk } = await api<{ days: Day[] }>(`/api/days?from=${from}&to=${end}&tz=480`, {
          signal: controller.signal,
        });
        if (!active) return;
        seen = [...chunk, ...seen];
        setDays(seen);
        end = from;
      }
    };
    const timeout = setTimeout(() => controller.abort(), 60000);
    void load()
      .catch((e) => {
        if (active) setError(errorText(e));
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timeout);
    };
  }, [now, start, reload]);
  const done = days.length === 14;
  const completed = days.filter((d) => d.foregroundMs && d.dayStart < start + 13 * DAY);
  const avg = completed.reduce((n, d) => n + d.activeMs, 0) / Math.max(1, completed.length);
  const total = days.reduce((n, d) => n + d.activeMs, 0);
  return (
    <section className="card recent">
      <div className="section-head">
        <h2>近 14 天</h2>
        <span className="legend">
          <i />
          交互估算
          <i />
          前台记录
        </span>
      </div>
      <div className="metrics">
        <Metric label="累计交互">{done ? <Duration ms={total} /> : '—'}</Metric>
        <Metric label="日均交互">{done && completed.length ? <Duration ms={avg} /> : '—'}</Metric>
        <Metric label="有记录">
          {done ? (
            <>
              {days.filter((d) => d.foregroundMs).length}
              <small>天</small>
            </>
          ) : (
            '—'
          )}
        </Metric>
      </div>
      {error ? (
        <Retry
          error={error}
          retry={() => {
            setError('');
            setReload((n) => n + 1);
          }}
        />
      ) : (
        <p className="hint" role="status">
          {done
            ? '日均按有前台记录的完整日期计算，不含今天。点日期查看明细。'
            : `已读取 ${days.length} / 14 天，可以先点日期查看明细。`}
        </p>
      )}
      <div className="day-list">
        {days
          .slice()
          .reverse()
          .map((d) => (
            <button key={d.dayStart} onClick={() => select(dateKey(d.dayStart))}>
              <b>{dateKey(d.dayStart) === todayStr() ? '今天' : dateKey(d.dayStart).slice(5).replace('-', '/')}</b>
              <span className="bar">
                <i style={{ width: `${(d.foregroundMs / DAY) * 100}%` }} />
                <i style={{ width: `${(d.activeMs / DAY) * 100}%` }} />
              </span>
              <span>{d.foregroundMs ? fmtDur(d.activeMs) : '无记录'}</span>
              <small>
                {d.apps
                  .filter((a) => a.ms > 0)
                  .slice(0, 3)
                  .map((a) => a.label)
                  .join(' · ')}
              </small>
              <Icon name="right" size={15} />
            </button>
          ))}
      </div>
    </section>
  );
}

export default function History({ liveAllowed }: { liveAllowed: boolean }) {
  const [params, setParams] = useSearchParams();
  const [revision, setRevision] = useState(0);
  const [today, setToday] = useState(todayStr);
  useEffect(() => {
    const timer = setInterval(() => setToday(todayStr()), 30000);
    return () => clearInterval(timer);
  }, []);
  const week = useResource<Week>(liveAllowed ? '/api/health/summary?day=' + today : null);
  const mode = params.get('view') === 'days' ? 'days' : 'day';
  const raw = params.get('date') || today;
  const date =
    /^\d{4}-\d{2}-\d{2}$/.test(raw) && raw <= today && midnight(raw) >= 0 && dateKey(midnight(raw)) === raw
      ? raw
      : today;
  const select = (day: string) => {
    if (!day || day > today || !(midnight(day) >= 0)) return;
    setParams(day === today ? {} : { date: day });
    window.scrollTo(0, 0);
  };
  const delta = (n: number) => select(dateKey(midnight(date) + DAY * n));
  function choose(h: number) {
    const next = new URLSearchParams(params);
    next.set('hour', String(h));
    setParams(next, { replace: true, preventScrollReset: true });
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>复盘</h1>
          <span className="date-label">{mode === 'day' ? fmtDay(midnight(date)) : '近期趋势'}</span>
        </div>
        <div>
          <div className="switcher">
            <button aria-pressed={mode === 'day'} onClick={() => select(date)}>
              单日
            </button>
            <button aria-pressed={mode === 'days'} onClick={() => setParams({ view: 'days', date })}>
              近 14 天
            </button>
          </div>
          <button
            className="icon-btn"
            aria-label="刷新复盘"
            onClick={() => {
              setRevision((n) => n + 1);
              week.retry();
            }}
          >
            <Icon name="refresh" />
          </button>
        </div>
      </div>
      {mode === 'day' ? (
        <>
          <div className="row date-tools">
            <button className="icon-btn" aria-label="前一天" onClick={() => delta(-1)}>
              <Icon name="left" />
            </button>
            <input
              type="date"
              min="1970-01-02"
              max={today}
              aria-label="复盘日期"
              value={date}
              onChange={(e) => select(e.target.value)}
            />
            <button className="icon-btn" aria-label="后一天" disabled={date === today} onClick={() => delta(1)}>
              <Icon name="right" />
            </button>
            <button className="btn" onClick={() => select(today)} disabled={date === today}>
              今天
            </button>
          </div>
          <DayView
            key={date + revision}
            date={date}
            requested={Number(params.get('hour') ?? -1)}
            select={select}
            choose={choose}
            week={week.data}
          />
        </>
      ) : (
        <Recent key={today + revision} select={select} />
      )}
    </>
  );
}
