import { describe, it, expect, beforeEach } from 'vitest';
import { createStore, type Store } from '../src/store.js';
import { resolveStart, HATCH_STEPS } from '../src/bot.js';

let store: Store;
const siteUrl = 'https://hrum.duckdns.org';

beforeEach(() => {
  store = createStore(':memory:');
});

describe('resolveStart', () => {
  it('валидный токен: приветствие по имени, заявка забирается только после доставки', () => {
    const lead = store.insertLead({ name: 'Артём', phone: '+79991234567' });
    const out = resolveStart({ store, siteUrl }, lead.token, 777);

    expect(out.kind).toBe('welcome');
    expect(out.text).toContain('Артём');

    // До подтверждения доставки заявка ещё не забрана.
    expect(store.findByToken(lead.token)!.claimed_at).toBeNull();

    out.commit();

    const row = store.findByToken(lead.token)!;
    expect(row.tg_user_id).toBe(777);
    expect(row.claimed_at).not.toBeNull();
  });

  it('если доставка сорвалась, повторный /start снова здоровается как в первый раз', () => {
    // Раньше заявка помечалась забранной до отправки: сбой Telegram посреди
    // анимации навсегда лишал человека приветствия.
    const lead = store.insertLead({ name: 'Артём', phone: '+79991234567' });
    resolveStart({ store, siteUrl }, lead.token, 777); // commit не вызван — доставка упала

    const second = resolveStart({ store, siteUrl }, lead.token, 777);
    expect(second.kind).toBe('welcome');
    expect(second.text).toContain('Спасибо за регистрацию');
  });

  it('повторный старт после успешной доставки: узнаёт и повторяет благодарность', () => {
    const lead = store.insertLead({ name: 'Артём', phone: '+79991234567' });
    resolveStart({ store, siteUrl }, lead.token, 777).commit();

    const second = resolveStart({ store, siteUrl }, lead.token, 777);
    expect(second.kind).toBe('known');
    expect(second.text).toContain('Артём');
    expect(second.text).toContain('Спасибо за регистрацию');
  });

  it('без токена: общее приветствие со ссылкой на сайт', () => {
    const out = resolveStart({ store, siteUrl }, undefined, 777);
    expect(out.kind).toBe('anon');
    expect(out.text).toContain(siteUrl);
  });

  it('невалидный токен неотличим от отсутствующего', () => {
    const bad = resolveStart({ store, siteUrl }, 'definitelyNotAToken', 777);
    const none = resolveStart({ store, siteUrl }, undefined, 777);
    expect({ kind: bad.kind, text: bad.text }).toEqual({ kind: none.kind, text: none.text });
  });

  it('анимация вылупления состоит из трёх кадров', () => {
    expect(HATCH_STEPS).toHaveLength(3);
    expect(HATCH_STEPS[0]).toContain('🥚');
  });
});
