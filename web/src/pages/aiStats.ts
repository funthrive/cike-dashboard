import { uiLanguage, type UiLanguage } from '../locale.ts';

const englishUnits = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 });

export type Counters = { input: number; output: number; cached: number; total: number; recovered: number };
export type UsageRow = Counters & { date: string; model: string };
export type Snapshot = {
  generatedAt: string | null;
  total: number;
  rows: UsageRow[];
  reference?: { start: string; end: string; total: number };
};
export const units = (n: number, lang: UiLanguage = uiLanguage()) => {
  if (lang === 'en') return englishUnits.format(n);
  const abs = Math.abs(n);
  return abs >= 1e8
    ? (n / 1e8).toFixed(2) + ' 亿'
    : abs >= 1e4
      ? (n / 1e4).toFixed(2) + ' 万'
      : n.toLocaleString('zh-CN');
};
export function counters(): Counters {
  return { input: 0, output: 0, cached: 0, total: 0, recovered: 0 };
}
export function add(a: Counters, b: Counters) {
  a.input += b.input;
  a.output += b.output;
  a.cached += b.cached;
  a.total += b.total;
  a.recovered += b.recovered;
}
export function aggregate(rows: UsageRow[]) {
  const total = counters();
  const byModel = new Map<string, Counters>();
  for (const row of rows) {
    const item = byModel.get(row.model) ?? counters();
    add(item, row);
    byModel.set(row.model, item);
    add(total, row);
  }
  const models = Array.from(byModel, ([name, usage]) => ({ name, ...usage })).sort((a, b) => b.total - a.total);
  return { total, models };
}
export function breakdown(c: Counters) {
  const fields = [
    ['输入', c.input],
    ['输出', c.output],
    ['其中缓存读取', c.cached],
    ['无输入输出拆分', c.total - c.input - c.output],
    ['其中历史补算', c.recovered],
  ] as const;
  return fields.filter(([, n], i) => i < 3 || n > 0);
}
