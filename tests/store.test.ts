import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createStore, type Store } from '../src/store.js';

let store: Store;

beforeEach(() => {
  store = createStore(':memory:');
});

afterEach(() => {
  store.close();
});

describe('store', () => {
  it('сохраняет заявку и выдаёт токен длиной 16', () => {
    const lead = store.insertLead({ name: 'Артём', phone: '+79991234567' });
    expect(lead.id).toBeGreaterThan(0);
    expect(lead.token).toHaveLength(16);
    expect(lead.mail_status).toBe('pending');
    expect(lead.mail_attempts).toBe(0);
    expect(lead.claimed_at).toBeNull();
  });

  it('выдаёт разные токены разным заявкам', () => {
    const a = store.insertLead({ name: 'Артём', phone: '+79991234567' });
    const b = store.insertLead({ name: 'Мария', phone: '+79991234568' });
    expect(a.token).not.toBe(b.token);
  });

  it('находит заявку по токену', () => {
    const lead = store.insertLead({ name: 'Артём', phone: '+79991234567' });
    expect(store.findByToken(lead.token)?.name).toBe('Артём');
  });

  it('возвращает undefined на неизвестный токен', () => {
    expect(store.findByToken('nope')).toBeUndefined();
  });

  it('помечает заявку забранной, второй раз возвращает false', () => {
    const lead = store.insertLead({ name: 'Артём', phone: '+79991234567' });
    expect(store.markClaimed(lead.token, 777)).toBe(true);

    const after = store.findByToken(lead.token)!;
    expect(after.tg_user_id).toBe(777);
    expect(after.claimed_at).not.toBeNull();

    expect(store.markClaimed(lead.token, 777)).toBe(false);
  });

  it('обновляет статус письма', () => {
    const lead = store.insertLead({ name: 'Артём', phone: '+79991234567' });
    store.setMailStatus(lead.id, 'sent', 1);
    expect(store.findByToken(lead.token)!.mail_status).toBe('sent');
  });

  it('отдаёт только pending-заявки, не исчерпавшие попытки', () => {
    const a = store.insertLead({ name: 'A', phone: '+79991234561' });
    const b = store.insertLead({ name: 'B', phone: '+79991234562' });
    store.insertLead({ name: 'C', phone: '+79991234563' });

    store.setMailStatus(a.id, 'sent', 1);
    store.setMailStatus(b.id, 'pending', 5);

    expect(store.pendingMail(5).map((l) => l.name)).toEqual(['C']);
  });

  it('сохраняет ip, если он передан', () => {
    const lead = store.insertLead({ name: 'Артём', phone: '+79991234567', ip: '10.0.0.1' });
    expect(store.findByToken(lead.token)!.ip).toBe('10.0.0.1');
  });
});
