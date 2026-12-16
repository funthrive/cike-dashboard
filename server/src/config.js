import { readGuestShare } from './guest-share-policy.js';
import { startupMessage } from './ui-language.js';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testing = !!process.env.NODE_TEST_CONTEXT;
const file = path.join(root, 'config.json');
function readConfig() {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(startupMessage('missing'));
    }
    if (error instanceof SyntaxError) {
      throw new Error(startupMessage('malformed'));
    }
    throw error;
  }
}
const raw = testing ? {} : readConfig();
if (!testing && (typeof raw?.baseUrl !== 'string' || !URL.canParse(raw.baseUrl))) {
  throw new Error(startupMessage('base'));
}
const publicOrigin = testing ? null : new URL(raw.baseUrl);
const port = Number((testing ? 8787 : raw.port) ?? 8787);
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error(startupMessage('port'));
if (!testing && (typeof raw.sessionSecret !== 'string' || raw.sessionSecret.length < 32 ||
    !raw.feishu?.appId || !raw.feishu?.appSecret || !Array.isArray(raw.admins) || !raw.admins.length ||
    !raw.baseUrl || publicOrigin.protocol !== 'https:' || publicOrigin.username || publicOrigin.password ||
    publicOrigin.pathname !== '/' || publicOrigin.search || publicOrigin.hash)) {
  throw new Error(startupMessage('settings'));
}
export const configPath = file;
export const config = {
  guestShare: readGuestShare(raw.guestShare),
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
