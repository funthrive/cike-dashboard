import { authMessage } from "./ui-language.js";
import { randomUUID } from 'node:crypto';
import { config } from './config.js';
import { signSession } from './util.js';
import { requestAccess, getIdentity, roleFor, memberSees, canSeeAiUsage, signMemberPreview } from './members.js';

const SESSION_MS = 30 * 86_400_000;

// Keep an interrupted sign-in on a small, usable page. Never reflect the
// provider's message, authorization URL or a credential in the response.
function failPage(req, reply, baseUrl, kind, id) {
  const { lang, title, detail, retry, brand } = authMessage(req, kind, id);
  return reply.header('Cache-Control', 'private, no-store').header('Referrer-Policy', 'no-referrer')
    .type('text/html; charset=utf-8')
    .send(`<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#eef2f7"><title>${title} · ${brand}</title>
<style>
body{margin:0;display:grid;place-items:center;min-height:100vh;background:#eef2f7;color:#152c4d;font:15px/1.65 system-ui,sans-serif}
main{box-sizing:border-box;width:min(376px,100% - 32px);padding:30px;border:1px solid #dae3f0;border-radius:22px;background:#f9fbff;box-shadow:0 12px 42px #25426712}
svg{vertical-align:middle;margin-right:8px}h1{font-size:21px;margin:24px 0 6px}p{margin:0 0 24px;color:#4b607a}
a{display:block;text-align:center;padding:12px;text-decoration:none;color:white;background:#355f97;border-radius:12px}
@media(prefers-color-scheme:dark){body{background:#111924;color:#f0f3ff}main{background:#1b2635;border-color:#33435d}p{color:#c3d1e5}}
</style><main><b><svg aria-hidden="true" width="32" height="32" viewBox="0 0 34 34">
<rect width="34" height="34" rx="11" fill="#3f6391"/><path d="M6 19h5c2.5-11 10-11 12.5 0H28M8 23h9m4 0h4" fill="none" stroke="white" stroke-width="2.1" stroke-linecap="round"/>
<circle cx="23" cy="9" r="2.6" fill="#ffe592"/></svg>${brand}</b>
<h1>${title}</h1><p>${detail}</p><a href="${baseUrl.replace(/\/$/, '')}/auth/login">${retry}</a></main></html>`);
}

