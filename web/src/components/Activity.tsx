import { bilingual, uiLanguage } from '../locale';
import { copy } from './../translations';
import { useCallback, useRef, useState, type ReactNode, type PointerEvent } from 'react';
import { AppIcon } from './AppIcon';
import { Breakdown, TotalsByDevice, type DeviceTime } from './DeviceTime';
import { Link, useNavigate } from 'react-router-dom';
import { appColor, fmtDur, HOUR, pad } from '../api';
import { Icon } from './Icon';

function RankArtwork({ app }: { app: AppStat }) {
  const hashes = [...new Set([app.icon, ...app.devices.map(device => device.icon)].filter((hash): hash is string => !!hash && /^[a-f0-9]{64}$/.test(hash)))];
  const [scores, setScores] = useState<Record<string, number>>({});
  const report = useCallback((hash: string, score: number) => {
    setScores(old => old[hash] === score ? old : { ...old, [hash]: score });
  }, []);
  const best = hashes.reduce<string | undefined>((winner, hash) =>
    (scores[hash] ?? 0) > (winner ? scores[winner] : 0) ? hash : winner, undefined);
  if (hashes.length < 2) return <AppIcon hash={hashes[0]} label={app.label} />;
  return (
    <span className="rank-artwork" aria-hidden="true">
      {!best && <AppIcon label={app.label} />}
      {hashes.map(hash => (
        <span key={hash} className={'rank-artwork-candidate' + (hash === best ? ' selected' : '')}>
          <AppIcon hash={hash} label={app.label} onResolution={report} />
        </span>
      ))}
    </span>
  );
}

export type Slice = { activeMs: number; foregroundMs: number };
export type AppStat = {
  key: string;
  icon?: string | null;
  devices: DeviceTime[];
  uniqueMs: number;
  uniqueForegroundMs: number;
  app: string;
  label: string;
  ms: number;
  foregroundMs: number;
  topTitle: string;
};
export type Summary = Slice & {
  from: number;
  to: number;
  steps?: number | null;
  idleMs: number;
  unobservedMs: number;
  thresholdMs: number;
  apps: AppStat[];
  devices: DeviceTime[];
  hourly: Slice[];
  routine: {
    firstOn: number | null;
    lastOn: number | null;
    nap: { from: number; to: number; minutes: number } | null;
  };
};
export function Duration({ ms }: { ms: number }) {
  const minutes = Math.round(ms / 60000);
  if (ms > 0 && ms < 60000)
    return (
      <>
        <small>{bilingual("不足", "< ")}</small>1<small>{bilingual("分", " min")}</small>
      </>
    );
  return (
    <>
      {minutes >= 60 && (
        <>
          {Math.floor(minutes / 60)}
          <small>{bilingual("时", " hr ")}</small>
        </>
      )}
      {minutes % 60}
      <small>{bilingual("分", " min")}</small>
    </>
  );
}

export function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  );
}

