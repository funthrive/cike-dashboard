import { startupMessage } from './src/ui-language.js';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const file = new URL('./config.json', import.meta.url);
const config = {
  port: 8787,
  baseUrl: '',
  sessionSecret: randomBytes(32).toString('hex'),
  feishu: { appId: '', appSecret: '' },
  admins: [],
  dataFile: 'data.db',
  deviceKeys: {},
};

try {
  writeFileSync(file, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(startupMessage('initialized'));
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.error(startupMessage('exists'));
  process.exitCode = 1;
}
