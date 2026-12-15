import { copy } from './translations.ts';
import { bilingual, uiLanguage, type UiLanguage } from './locale.ts';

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
        res.status < 500 && typeof body?.error === 'string' ? body.error : "暂时无法读取数据，请稍后重试"
      );
    }
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

export const errorKey = (e: unknown) => e instanceof ApiError ? e.message : "连接中断，请检查网络后重试";
export const errorText = (e: unknown) => copy(errorKey(e));
export const DAY = 86_400_000;
export const HOUR = 3_600_000;
export const TZ = 8 * HOUR;
export const dateKey = (ts: number) => new Date(ts + TZ).toISOString().slice(0, 10);
export const midnight = (date: string) => Date.parse(date + 'T00:00:00+08:00');
export const todayStr = () => dateKey(Date.now());
export const pad = (n: number) => String(n).padStart(2, '0');

export function fmtDur(ms: number, lang: UiLanguage = uiLanguage()): string {
  if (ms > 0 && ms < 60_000) return bilingual('不足 1 分', '< 1 min', lang);
  const m = Math.round(ms / 60_000), h = Math.floor(m / 60), rest = m % 60;
  if (lang === 'en') return h ? h + ' hr' + (rest ? ' ' + rest + ' min' : '') : m + ' min';
  return h ? h + ' 小时' + (rest ? ' ' + rest + ' 分' : '') : m + ' 分';
}

const clocks = new Map<UiLanguage, Intl.DateTimeFormat>();
const days = new Map<UiLanguage, Intl.DateTimeFormat>();
const boundaryFormat = (
  formats: Map<UiLanguage, Intl.DateTimeFormat>, ts: number, lang: UiLanguage, options: Intl.DateTimeFormatOptions,
) => {
  let formatter = formats.get(lang);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(lang, { ...options, timeZone: 'Asia/Shanghai' });
    formats.set(lang, formatter);
  }
  return formatter.format(ts);
};

export const fmtClock = (ts: number, lang = uiLanguage()) => boundaryFormat(clocks, ts, lang, {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export const fmtDay = (ts: number, lang = uiLanguage()) => boundaryFormat(days, ts, lang, {
  month: lang === 'en' ? 'short' : 'long', day: 'numeric', weekday: 'short',
});
export function ago(ms: number, lang = uiLanguage()): string {
  if (ms < 60_000) return bilingual('刚刚', 'just now', lang);
  if (ms < HOUR) return Math.floor(ms / 60_000) + bilingual(' 分钟前', ' min ago', lang);
  if (ms < DAY) return Math.floor(ms / HOUR) + bilingual(' 小时前', ' hr ago', lang);
  const days = Math.floor(ms / DAY);
  return days + bilingual(' 天前', days === 1 ? ' day ago' : ' days ago', lang);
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
