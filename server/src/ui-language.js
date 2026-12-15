// A display preference, never an authentication, privacy, or time-zone input.
export function requestLanguage(req) {
  const choice = req.cookies?.cike_locale;
  if (choice === 'zh-CN' || choice === 'en') return choice;
  const entries = String(req.headers['accept-language'] ?? '').slice(0, 1024).split(',');
  let preferred = '', quality = 0;
  for (const entry of entries) {
    const [value, ...params] = entry.trim().split(';');
    if (!/^[a-z]{1,8}(?:-[a-z0-9]{1,8})*$/i.test(value)) continue;
    const qualityParam = params.find(param => /^\s*q\s*=/i.test(param));
    const q = qualityParam === undefined ? 1 : Number(qualityParam.split('=')[1]);
    if (q > quality && q <= 1) { preferred = value; quality = q; }
  }
  return /^zh(?:-|$)/i.test(preferred) ? 'zh-CN' : 'en';
}

const authMessages = {
  "incomplete": [
    "登录没完成",
    "Sign-in incomplete",
    "打开的链接不完整，点下面按钮重新登录即可。",
    "This link is incomplete. Use the button below to sign in again."
  ],
  "lost": [
    "登录没完成",
    "Sign-in incomplete",
    "登录过程停留太久，或中间换了应用打开。点下面按钮重来一次，这次会很快。",
    "Sign-in expired or was opened in a different app. Use the button below to try again."
  ],
  "expired": [
    "登录凭证过期了",
    "Sign-in expired",
    "授权页停留太久或被重复打开，凭证失效了。点下面按钮重来一次即可。",
    "The authorization expired or was used already. Use the button below to start again."
  ],
  "provider": [
    "飞书登录没有完成",
    "Feishu sign-in failed",
    "不知道哪里出了问题，点下面按钮再试一次；还是不行的话请告诉管理员。",
    "Try signing in again. If it still fails, contact the dashboard owner."
  ],
  "identityOffline": [
    "没能拿到你的飞书身份",
    "Could not verify your Feishu identity",
    "网络抖了一下，点下面按钮再试一次。",
    "The network was interrupted. Use the button below to try again."
  ],
  "identityMissing": [
    "没能拿到你的飞书身份",
    "Could not verify your Feishu identity",
    "请确认登录用的是你本人的飞书账号，再试一次。",
    "Make sure you are using your own Feishu account, then try again."
  ],
  "pending": [
    "等待主人确认",
    "Waiting for the owner to approve",
    "申请编号 {id}。请主人在 15 分钟内到「设置 · 家人」确认，通过后重新登录。",
    "Request {id}. Ask the owner to approve it in Settings → Family within 15 minutes, then sign in again."
  ],
  "previewAdmin": [
    "这是管理员的预览入口",
    "Preview is for admins",
    "请先用管理员账号登录，再打开这个链接。",
    "Sign in as an administrator, then open this link again."
  ],
  "previewMissing": [
    "这位家人目前不可预览",
    "This member cannot be previewed",
    "回到设置，重新选择已授权的家人。",
    "Return to Settings and choose a member who already has access."
  ]
};

const escapeText = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

export function authMessage(req, kind, id = '') {
  const lang = requestLanguage(req);
  const en = lang === 'en';
  const text = authMessages[kind];
  return {
    lang,
    title: text[en ? 1 : 0],
    detail: text[en ? 3 : 2].replace('{id}', () => escapeText(id)),
    retry: en ? 'Sign in again' : '重新登录',
    brand: en ? 'Cike' : '此刻',
  };
}

const startupMessages = {
  "missing": [
    "找不到 server/config.json。首次安装请在项目根目录运行 npm --prefix server run init-config。",
    "server/config.json is missing. For first-time setup, run npm --prefix server run init-config from the project root."
  ],
  "malformed": [
    "server/config.json 不是有效的 JSON，请检查双引号和逗号。请勿公开配置内容。",
    "server/config.json is not valid JSON. Check its quotes and commas. Do not share its contents."
  ],
  "base": [
    "请在 server/config.json 中填写完整的 HTTPS baseUrl，例如 https://moment.example.org。",
    "Set baseUrl to the complete HTTPS dashboard origin in server/config.json, for example https://moment.example.org."
  ],
  "port": [
    "端口无效，请填写 1024–65535 的整数。",
    "Invalid port. Use an integer from 1024 to 65535."
  ],
  "settings": [
    "请填写 HTTPS baseUrl、飞书凭据和管理员，并使用至少 32 字符的独立 sessionSecret。",
    "Set an HTTPS baseUrl, Feishu credentials, admins, and a unique sessionSecret of at least 32 characters."
  ],
  "initialized": [
    "已创建 server/config.json。请填写 baseUrl、feishu.appId、feishu.appSecret 和 admins，保留自动生成的 sessionSecret。",
    "Created server/config.json. Fill in baseUrl, feishu.appId, feishu.appSecret, and admins. Keep the generated sessionSecret."
  ],
  "exists": [
    "server/config.json 已存在，未覆盖。升级时请保留原配置。",
    "server/config.json already exists and was not overwritten. Keep your configuration when upgrading."
  ],
  "dist": [
    "web/dist 不存在，网页未托管（开发期请用 Vite 开发服务器）。",
    "web/dist is missing. Build the web app before hosting it, or use the Vite development server locally."
  ]
};

export function startupMessage(kind, choice = process.env.CIKE_LANGUAGE, primary = Intl.DateTimeFormat().resolvedOptions().locale) {
  const zh = choice === 'zh-CN' || (choice !== 'en' && /^zh(?:[-_]|$)/i.test(primary));
  return startupMessages[kind][zh ? 0 : 1];
}
