import { useRef, useState, type ReactNode, type PointerEvent } from 'react';
import { AppIcon } from './AppIcon';
import { Breakdown, TotalsByDevice, type DeviceTime } from './DeviceTime';
import { Link, useNavigate } from 'react-router-dom';
import { appColor, fmtDur, HOUR, pad } from '../api';
import { Icon } from './Icon';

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
        <small>不足</small>1<small>分</small>
      </>
    );
  return (
    <>
      {minutes >= 60 && (
        <>
          {Math.floor(minutes / 60)}
          <small>时</small>
        </>
      )}
      {minutes % 60}
      <small>分</small>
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
            {pad(hour)}–{pad(hour + 1)} 时　交互 {fmtDur(value.activeMs)} · 前台 {fmtDur(value.foregroundMs)}
          </span>
        ) : (
          <>
            <span className="legend">
              <i />
              交互估算
              <i />
              前台记录
            </span>
            <small>{onSelect ? '选一小时查看明细' : '点柱条查看复盘'}</small>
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
          const title = `${i} 时，交互 ${fmtDur(row?.activeMs || 0)}，前台 ${fmtDur(row?.foregroundMs || 0)}`;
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
        统计口径
      </summary>
      <p>
        前台记录按设备应用合并，同时使用多台只计一次。交互估算只计亮屏、有近期心跳且距上次操作不到{' '}
        {sum.thresholdMs / 60000} 分钟的前台时间。
      </p>
      <p>电脑按键鼠输入判断，手机依据亮屏和切换应用。阅读、看视频时可能低估。没有记录的时间不代表离开。</p>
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
        <h2>{onSelect ? '当日概览' : '今日概览'}</h2>
        {onSelect ? (
          <Explanation sum={sum} />
        ) : (
          <Link className="more" to="/history">
            查看复盘
            <Icon name="right" size={15} />
          </Link>
        )}
      </div>
      <div className="metrics">
        <Metric label="交互估算">
          <Duration ms={sum.activeMs} />
        </Metric>
        <Metric label="前台记录">
          <Duration ms={sum.foregroundMs} />
        </Metric>
        {steps != null ? (
          <Metric label="步数">
            {steps.toLocaleString('zh-CN')}
            <small>步</small>
          </Metric>
        ) : (
          <Metric label="前台应用">
            {new Set(sum.apps.map((a) => a.label)).size}
            <small>个</small>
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
        <h2>应用排行</h2>
        <div className="switcher small" aria-label="排行依据">
          <button aria-pressed={!foreground} onClick={() => setForeground(false)}>
            交互
          </button>
          <button aria-pressed={foreground} onClick={() => setForeground(true)}>
            前台
          </button>
        </div>
      </div>
      {!list.length && (
        <p className="muted empty-line">{foreground ? '还没有前台记录' : '这段时间没有检测到交互'}</p>
      )}
      {list.slice(0, expanded ? undefined : limit).map((a) => {
        const color = appColor(a.label);
        return (
          <div className="rank-wrap" key={a.key || a.app}>
            <button
              className="rank"
              aria-expanded={detail === (a.key || a.app)}
              onClick={() => setDetail(detail === (a.key || a.app) ? '' : a.key || a.app)}
            >
              <AppIcon hash={a.icon} label={a.label} />
              <span className="rank-content">
                <b>
                  {a.label}
                  {a.devices?.length > 1 && <small className="multi-count">{a.devices.length} 端</small>}
                </b>
                <span className="bar">
                  <i style={{ width: `${(ms(a) / max) * 100}%`, background: color }} />
                </span>
              </span>
              <span className="rank-num">{ms(a) > 0 ? fmtDur(ms(a)) : '仅同时使用'}</span>
              <Icon name="right" size={14} />
            </button>
            <div
              className={'reveal' + (detail === (a.key || a.app) ? ' open' : '')}
              inert={detail !== (a.key || a.app)}
            >
              <div>
                <div className="rank-info">
                  {a.devices?.length ? (
                    <Breakdown front={foreground} timing={{ ...a, activeMs: a.ms }} />
                  ) : (
                    <span>
                      交互 {fmtDur(a.ms)} · 前台 {fmtDur(a.foregroundMs)}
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
          {expanded ? '收起' : `查看全部 ${list.length} 个应用`}
          <Icon name="down" size={14} />
        </button>
      )}
    </section>
  );
}
