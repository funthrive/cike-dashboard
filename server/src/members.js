import { randomUUID } from 'node:crypto';
import { config } from './config.js';
import { getSettings, setSetting } from './db.js';
import { signSession, verifySession } from './util.js';

// Never change the original Feishu configuration on sign-in. A new visitor
// gets no session until the owner approves the request and they sign in again.
const pending = new Map();
const TTL = 15 * 60_000;
function prune() {
  for (const [key, item] of pending) if (item.expires <= Date.now()) pending.delete(key);
}

export function requestAccess(user) {
  prune();
  if (!pending.has(user.openId) && pending.size >= 32) pending.delete(pending.keys().next().value);
  pending.set(user.openId, {
    id: pending.get(user.openId)?.id ?? randomUUID(),
    name: String(user.name || '飞书用户').slice(0, 50),
    expires: Date.now() + TTL,
  });
  return pending.get(user.openId).id.slice(0, 6);
}

function memberRecord(id, list) {
  if (Object.hasOwn(list, id)) return list[id];
  if (config.allowedUsers.includes(id)) return { name: config.memberNames[id] || '' };
  return undefined;
}

function known(user) {
  const list = getSettings().member_access ?? {};
  for (const key of [user.openId, user.email]) {
    if (!key) continue;
    const record = memberRecord(key, list);
    if (record !== undefined) return record;
  }
  return null;
}

function approvedPreviewRecord(id) {
  if (typeof id !== 'string' || !id.length || id.length > 256 || config.admins.includes(id)) return null;
  const record = memberRecord(id, getSettings().member_access ?? {});
  return record && typeof record === 'object' && !Array.isArray(record) ? record : null;
}

const PREVIEW_TTL = 30 * 60_000;
export function signMemberPreview(req, id) {
  const session = verifySession(req.cookies?.ads_session);
  const record = approvedPreviewRecord(id);
  if (!session?.user?.openId || !record) return null;
  return signSession({
    kind: 'member-preview',
    owner: session.user.openId,
    loginAt: session.iat ?? 0,
    member: id,
    memberSince: record.since ?? 0,
    exp: Date.now() + PREVIEW_TTL,
  });
}

export function roleFor(user) {
  if (!user?.openId) return null;
  if (config.admins.includes(user.openId)) return 'admin';
  return known(user) ? 'member' : null;
}

export function getIdentity(req) {
  if (config.authDisabled) return { user: { name: 'dev', openId: 'dev' }, role: 'admin' };
  const session = verifySession(req.cookies?.ads_session);
  if (!session?.user) return null;
  const role = roleFor(session.user);
  if (!role || (session.role && session.role !== role)) return null;
  if (role === 'member' && (session.iat ?? 0) < (known(session.user)?.since ?? 0)) return null;
  const preview = role === 'admin' ? req.cookies?.ads_as_member : undefined;
  if (!preview) return { user: session.user, role };
  // Preserve the generic legacy preview without inferring that any member
  // has AI sharing. Treat malformed and revoked exact selections as read-only
  // with no data permissions, not as an implicit return to owner privileges.
  const identity = { user: session.user, role: 'member', previewMember: true };
  if (preview === '1') return identity;
  const selection = verifySession(preview);
  const chosen = selection?.kind === 'member-preview' && selection.owner === session.user.openId &&
    selection.loginAt === (session.iat ?? 0) ? approvedPreviewRecord(selection.member) : null;
  if (!chosen || (chosen.since ?? 0) !== selection.memberSince) return { ...identity, previewBlocked: true };
  return {
    ...identity,
    previewAccess: chosen,
    previewMemberName: typeof chosen.name === 'string' && chosen.name.trim()
      ? chosen.name.trim().slice(0, 50) : '指定家人',
  };
}

export const getUser = (req) => getIdentity(req)?.user ?? null;
export const getRole = (req) => getIdentity(req)?.role ?? null;

// This permission is per member and does not follow live/history defaults.
export function canSeeAiUsage(req) {
  const identity = getIdentity(req);
  return identity?.role === 'admin' ||
    (identity?.role === 'member' &&
      (identity.previewMember ? identity.previewAccess : known(identity.user))?.aiUsage === true);
}

export function setMemberAiUsage(id, enabled) {
  if (typeof id !== 'string' || typeof enabled !== 'boolean') return false;
  const list = getSettings().member_access ?? {};
  if (config.admins.includes(id) || list[id] === null ||
      (!Object.hasOwn(list, id) && !config.allowedUsers.includes(id))) return false;
  const existing = Object.hasOwn(list, id) ? list[id] : { name: config.memberNames[id] || '' };
  setSetting('member_access', { ...list, [id]: { ...existing, aiUsage: enabled } });
  return true;
}

export function memberSees(req, what) {
  const identity = getIdentity(req);
  if (identity?.role === 'admin') return true;
  if (identity?.role !== 'member' || identity.previewBlocked) return false;
  const settings = getSettings();
  return what === 'live' ? !!settings.member_see_live : !!settings.member_see_history;
}

export function listMembers() {
  prune();
  const list = getSettings().member_access ?? {};
  const members = [];
  for (const openId of new Set([...config.allowedUsers, ...Object.keys(list)])) {
    if (config.admins.includes(openId) || list[openId] === null) continue;
    members.push({
      openId,
      name: list[openId]?.name || config.memberNames[openId] || '',
      role: 'member',
      aiUsage: list[openId]?.aiUsage === true,
    });
  }
  return { members, pending: [...pending].map(([openId, item]) => ({ ...item, suffix: openId.slice(-5) })) };
}

export function decideAccess(id, action) {
  prune();
  const list = getSettings().member_access ?? {};
  if (action === 'revoke') {
    if (!listMembers().members.some((m) => m.openId === id)) return false;
    setSetting('member_access', { ...list, [id]: null });
    return true;
  }
  if (action !== 'approve' && action !== 'reject') return false;
  for (const [openId, item] of pending) {
    if (item.id !== id) continue;
    if (action === 'approve') {
      setSetting('member_access', { ...list, [openId]: { name: item.name, since: Date.now() } });
    }
    pending.delete(openId);
    return true;
  }
  return false;
}
