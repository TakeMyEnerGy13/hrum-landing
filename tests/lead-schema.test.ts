import { describe, it, expect } from 'vitest';
import { normalizePhone, validateLead, detectSpam } from '../src/lead-schema.js';

describe('normalizePhone', () => {
  const cases: [string, string][] = [
    ['+79991234567', '+79991234567'],
    ['89991234567', '+79991234567'],
    ['79991234567', '+79991234567'],
    ['9991234567', '+79991234567'],
    ['+7 (999) 123-45-67', '+79991234567'],
    ['8 999 123 45 67', '+79991234567'],
    ['8-999-123-45-67', '+79991234567'],
    ['  +7(999)1234567  ', '+79991234567'],
  ];

  it.each(cases)('приводит %s к %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each(['123', '', 'абвгд', '+7999123456789012'])('отвергает %s', (input) => {
    expect(normalizePhone(input)).toBeNull();
  });
});

describe('validateLead', () => {
  it('принимает корректную заявку и возвращает нормализованный телефон', () => {
    const r = validateLead({ name: '  Артём  ', phone: '8 999 123-45-67' });
    expect(r).toEqual({ ok: true, value: { name: 'Артём', phone: '+79991234567' } });
  });

  it('вырезает управляющие символы из имени', () => {
    const r = validateLead({ name: 'Ар\u0007тём', phone: '+79991234567' });
    expect(r.ok && r.value.name).toBe('Артём');
  });

  it('не портит составные имена: пробелы и дефисы сохраняются', () => {
    const r = validateLead({ name: 'Анна-Мария Ли', phone: '+79991234567' });
    expect(r.ok && r.value.name).toBe('Анна-Мария Ли');
  });

  it('отвергает слишком короткое имя', () => {
    const r = validateLead({ name: 'А', phone: '+79991234567' });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.fields.name).toBeTruthy();
  });

  it('отвергает имя длиннее 60 символов', () => {
    const r = validateLead({ name: 'а'.repeat(61), phone: '+79991234567' });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.fields.name).toBeTruthy();
  });

  it('отвергает мусор в телефоне и объясняет поле', () => {
    const r = validateLead({ name: 'Артём', phone: 'позвони мне' });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.fields.phone).toBe('Похоже, номер неполный');
  });

  it('отвергает вход, который вообще не объект', () => {
    expect(validateLead(null).ok).toBe(false);
  });
});

describe('detectSpam', () => {
  it('ловит заполненный honeypot', () => {
    expect(detectSpam({ website: 'http://spam.example', elapsedMs: 5000 })).toBe(true);
  });

  it('игнорирует пустой honeypot', () => {
    expect(detectSpam({ website: '   ', elapsedMs: 5000 })).toBe(false);
  });

  it('ловит отправку быстрее 2 секунд', () => {
    expect(detectSpam({ elapsedMs: 900 })).toBe(true);
  });

  it('пропускает отправку через 3 секунды', () => {
    expect(detectSpam({ elapsedMs: 3000 })).toBe(false);
  });

  // Раньше сюда приходила абсолютная метка времени клиента, и её сравнивали
  // с часами сервера. У посетителя со спешащими часами разность уходила
  // в минус, заявка считалась спамом и молча пропадала.
  it('не зависит от расхождения часов клиента и сервера', () => {
    expect(detectSpam({ elapsedMs: 30_000 })).toBe(false);
  });

  it('отвергает заявку без длительности заполнения', () => {
    expect(detectSpam({})).toBe(true);
  });

  it('отвергает отрицательную и абсурдно большую длительность', () => {
    expect(detectSpam({ elapsedMs: -5000 })).toBe(true);
    expect(detectSpam({ elapsedMs: 25 * 60 * 60 * 1000 })).toBe(true);
  });
});
