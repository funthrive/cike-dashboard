import { useState } from 'react';
import { appColor, dateKey, DAY, fmtClock, midnight } from '../api';
import { Icon } from '../components/Icon';
import { useResource } from '../useResource';
import { aggregate, breakdown, units, type Snapshot, type UsageRow } from './aiStats';
import './AiPage.css';

const number = (n: number) => n.toLocaleString('zh-CN');
const usageAmount = (n: number) => `${number(n)} token`;
const readableBreakdown = (c: Parameters<typeof breakdown>[0]) =>
  breakdown(c).filter(([key]) => key === '输入' || key === '输出')
    .map(([key, n]) => [key === '输入' ? '发给 AI' : 'AI 回复', n] as const);
const display = (s: string) => (s === 'unknown' ? '未标明模型' : s);
const periods: [[number, string], [number, string], [number, string]] = [
  [0, '全部'],
  [30, '30 天'],
  [7, '7 天'],
];

type TrendRow = Pick<UsageRow, 'date' | 'total'> & { model?: string };
type SharedSnapshot = { asOf: string | null; total: number; rows: TrendRow[] };

function Trend({ rows, period, end, modelNames }: { rows: TrendRow[]; period: number; end: string; modelNames?: string[] }) {
  const [focus, setFocus] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const points = new Map<string, number>();
  for (const row of rows) {
    if (model && model !== row.model) continue;
    const key = row.date.slice(0, period ? 10 : 7);
    points.set(key, (points.get(key) || 0) + row.total);
  }
  const keys = period
    ? Array.from({ length: period }, (_, i) => dateKey(midnight(end) - (period - i - 1) * DAY))
    : [];
  if (!period) {
    const month = new Date(rows[0].date.slice(0, 7) + '-01T00:00:00Z');
    while (month.toISOString().slice(0, 7) <= end.slice(0, 7)) {
      keys.push(month.toISOString().slice(0, 7));
      month.setUTCMonth(month.getUTCMonth() + 1);
    }
  }
  const maximumRecorded = points.size ? Math.max(...points.values()) : null;
  const max = Math.max(maximumRecorded ?? 0, 1);
  const peak = maximumRecorded == null ? undefined : keys.find((k) => points.get(k) === maximumRecorded);
  const k = focus || peak;
  return (
    <section className="card trend">
      <div className="section-head">
        <h2>{period ? '每日用量' : '每月用量'}</h2>
        {modelNames && (
          <select
            aria-label="趋势模型"
            value={model}
            onChange={(e) => {
              setFocus(null);
              setModel(e.target.value);
            }}
          >
            <option value="">全部模型</option>
            {modelNames.map((name) => (
              <option value={name} key={name}>
                {display(name)}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="trend-caption">
        {k ? (
          <>
            {!focus && '最多的一' + (period ? '天' : '月') + ' · '}
            {k}　<b>{points.has(k) ? usageAmount(points.get(k)!) : '没有记录'}</b>
          </>
        ) : (
          '暂无记录'
        )}
      </div>
      <div className={'trend-bars' + (period === 30 ? ' many' : '')}>
        {keys.map((day, i) => {
          const n = points.get(day);
          const recorded = n != null;
          const label = period ? day.slice(5).replace('-', '/') : day.slice(5) + ' 月';
          return (
            <button
              key={day}
              aria-pressed={day === k}
              aria-label={day + ' ' + (recorded ? usageAmount(n) : '没有记录')}
              onClick={() => setFocus(day === focus ? null : day)}
            >
              <i
                style={{ height: n ? Math.max(2, (n / max) * 100) + '%' : '2px' }}
                className={recorded ? '' : 'absent'}
              />
              <span>
                {period === 30
                  ? i % 6 === 0 || i === 29
                    ? day.slice(8)
                    : ''
                  : period
                    ? label
                    : keys.length > 12
                      ? i % Math.ceil(keys.length / 8) === 0
                        ? day.slice(2).replace('-', '/')
                        : ''
                      : keys.length > 8
                        ? day.slice(5)
                        : label}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function ModelList({ rows }: { rows: UsageRow[] }) {
  const { models, total } = aggregate(rows);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const list = models.filter((m) => display(m.name).toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <section className="card model-list">
      <div className="section-head">
        <h2>
          按模型统计 <small>{models.length} 项</small>
        </h2>
        <label className="search">
          <Icon name="search" size={16} />
          <input
            type="search"
            placeholder="搜索模型"
            aria-label="搜索模型"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
      </div>
      <div className="model-columns table-title">
        <span>模型</span>
        <span>用量占比</span>
        <span>发给 AI</span>
        <span>AI 回复</span>
        <span>总用量</span>
      </div>
      {list.map((m) => {
        const name = display(m.name);
        const share = (m.total / total.total) * 100;
        const color = appColor(m.name);
        const record = rows.filter((r) => r.model === m.name);
        return (
          <div key={m.name} className="model-row">
            <button
              className="model-columns"
              aria-expanded={m.name === selected}
              onClick={() => setSelected(m.name === selected ? null : m.name)}
            >
              <b>
                <i style={{ background: color }} />
                {name}
              </b>
              <span className="proportion">
                <span className="bar">
                  <i style={{ width: share + '%', background: color }} />
                </span>
                {share < 0.1 ? '<0.1' : share.toFixed(1)}%
              </span>
              <span>{units(m.input)}</span>
              <span>{units(m.output)}</span>
              <strong>{number(m.total)}</strong>
              <Icon name={m.name === selected ? 'down' : 'right'} size={16} />
            </button>
            {m.name === selected && (
              <div className="model-breakdown">
                <small>
                  {record[0].date} 至 {record.at(-1)?.date} · {record.length} 天有记录
                </small>
                <dl>
                  {readableBreakdown(m).map(([key, n]) => (
                    <div key={key}>
                      <dt>{key}</dt>
                      <dd>{number(n)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </div>
        );
      })}
      {!list.length && <p className="muted empty-line">找不到匹配的模型</p>}
    </section>
  );
}

function Usage({ data }: { data: Snapshot }) {
  const [period, setPeriod] = useState(0);
  const end = data.generatedAt!.slice(0, 10);
  const start = period ? dateKey(midnight(end) - (period - 1) * DAY) : data.rows[0].date;
  const rows = data.rows.filter((r) => r.date >= start && r.date <= end);
  const { total, models } = aggregate(rows);
  const save = () => {
    const blob = new Blob([JSON.stringify({ ...data, rows, total: total.total }, null, 2)], {
      type: 'application/json',
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `此刻-模型用量-${start}-${end}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  };
  return (
    <div className="ai-usage stack">
      <div className="usage-filter">
        <div className="switcher">
          {periods.map(([p, label]) => (
            <button key={p} aria-pressed={p === period} onClick={() => setPeriod(p)}>
              {label}
            </button>
          ))}
        </div>
        <button className="btn" onClick={save} disabled={!rows.length}>
          <Icon name="download" size={16} />
          导出
        </button>
      </div>
      {rows.length ? (
        <>
          <div className="usage-top">
            <section className="card token-total">
              <div className="section-head">
                <h2>总用量</h2>
                <Icon name="ai" size={22} />
              </div>
              <strong>{units(total.total)}</strong>
              <p>{usageAmount(total.total)}</p>
              <small>
                {start} 至 {end} · {new Set(rows.map((r) => r.date)).size} 天有记录
              </small>
            </section>
            <Trend key={period} rows={rows} period={period} end={end} modelNames={models.map((m) => m.name)} />
          </div>
          <section className="card token-details">
            {readableBreakdown(total).map(([key, n]) => (
              <div key={key}>
                <small>{key}</small>
                <b title={number(n)}>{units(n)}</b>
              </div>
            ))}
          </section>
          <ModelList key={period} rows={rows} />
        </>
      ) : (
        <div className="card center">这段时间没有用量记录</div>
      )}
    </div>
  );
}

function SharedUsage({ data }: { data: SharedSnapshot }) {
  const [period, setPeriod] = useState(0);
  const end = data.asOf!;
  const start = period ? dateKey(midnight(end) - (period - 1) * DAY) : data.rows[0].date;
  const rows = data.rows.filter((r) => r.date >= start && r.date <= end);
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  return (
    <div className="ai-usage stack">
      <div className="usage-filter">
        <div className="switcher">
          {periods.map(([p, label]) => (
            <button key={p} aria-pressed={p === period} onClick={() => setPeriod(p)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {rows.length ? (
        <div className="usage-top">
          <section className="card token-total">
            <div className="section-head">
              <h2>总用量</h2>
              <Icon name="ai" size={22} />
            </div>
            <strong>{units(total)}</strong>
            <p>{usageAmount(total)}</p>
            <small>{start} 至 {end} · {rows.length} 天有记录</small>
          </section>
          <Trend key={period} rows={rows} period={period} end={end} />
        </div>
      ) : <div className="card center">这段时间没有用量记录</div>}
    </div>
  );
}

export default function AiPage({ shared }: { shared: boolean }) {
  const { data, error, retry } = useResource<Snapshot>(shared ? null : '/api/ai/models');
  const family = useResource<SharedSnapshot>(shared ? '/api/ai/shared' : null);
  const displayError = shared ? family.error : error;
  const hasData = shared ? !!family.data : !!data;
  const reload = shared ? family.retry : retry;
  return (
    <>
      <div className="page-heading">
        <h1>AI 用量</h1>
        <div className="sync">
          {shared
            ? family.data?.asOf ? '更新于 ' + family.data.asOf : null
            : data?.generatedAt
              ? '更新于 ' + data.generatedAt.slice(5, 10) + ' ' + fmtClock(Date.parse(data.generatedAt))
              : null}
          <button className="icon-btn" onClick={reload} aria-label="刷新 AI 用量" title="刷新 AI 用量">
            <Icon name="refresh" />
          </button>
        </div>
      </div>
      {displayError ? (
        <div className="card feedback">
          {displayError}
          <button className="btn" onClick={reload}>
            重试
          </button>
        </div>
      ) : !hasData ? (
        <div className="card skeleton" />
      ) : family.data?.rows.length && family.data.asOf && shared ? (
        <SharedUsage data={family.data} />
      ) : data?.rows.length && data.generatedAt && !shared ? (
        <Usage data={data} />
      ) : (
        <div className="card center">还没有 AI 用量记录</div>
      )}
    </>
  );
}
