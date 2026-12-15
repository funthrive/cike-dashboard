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
  console.log('已创建 server/config.json。请填写 baseUrl、feishu.appId、feishu.appSecret 和 admins，保留自动生成的 sessionSecret。');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.error('server/config.json 已存在，未覆盖。升级时请保留原配置。');
  process.exitCode = 1;
}