export async function registerAuth(app) {
  app.get('/auth/login', async (req, reply) => {
    if (config.authDisabled || !config.feishu.appId) return reply.redirect(config.baseUrl);
    const state = randomUUID();
    // 30 分钟：给"先去登录飞书账号再回来"的家人留足时间
    reply.setCookie('ads_state', state, {
      path: '/',
      secure: config.baseUrl.startsWith('https:'),
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 1800,
    });
    const url = new URL('https://accounts.feishu.cn/open-apis/authen/v1/authorize');
    url.searchParams.set('app_id', config.feishu.appId);
    url.searchParams.set('redirect_uri', `${config.baseUrl}/auth/callback`);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('state', state);
    return reply.redirect(url.toString());
  });

  app.get('/auth/callback', async (req, reply) => {
    const { code, state } = req.query ?? {};
    if (!code) {
      // 裸回调（聊天工具链接预览/旧收藏夹），直接引导重登
      return failPage(req, reply, config.baseUrl, 'incomplete');
    }
    if (!state || state !== req.cookies?.ads_state) {
      app.log.info({ hasCookie: !!req.cookies?.ads_state }, 'auth/state mismatch');
      // 带 code 说明刚从飞书回来，多半是会话过期（如先去登录了飞书账号）——自动重开一次流程；
      // ads_retry 标记防死循环：自动重试仍失败（浏览器禁 cookie 等）就停在人工页
      if (!req.cookies?.ads_retry) {
        reply.setCookie('ads_retry', '1', {
          path: '/',
          secure: config.baseUrl.startsWith('https:'),
          httpOnly: true,
          sameSite: 'lax',
          maxAge: 120,
        });
        return reply.redirect(`${config.baseUrl}/auth/login`);
      }
      return failPage(req, reply, config.baseUrl, 'lost');
    }
    const tokenRes = await fetch('https://open.feishu.cn/open-apis/authen/v2/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: config.feishu.appId,
        client_secret: config.feishu.appSecret,
        code,
        redirect_uri: `${config.baseUrl}/auth/callback`,
      }),
    });
    const tok = await tokenRes.json();
    const access = tok.access_token ?? tok.data?.access_token;
    if (!access) {
      // 只记类别与飞书错误码，不记任何凭证
      app.log.warn(
        {
          feishuError: tok.error,
          feishuCode: tok.code,
          feishuMsg: String(tok.msg ?? tok.error_description ?? '').slice(0, 120),
        },
        'auth/token exchange failed'
      );
      const stale = /invalid_grant|used once|expired/i.test(`${tok.error} ${tok.error_description ?? ''}`);
      return failPage(req, reply, config.baseUrl, stale ? 'expired' : 'provider');
    }
    let u = {};
    try {
      const uRes = await fetch('https://open.feishu.cn/open-apis/authen/v1/user_info', {
        headers: { authorization: `Bearer ${access}` },
      });
      const uj = await uRes.json();
      u = uj.data ?? {};
    } catch {
      return failPage(req, reply, config.baseUrl, 'identityOffline');
    }
    if (!u.open_id) {
      return failPage(req, reply, config.baseUrl, 'identityMissing');
    }
    const user = { openId: u.open_id, name: u.name, email: u.email };
    const role = roleFor(user);
    if (!role) {
      const requestId = requestAccess(user);
      reply.clearCookie('ads_state', { path: '/' });
      reply.clearCookie('ads_retry', { path: '/' });
      return failPage(req, reply, config.baseUrl, 'pending', requestId);
    }
    // 显示名优先用管理员设置的备注名（memberNames），其次才是飞书资料名
    user.name = config.memberNames[user.openId] || user.name;
    app.log.info({ role }, 'auth/login ok');
    reply.setCookie('ads_session', signSession({ user, role, iat: Date.now(), exp: Date.now() + SESSION_MS }), {
      path: '/',
      secure: config.baseUrl.startsWith('https:'),
      httpOnly: true,
      sameSite: 'lax',
      maxAge: SESSION_MS / 1000,
    });
    reply.clearCookie('ads_retry', { path: '/' });
    reply.clearCookie('ads_state', { path: '/' });
    return reply.redirect(config.baseUrl);
  });

  app.get('/auth/me', async (req, reply) => {
    reply.header('Cache-Control', 'no-store').header('Vary', 'Cookie');
    const p = getIdentity(req);
    return {
      user: p ? p.user : null,
      role: p?.role ?? null,
      authDisabled: config.authDisabled,
      previewMember: !!p?.previewMember,
      ...(p?.previewMemberName ? { previewMemberName: p.previewMemberName } : {}),
      canLive: memberSees(req, 'live'),
      canHistory: memberSees(req, 'history'),
      canAiUsage: canSeeAiUsage(req),
    };
  });

  // 管理员体验家人视角：会话真实降权为只读成员（再点 exit 或等 30 分钟自动退出）
  app.get('/auth/preview-member', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store').header('Referrer-Policy', 'no-referrer');
    const p = getIdentity(req);
    if (!p || p.role !== 'admin' || req.headers['sec-fetch-site'] === 'cross-site') {
      return failPage(req, reply, config.baseUrl, 'previewAdmin');
    }
    const member = req.query?.member;
    const cookie = member === undefined ? '1' : signMemberPreview(req, member);
    if (!cookie) {
      return failPage(req, reply, config.baseUrl, 'previewMissing');
    }
    reply.setCookie('ads_as_member', cookie, {
      path: '/',
      secure: config.baseUrl.startsWith('https:'),
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 1800,
    });
    return reply.redirect(config.baseUrl);
  });

  app.get('/auth/preview-member/exit', async (req, reply) => {
    reply.clearCookie('ads_as_member', { path: '/' });
    return reply.redirect(config.baseUrl);
  });

  app.get('/auth/logout', async (req, reply) => {
    reply.clearCookie('ads_session', { path: '/' });
    reply.clearCookie('ads_as_member', { path: '/' });
    return reply.redirect(config.baseUrl);
  });
}
