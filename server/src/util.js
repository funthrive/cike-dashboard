import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';

export { randomUUID };

export function signSession(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', config.sessionSecret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySession(token) {
  if (!token || typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expect = createHmac('sha256', config.sessionSecret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}

export function stealthActive(settings, now = new Date()) {
  if (settings.stealth) return true;
  const sch = settings.stealth_schedule;
  if (!sch?.start || !sch?.end) return false;
  // The settings UI defines schedules in Beijing time (UTC+08:00), not host time.
  const beijing = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const cur = beijing.getUTCHours() * 60 + beijing.getUTCMinutes();
  const [sh, sm] = String(sch.start).split(':').map(Number);
  const [eh, em] = String(sch.end).split(':').map(Number);
  const start = sh * 60 + sm;
  const end = eh * 60 + em;
  if (Number.isNaN(start) || Number.isNaN(end)) return false;
  return start <= end ? cur >= start && cur < end : cur >= start || cur < end;
}

export function isBlacklisted(settings, app) {
  if (!app) return false;
  const a = String(app).toLowerCase();
  return (settings.blacklist ?? []).some((b) => String(b).toLowerCase() === a);
}
