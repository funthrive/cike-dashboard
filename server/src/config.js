import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testing = !!process.env.NODE_TEST_CONTEXT;
const file = path.join(root, 'config.json');
const raw = testing ? {} : JSON.parse(readFileSync(file, 'utf8'));
const publicOrigin = testing ? null : new URL(raw.baseUrl ?? 'https://example.invalid');
const port = Number((testing ? 8787 : raw.port) ?? 8787);
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid port');
if (!testing && (typeof raw.sessionSecret !== 'string' || raw.sessionSecret.length < 32 ||
    !raw.feishu?.appId || !raw.feishu?.appSecret || !Array.isArray(raw.admins) || !raw.admins.length ||
    !raw.baseUrl || publicOrigin.protocol !== 'https:' || publicOrigin.username || publicOrigin.password ||
    publicOrigin.pathname !== '/' || publicOrigin.search || publicOrigin.hash)) {
  throw new Error('Set an HTTPS baseUrl, Feishu credentials, admins and a unique sessionSecret of 32+ characters.');
}
export const configPath = file;
export const config = {
  port,
  host: '127.0.0.1',
  baseUrl: testing ? 'http://127.0.0.1:' + port : publicOrigin.origin,
  authDisabled: false,
  admins: raw.admins ?? [],
  feishu: { appId: raw.feishu?.appId ?? '', appSecret: raw.feishu?.appSecret ?? '' },
  allowedUsers: raw.allowedUsers ?? [],
  memberNames: raw.memberNames ?? {},
  deviceKeys: raw.deviceKeys ?? {},
  sessionSecret: testing ? randomBytes(32).toString('hex') : raw.sessionSecret,
  dataFile: testing ? ':memory:' : path.resolve(root, raw.dataFile ?? 'data.db'),
};
