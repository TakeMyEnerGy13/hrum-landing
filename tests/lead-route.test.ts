import { describe, it, expect, beforeEach, vi } from 'vitest';
import { buildServer } from '../src/server.js';
import { createStore, type Store } from '../src/store.js';
import type { Mailer } from '../src/mailer.js';

let store: Store;
let deliver: ReturnType<typeof vi.fn>;

async function app() {
  const mailer = { deliver, retryPending: vi.fn() } as unknown as Mailer;
  return buildServer({ store, mailer, botUsername: 'hrum_pet_bot' });
}

beforeEach(() => {
  store = createStore(':memory:');
  deliver = vi.fn().mockResolvedValue('sent');
});

describe('POST /api/lead', () => {
  it('принимает заявку и возвращает deep-link в бота', async () => {
    const server = await app();
    const res = await server.inject({
      method: 'POST',
      url: '/api/lead',
      payload: { name: 'Артём', phone: '8 999 123-45-67', elapsedMs: 5000 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().redirect).toMatch(/^https:\/\/t\.me\/hrum_pet_bot\?start=.{16}$/);
    await server.close();
  });

  it('сохраняет заявку с нормализованным телефоном', async () => {
    const server = await app();
    const res = await server.inject({
      method: 'POST',
      url: '/api/lead',
      payload: { name: 'Артём', phone: '8 999 123-45-67', elapsedMs: 5000 },
    });

    const token = new URL(res.json().redirect).searchParams.get('start')!;
    expect(store.findByToken(token)!.phone).toBe('+79991234567');
    await server.close();
  });

  it('вызывает отправку письма', async () => {
    const server = await app();
    await server.inject({
      method: 'POST',
      url: '/api/lead',
      payload: { name: 'Артём', phone: '+79991234567', elapsedMs: 5000 },
    });

    expect(deliver).toHaveBeenCalledOnce();
    await server.close();
  });

  it('отвечает 200 даже если письмо не ушло', async () => {
    deliver.mockRejectedValue(new Error('smtp down'));
    const server = await app();
    const res = await server.inject({
      method: 'POST',
      url: '/api/lead',
      payload: { name: 'Артём', phone: '+79991234567', elapsedMs: 5000 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().redirect).toBeTruthy();
    await server.close();
  });

  it('возвращает 400 и поля с ошибками на мусорный телефон', async () => {
    const server = await app();
    const res = await server.inject({
      method: 'POST',
      url: '/api/lead',
      payload: { name: 'Артём', phone: 'позвони мне', elapsedMs: 5000 },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      error: 'validation',
      fields: { phone: 'Похоже, номер неполный' },
    });
    await server.close();
  });

  it('honeypot: отвечает 200, но ничего не пишет и не шлёт', async () => {
    const server = await app();
    const res = await server.inject({
      method: 'POST',
      url: '/api/lead',
      payload: { name: 'Бот', phone: '+79991234567', website: 'http://spam', elapsedMs: 5000 },
    });

    expect(res.statusCode).toBe(200);
    expect(deliver).not.toHaveBeenCalled();
    expect(store.pendingMail(5)).toHaveLength(0);
    await server.close();
  });

  it('time-trap: отправка быстрее 2 секунд не создаёт заявку', async () => {
    const server = await app();
    const res = await server.inject({
      method: 'POST',
      url: '/api/lead',
      payload: { name: 'Бот', phone: '+79991234567', elapsedMs: 500 },
    });

    expect(res.statusCode).toBe(200);
    expect(deliver).not.toHaveBeenCalled();
    await server.close();
  });

  it('отдаёт 429 после шестой заявки с одного адреса', async () => {
    const server = await app();

    for (let i = 0; i < 5; i++) {
      const ok = await server.inject({
        method: 'POST',
        url: '/api/lead',
        payload: { name: `Гость ${i}`, phone: '+79991234567', elapsedMs: 5000 },
      });
      expect(ok.statusCode).toBe(200);
    }

    const blocked = await server.inject({
      method: 'POST',
      url: '/api/lead',
      payload: { name: 'Шестой', phone: '+79991234567', elapsedMs: 5000 },
    });

    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toEqual({ error: 'rate_limit' });
    await server.close();
  });

  it('обычные GET-запросы не расходуют лимит заявок', async () => {
    const server = await app();

    // Страница тянет html, css, js и шесть картинок — это уже больше пяти
    // запросов. Если лимит глобальный, посетитель получит 429 ещё до формы.
    for (let i = 0; i < 12; i++) {
      const page = await server.inject({ method: 'GET', url: '/healthz' });
      expect(page.statusCode).toBe(200);
    }

    const lead = await server.inject({
      method: 'POST',
      url: '/api/lead',
      payload: { name: 'Артём', phone: '+79991234567', elapsedMs: 5000 },
    });

    expect(lead.statusCode).toBe(200);
    await server.close();
  });

  it('healthz отвечает и показывает число недоставленных писем', async () => {
    const server = await app();
    const res = await server.inject({ method: 'GET', url: '/healthz' });
    expect(res.json()).toEqual({ ok: true, undelivered: 0 });
    await server.close();
  });

  it('прямой POST без длительности заполнения не создаёт заявку', async () => {
    // Скрипт, бьющий мимо формы, не присылает elapsedMs. Раньше это было
    // fail-open: проверка тихо пропускалась и заявка проходила.
    const server = await app();
    const res = await server.inject({
      method: 'POST',
      url: '/api/lead',
      payload: { name: 'Скрипт', phone: '+79991234567' },
    });

    expect(res.statusCode).toBe(200);
    expect(deliver).not.toHaveBeenCalled();
    expect(store.countUndelivered()).toBe(0);
    await server.close();
  });

  it('не ждёт отправки письма перед ответом посетителю', async () => {
    // Пока письмо уходило синхронно, зависший SMTP держал посетителя
    // на экране «Секунду…» и мог лишить его редиректа в бота.
    let release: () => void = () => {};
    deliver.mockImplementation(() => new Promise((r) => { release = () => r('sent'); }));

    const server = await app();
    const res = await server.inject({
      method: 'POST',
      url: '/api/lead',
      payload: { name: 'Артём', phone: '+79991234567', elapsedMs: 5000 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().redirect).toBeTruthy();
    release();
    await server.close();
  });
});
