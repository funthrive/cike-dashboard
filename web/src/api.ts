export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const deadline = !init?.signal && !init?.method ? new AbortController() : null;
  const timeout = deadline ? setTimeout(() => deadline.abort(), 20000) : undefined;
  try {
    const res = await fetch(import.meta.env.BASE_URL + path.replace(/^\//, ''), {
      cache: 'no-store',
      signal: deadline?.signal,
      ...init,
      headers: init?.body ? { 'content-type': 'application/json' } : undefined,
    });
    if (!res.ok) {
      if (path !== '/auth/me' && res.status === 401) window.dispatchEvent(new Event('session-ended'));
      if (path !== '/auth/me' && res.status === 403) window.dispatchEvent(new Event('access-changed'));
      const body = await res.json().catch(() => null);
      throw new ApiError(
        res.status,
        res.status < 500 && typeof body?.error === 'string' ? body.error : '暂时无法读取数据，请稍后重试'
      );
    }
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : '连接中断，请检查网络后重试');
export const DAY = 86_400_000;
export const HOUR = 3_600_000;
export const TZ = 8 * HOUR;
export const dateKey = (ts: number) => new Date(ts + TZ).toISOString().slice(0, 10);
export const midnight = (date: string) => Date.parse(date + 'T00:00:00+08:00');
export const todayStr = () => dateKey(Date.now());
export const pad = (n: number) => String(n).padStart(2, '0');

export function fmtDur(ms: number): string {
  if (ms > 0 && ms < 60_000) return '不足 1 分';
  const m = Math.round(ms / 60_000),
    h = Math.floor(m / 60);
  return h ? `${h} 小时${m % 60 ? ' ' + (m % 60) + ' 分' : ''}` : `${m} 分`;
}

const clockFormat = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Shanghai',
});
const dayFormat = new Intl.DateTimeFormat('zh-CN', {
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  timeZone: 'Asia/Shanghai',
});
export const fmtClock = (ts: number) => clockFormat.format(ts);
export const fmtDay = (ts: number) => dayFormat.format(ts);
export function ago(ms: number) {
  if (ms < 60_000) return '刚刚';
  if (ms < HOUR) return Math.floor(ms / 60_000) + ' 分钟前';
  if (ms < DAY) return Math.floor(ms / HOUR) + ' 小时前';
  return Math.floor(ms / DAY) + ' 天前';
}
const palette = [
  '#288479',
  '#5d7fd0',
  '#cd8141',
  '#8774c2',
  '#b45778',
  '#5a849a',
  '#759345',
  '#c16259',
  '#4b8fba',
  '#927457',
];
export function appColor(app: string): string {
  let h = 0;
  for (const c of app) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}
