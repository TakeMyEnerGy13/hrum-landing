import { describe, it, expect, beforeEach } from 'vitest';
import { createStore, type Store } from '../src/store.js';
import { resolveStart, HATCH_STEPS } from '../src/bot.js';

let store: Store;
const siteUrl = 'https://hrum.duckdns.org';

beforeEach(() => {
  store = createStore(':memory:');
});

describe('resolveStart', () => {
  it('валидный токен: приветствие по имени, заявка помечается забранной', () => {
    const lead = store.insertLead({ name: 'Артём', phone: '+79991234567' });
    const out = resolveStart({ store, siteUrl }, lead.token, 777);

    expect(out.kind).toBe('welcome');
    expect(out.text).toContain('Артём');

    const row = store.findByToken(lead.token)!;
    expect(row.tg_user_id).toBe(777);
    expect(row.claimed_at).not.toBeNull();
  });

  it('повторный старт по тому же токену: узнаёт, но не дублирует', () => {
    const lead = store.insertLead({ name: 'Артём', phone: '+79991234567' });
    resolveStart({ store, siteUrl }, lead.token, 777);
    const second = resolveStart({ store, siteUrl }, lead.token, 777);

    expect(second.kind).toBe('known');
    expect(second.text).toContain('Артём');
  });

  it('без токена: общее приветствие со ссылкой на сайт', () => {
    const out = resolveStart({ store, siteUrl }, undefined, 777);
    expect(out.kind).toBe('anon');
    expect(out.text).toContain(siteUrl);
  });

  it('невалидный токен неотличим от отсутствующего', () => {
    const bad = resolveStart({ store, siteUrl }, 'definitelyNotAToken', 777);
    const none = resolveStart({ store, siteUrl }, undefined, 777);
    expect(bad).toEqual(none);
  });

  it('анимация вылупления состоит из трёх кадров', () => {
    expect(HATCH_STEPS).toHaveLength(3);
    expect(HATCH_STEPS[0]).toContain('🥚');
  });
});
