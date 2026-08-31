import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createStore, type Store } from '../src/store.js';
import { createMailer, type Transport } from '../src/mailer.js';

let store: Store;

function makeMailer(transport: Transport, maxAttempts = 5) {
  return createMailer({
    transport,
    store,
    siteUrl: 'https://hrum.duckdns.org',
    authorName: 'Иванов Иван Иванович',
    mailTo: 'superhumansmm@yandex.ru',
    mailFrom: 'me@yandex.ru',
    maxAttempts,
  });
}

beforeEach(() => {
  store = createStore(':memory:');
});

describe('mailer', () => {
  it('отправляет письмо на адрес из конфига и ставит статус sent', async () => {
    const sendMail = vi.fn().mockResolvedValue({});
    const mailer = makeMailer({ sendMail });
    const lead = store.insertLead({ name: 'Артём', phone: '+79991234567' });

    expect(await mailer.deliver(lead)).toBe('sent');
    expect(sendMail).toHaveBeenCalledOnce();
    expect(sendMail.mock.calls[0][0].to).toBe('superhumansmm@yandex.ru');
    expect(sendMail.mock.calls[0][0].text).toContain('Автор: Иванов Иван Иванович');
    expect(store.findByToken(lead.token)!.mail_status).toBe('sent');
  });

  it('при сбое оставляет pending и увеличивает счётчик попыток', async () => {
    const mailer = makeMailer({ sendMail: vi.fn().mockRejectedValue(new Error('smtp down')) });
    const lead = store.insertLead({ name: 'Артём', phone: '+79991234567' });

    expect(await mailer.deliver(lead)).toBe('pending');

    const row = store.findByToken(lead.token)!;
    expect(row.mail_status).toBe('pending');
    expect(row.mail_attempts).toBe(1);
  });

  it('после исчерпания попыток помечает failed', async () => {
    const mailer = makeMailer({ sendMail: vi.fn().mockRejectedValue(new Error('nope')) }, 2);
    const lead = store.insertLead({ name: 'Артём', phone: '+79991234567' });

    await mailer.deliver(lead);
    const second = store.findByToken(lead.token)!;

    expect(await mailer.deliver(second)).toBe('failed');
    expect(store.findByToken(lead.token)!.mail_status).toBe('failed');
  });

  it('retryPending добирает висящие заявки', async () => {
    const sendMail = vi.fn().mockResolvedValue({});
    const mailer = makeMailer({ sendMail });
    store.insertLead({ name: 'A', phone: '+79991234561' });
    store.insertLead({ name: 'B', phone: '+79991234562' });

    await mailer.retryPending();

    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(store.pendingMail(5)).toHaveLength(0);
  });

  it('retryPending не роняет процесс, если транспорт бросает', async () => {
    const mailer = makeMailer({ sendMail: vi.fn().mockRejectedValue(new Error('down')) });
    store.insertLead({ name: 'A', phone: '+79991234561' });

    await expect(mailer.retryPending()).resolves.toBeUndefined();
  });
});
