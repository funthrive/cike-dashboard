import { registerGuestShare } from './guest-share.js';
import { startupMessage } from './ui-language.js';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { registerAuth } from './auth.js';
import { registerIngest } from './ingest.js';
import { registerApi } from './api.js';
import { registerHealth } from './health.js';
import { registerAiPlatforms } from './ai-platforms.js';

const app = Fastify({ logger: true, disableRequestLogging: true, trustProxy: false, bodyLimit: 2 * 1024 * 1024 });

app.addHook('onRequest', async (req, reply) => {
  if (req.url.startsWith('/api/') || req.url.startsWith('/auth/'))
    reply.header('Cache-Control', 'private, no-store');
  reply.header('Referrer-Policy', 'same-origin');
});
app.addHook('onError', async (req, reply, err) => {
  if (!err.statusCode || err.statusCode >= 500) {
    req.log.error({ route: req.routeOptions.url, code: err.code, type: err.name }, 'request failed');
  }
});
await app.register(cookie);
await app.register(registerAuth);
await app.register(registerGuestShare);
await app.register(registerIngest);
await app.register(registerApi);
await app.register(registerHealth);
await app.register(registerAiPlatforms);

const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
if (existsSync(webDist)) {
  await app.register(fastifyStatic, {
    root: webDist,
    preCompressed: true,
    cacheControl: false,
    setHeaders(reply, filePath) {
      // Vite 的 assets 文件名自带内容哈希，可永久缓存；HTML 必须每次校验，才能及时拿到新哈希。
      const isHashedAsset = filePath.includes(`${path.sep}assets${path.sep}`);
      if (isHashedAsset) reply.header('Vary', 'Accept-Encoding');
      reply.header('Cache-Control', isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
  // 只有真实存在的页面路由才回落到 index.html；旧资源、乱敲的路径一律 404
  const SPA_ROUTES = new Set(['/', '/history', '/settings', '/ai']);
  app.setNotFoundHandler((req, reply) => {
    const pathOnly = (req.url ?? '/').split('?')[0].replace(/\/+$/, '') || '/';
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      !req.url.startsWith('/api') &&
      !req.url.startsWith('/auth') &&
      SPA_ROUTES.has(pathOnly)
    ) {
      return reply.sendFile('index.html');
    }
    reply.code(404).send({ error: 'not found' });
  });
} else {
  app.log.warn(startupMessage('dist'));
}

// Personal archive: retain all historical records. No periodic pruning.
await app.listen({ port: config.port, host: config.host });
app.log.info(`activity-dashboard server on :${config.port}`);