export function Hours({
  sum,
  selected,
  onSelect,
}: {
  sum: Summary;
  selected?: number;
  onSelect?: (h: number) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const nav = useNavigate();
  const drag = useRef<{ x: number; y: number; dragging: boolean; index: number } | null>(null);
  const suppressClick = useRef(false);
  const cancel = () => {
    drag.current = null;
    setHover(null);
  };
  const scrub = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x,
      dy = e.clientY - drag.current.y;
    if (!drag.current.dragging) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 7) {
        cancel();
        return;
      }
      if (Math.abs(dx) < 6) return;
      drag.current.dragging = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const bounds = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((24 * (e.clientX - bounds.left)) / bounds.width);
    drag.current.index = Math.max(0, Math.min(sum.hourly.length - 1, i));
    setHover(drag.current.index);
  };
  const hour = hover ?? selected;
  const value = hour != null ? sum.hourly[hour] : null;
  return (
    <div className="hours">
      <div className="chart-caption">
        {value && hour != null ? (
          <span>
            {pad(hour)}–{pad(hour + 1)}{bilingual(" 时　", " · ")}{copy("交互")} {fmtDur(value.activeMs)} · {copy("前台")} {fmtDur(value.foregroundMs)}
          </span>
        ) : (
          <>
            <span className="legend">
              <i />
              {copy("交互估算")}
              <i />
              {copy("前台记录")}
            </span>
            <small>{onSelect ? copy("选一小时查看明细") : copy("点柱条查看复盘")}</small>
          </>
        )}
      </div>
      <div
        className="hours-bars"
        onMouseLeave={() => {
          if (!drag.current) setHover(null);
        }}
        onPointerDown={(e) => {
          suppressClick.current = false;
          if (e.isPrimary) drag.current = { x: e.clientX, y: e.clientY, dragging: false, index: 0 };
        }}
        onPointerMove={scrub}
        onPointerCancel={cancel}
        onPointerUp={() => {
          if (drag.current?.dragging) {
            const i = drag.current.index;
            suppressClick.current = true;
            if (onSelect) onSelect(i);
            else nav('/history?hour=' + i);
          }
          drag.current = null;
          setHover(null);
        }}
        onClickCapture={(e) => {
          if (suppressClick.current && e.detail !== 0) {
            suppressClick.current = false;
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onDragStart={(e) => e.preventDefault()}
      >
        {Array.from({ length: 24 }, (_, i) => {
          const row = sum.hourly[i];
          const title = copy("{0} 时，交互 {1}，前台 {2}", [i, fmtDur(row?.activeMs || 0), fmtDur(row?.foregroundMs || 0)]);
          const content = row && (
            <span style={{ height: `${(row.foregroundMs / HOUR) * 100}%`, animationDelay: i * 10 + 'ms' }}>
              <i style={{ height: `${(row.activeMs / (row.foregroundMs || 1)) * 100}%` }} />
            </span>
          );
          const props = {
            'aria-label': title,
            className: hour === i ? 'chosen' : '',
            onMouseEnter: () => setHover(i),
            onFocus: () => setHover(i),
            onBlur: () => setHover(null),
          };
          if (!row) return <span key={i} className="later" />;
          return onSelect ? (
            <button
              {...props}
              key={i}
              aria-pressed={selected === i}
              onClick={() => {
                setHover(null);
                onSelect(i);
              }}
            >
              {content}
            </button>
          ) : (
            <Link {...props} key={i} to={'/history?hour=' + i}>
              {content}
            </Link>
          );
        })}
      </div>
      <div className="axis">
        {['00', '06', '12', '18', '24'].map((x) => (
          <span key={x}>{x}</span>
        ))}
      </div>
    </div>
  );
}

export function Explanation({ sum }: { sum: Summary }) {
  return (
    <details className="explain">
      <summary>
        <Icon name="info" size={14} />
        {copy("统计口径")}
      </summary>
      <p>
        {copy("前台记录按设备应用合并，同时使用多台只计一次。交互估算只计亮屏、有近期心跳且距上次操作不到 {0} 分钟的前台时间。", [sum.thresholdMs / 60000])}
      </p>
      <p>{copy("电脑使用系统输入计时；手机依赖系统提供的前台交互记录。阅读、看视频时可能低估。没有记录不代表离开。")}</p>
    </details>
  );
}

export function Overview({
  sum,
  steps,
  selected,
  onSelect,
}: {
  sum: Summary;
  steps?: number | null;
  selected?: number;
  onSelect?: (h: number) => void;
}) {
  return (
    <section className="card overview">
      <div className="section-head">
        <h2>{onSelect ? copy("当日概览") : copy("今日概览")}</h2>
        {onSelect ? (
          <Explanation sum={sum} />
        ) : (
          <Link className="more" to="/history">
            {copy("查看复盘")}
            <Icon name="right" size={15} />
          </Link>
        )}
      </div>
      <div className="metrics">
        <Metric label={copy("交互估算")}>
          <Duration ms={sum.activeMs} />
        </Metric>
        <Metric label={copy("前台记录")}>
          <Duration ms={sum.foregroundMs} />
        </Metric>
        {steps != null ? (
          <Metric label={copy("步数")}>
            {steps.toLocaleString(uiLanguage())}
            <small>{copy("步")}</small>
          </Metric>
        ) : (
          <Metric label={copy("前台应用")}>
            {new Set(sum.apps.map((a) => a.label)).size}
            <small>{bilingual("个", "")}</small>
          </Metric>
        )}
      </div>
      <Hours sum={sum} selected={selected} onSelect={onSelect} />
      <TotalsByDevice timing={sum} />
    </section>
  );
}

export function Ranking({ sum, compact = false }: { sum: Summary; compact?: boolean }) {
  const [foreground, setForeground] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [detail, setDetail] = useState('');
  const ms = (a: AppStat) => (foreground ? a.foregroundMs : a.ms);
  // Grouping and primary-time attribution are shared with the multi-day API.
  const list = sum.apps
    .filter((a) => ms(a) > 0 || (foreground ? a.uniqueForegroundMs : a.uniqueMs) > 0)
    .sort((a, b) => ms(b) - ms(a));
  const max = Math.max(1, list.length ? ms(list[0]) : 0);
  const limit = compact ? 5 : 8;
  return (
    <section className="card ranking">
      <div className="section-head">
        <h2>{copy("应用排行")}</h2>
        <div className="switcher small" aria-label={copy("排行依据")}>
          <button aria-pressed={!foreground} onClick={() => setForeground(false)}>
            {copy("交互")}
          </button>
          <button aria-pressed={foreground} onClick={() => setForeground(true)}>
            {copy("前台")}
          </button>
        </div>
      </div>
      {!list.length && (
        <p className="muted empty-line">{foreground ? copy("还没有前台记录") : copy("这段时间没有检测到交互")}</p>
      )}
      {list.slice(0, expanded ? undefined : limit).map((a) => {
        const color = appColor(a.label);
        return (
          <div className="rank-wrap" key={a.key || a.app}>
            <button
              className="rank"
              aria-expanded={detail === (a.key || a.app)}
              aria-description={!a.icon && (a.devices?.length ?? 0) > 1 && a.devices.some(d => d.icon)
                ? bilingual('展开可按设备查看来源图标', 'Expand to view app icons by device')
                : undefined}
              onClick={() => setDetail(detail === (a.key || a.app) ? '' : a.key || a.app)}
            >
              <RankArtwork app={a} />
              <span className="rank-content">
                <b>
                  {a.label}
                  {a.devices?.length > 1 && <small className="multi-count">{copy("{0}端", [a.devices.length])}</small>}
                </b>
                <span className="bar">
                  <i style={{ width: `${(ms(a) / max) * 100}%`, background: color }} />
                </span>
              </span>
              <span className="rank-num">{ms(a) > 0 ? fmtDur(ms(a)) : copy("仅同时使用")}</span>
              <Icon name="right" size={14} />
            </button>
            <div
              className={'reveal' + (detail === (a.key || a.app) ? ' open' : '')}
              inert={detail !== (a.key || a.app)}
            >
              <div>
                <div className="rank-info">
                  {a.devices?.length ? (
                    <Breakdown front={foreground} timing={{ ...a, activeMs: a.ms }}
                      iconLabel={!a.icon && detail === (a.key || a.app) ? a.label : undefined} />
                  ) : (
                    <span>
                      {copy("交互")} {fmtDur(a.ms)} · {copy("前台")} {fmtDur(a.foregroundMs)}
                    </span>
                  )}
                  {a.topTitle && a.topTitle !== a.label && <p>{a.topTitle}</p>}
                </div>
              </div>
            </div>
          </div>
        );
      })}
      {list.length > limit && (
        <button className="more list-more" onClick={() => setExpanded(!expanded)}>
          {expanded ? copy("收起") : copy("查看全部 {0} 个应用", [list.length])}
          <Icon name="down" size={14} />
        </button>
      )}
    </section>
  );
}
