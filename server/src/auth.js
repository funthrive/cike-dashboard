import { randomUUID } from 'node:crypto';
import { config } from './config.js';
import { signSession } from './util.js';
import { requestAccess, getIdentity, roleFor, memberSees, canSeeAiUsage, signMemberPreview } from './members.js';

const SESSION_MS = 30 * 86_400_000;

// C 端失败页：说人话 + 一个大按钮重来；不泄露任何技术细节
function failPage(reply, baseUrl, title, detail) {
  return reply.code(200).type('text/html; charset=utf-8')
    .send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#f6f7f6;margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh">
<div style="background:#fff;border-radius:16px;padding:32px 24px;max-width:340px;text-align:center;box-shadow:0 2px 12px rgba(0,0,0,.06)">
  <div style="font-size:40px">🌿</div>
  <h2 style="margin:12px 0 8px;font-size:19px">${title}</h2>
  <p style="margin:0 0 24px;color:#667;font-size:14px;line-height:1.6">${detail}</p>
  <a href="${baseUrl}/auth/login" style="display:block;background:#337049;color:#fff;text-decoration:none;border-radius:10px;padding:13px 0;font-size:16px">重新登录</a>
</div>`);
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
      return failPage(reply, config.baseUrl, '登录没完成', '打开的链接不完整，点下面按钮重新登录即可。');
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
      return failPage(
        reply,
        config.baseUrl,
        '登录没完成',
        '登录过程停留太久，或中间换了应用打开。点下面按钮重来一次，这次会很快。'
      );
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
      return failPage(
        reply,
        config.baseUrl,
        stale ? '登录凭证过期了' : '飞书登录没有完成',
        stale
          ? '授权页停留太久或被重复打开，凭证失效了。点下面按钮重来一次即可。'
          : '不知道哪里出了问题，点下面按钮再试一次；还是不行的话请告诉管理员。'
      );
    }
    let u = {};
    try {
      const uRes = await fetch('https://open.feishu.cn/open-apis/authen/v1/user_info', {
        headers: { authorization: `Bearer ${access}` },
      });
      const uj = await uRes.json();
      u = uj.data ?? {};
    } catch {
      return failPage(reply, config.baseUrl, '没能拿到你的飞书身份', '网络抖了一下，点下面按钮再试一次。');
    }
    if (!u.open_id) {
      return failPage(
        reply,
        config.baseUrl,
        '没能拿到你的飞书身份',
        '请确认登录用的是你本人的飞书账号，再试一次。'
      );
    }
    const user = { openId: u.open_id, name: u.name, email: u.email };
    const role = roleFor(user);
    if (!role) {
      const requestId = requestAccess(user);
      reply.clearCookie('ads_state', { path: '/' });
      reply.clearCookie('ads_retry', { path: '/' });
      return failPage(
        reply,
        config.baseUrl,
        '等待主人确认',
        `申请编号 ${requestId}。请主人在 15 分钟内到「设置 · 家人」确认，通过后重新登录。`
      );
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
      return failPage(reply, config.baseUrl, '这是管理员的预览入口', '请先用管理员账号登录，再打开这个链接。');
    }
    const member = req.query?.member;
    const cookie = member === undefined ? '1' : signMemberPreview(req, member);
    if (!cookie) {
      return failPage(reply, config.baseUrl, '这位家人目前不可预览', '回到设置，重新选择已授权的家人。');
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
