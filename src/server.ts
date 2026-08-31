import Fastify, { type FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { registerLeadRoute } from './routes/lead.js';
import type { Store } from './store.js';
import type { Mailer } from './mailer.js';

const RATE_LIMIT_CODE = 'HRUM_RATE_LIMIT';

export type ServerDeps = {
  store: Store;
  mailer: Mailer;
  botUsername: string;
  publicDir?: string;
  trustProxy?: string | boolean;
};

export async function buildServer(deps: ServerDeps): Promise<FastifyInstance> {
  // trustProxy: true заставляло Fastify верить любому X-Forwarded-For, а через
  // него подставлять произвольный request.ip — лимит заявок обходился одной
  // строкой заголовка. Доверяем только своему прокси на петле.
  const app = Fastify({
    logger: false,
    trustProxy: deps.trustProxy ?? '127.0.0.1',
  });

  // Плагин бросает то, что вернёт errorResponseBuilder, а Fastify берёт код
  // ответа из statusCode брошенного объекта. Обычный литерал его не несёт и
  // превращается в 500, поэтому здесь именно Error с меткой для обработчика.
  await app.register(rateLimit, {
    // global: false — иначе лимит съедается загрузкой самой страницы:
    // html, css, js и шесть картинок персонажа это уже больше пяти запросов,
    // и посетитель получал бы 429 ещё до того, как дошёл до формы.
    global: false,
    errorResponseBuilder: (_request, context) => {
      const err = new Error('rate_limit') as Error & { statusCode: number; code: string };
      err.statusCode = context.statusCode;
      err.code = RATE_LIMIT_CODE;
      return err;
    },
  });

  app.setErrorHandler((err, _request, reply) => {
    if ((err as { code?: string }).code === RATE_LIMIT_CODE) {
      return reply.code(429).send({ error: 'rate_limit' });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    return reply.code(status).send({ error: status >= 500 ? 'server_error' : 'bad_request' });
  });

  if (deps.publicDir && existsSync(deps.publicDir)) {
    await app.register(fastifyStatic, { root: deps.publicDir, prefix: '/' });
  }

  registerLeadRoute(app, deps);

  // undelivered виден снаружи: молчащая почта перестаёт быть незаметной.
  app.get('/healthz', async () => ({
    ok: true,
    undelivered: deps.store.countUndelivered(),
  }));

  return app;
}
