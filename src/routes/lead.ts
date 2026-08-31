import type { FastifyInstance } from 'fastify';
import { detectSpam, validateLead } from '../lead-schema.js';
import type { Store } from '../store.js';
import type { Mailer } from '../mailer.js';

export type LeadRouteDeps = {
  store: Store;
  mailer: Mailer;
  botUsername: string;
};

export function registerLeadRoute(app: FastifyInstance, deps: LeadRouteDeps): void {
  const link = (token: string) => `https://t.me/${deps.botUsername}?start=${token}`;

  // Лимит объявлен на самом маршруте, а не глобально: считать нужно заявки,
  // а не запросы к странице и картинкам.
  app.post(
    '/api/lead',
    { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } },
    async (request, reply) => {
      const body = (request.body ?? {}) as Record<string, unknown>;

      const spam = detectSpam({
        website: typeof body.website === 'string' ? body.website : undefined,
        elapsedMs: typeof body.elapsedMs === 'number' ? body.elapsedMs : undefined,
      });

      if (spam) {
        // Тихий отказ: бот получает правдоподобный ответ и не ищет обход,
        // но в базе ничего не появляется и письмо не уходит.
        return reply.send({ redirect: link('0000000000000000') });
      }

      const result = validateLead({ name: body.name, phone: body.phone });
      if (!result.ok) {
        return reply.code(400).send({ error: 'validation', fields: result.fields });
      }

      const lead = deps.store.insertLead({ ...result.value, ip: request.ip });

      // Письмо отправляется не дожидаясь ответа: посетителю незачем смотреть
      // на «Секунду…», пока тормозит чужой SMTP. Заявка уже в базе, сбой
      // подхватит очередь повторов.
      void deps.mailer.deliver(lead).catch((err) => {
        request.log.error({ err }, 'mail delivery threw');
      });

      return reply.send({ redirect: link(lead.token) });
    },
  );
}
