import { describe, it, expect } from 'vitest';
import { renderLeadEmail, formatPhoneHuman } from '../src/mail.js';

const input = {
  name: 'Артём',
  phone: '+79991234567',
  createdAt: new Date('2026-08-31T11:22:00Z'),
  siteUrl: 'https://hrum.duckdns.org',
  authorName: 'Иванов Иван Иванович',
};

describe('formatPhoneHuman', () => {
  it('форматирует нормализованный номер', () => {
    expect(formatPhoneHuman('+79991234567')).toBe('+7 999 123-45-67');
  });

  it('возвращает вход как есть, если формат неожиданный', () => {
    expect(formatPhoneHuman('12345')).toBe('12345');
  });
});

describe('renderLeadEmail', () => {
  it('кладёт имя и телефон в тему письма', () => {
    const { subject } = renderLeadEmail(input);
    expect(subject).toContain('Новая заявка');
    expect(subject).toContain('Артём');
    expect(subject).toContain('+79991234567');
  });

  it('содержит обязательную строку со ссылкой на сайт', () => {
    expect(renderLeadEmail(input).text)
      .toContain('Новая заявка с сайта https://hrum.duckdns.org');
  });

  it('содержит обязательную строку с автором', () => {
    expect(renderLeadEmail(input).text).toContain('Автор: Иванов Иван Иванович');
  });

  it('содержит данные заявки', () => {
    const { text } = renderLeadEmail(input);
    expect(text).toContain('Артём');
    expect(text).toContain('+7 999 123-45-67');
  });

  it('печатает время в московской зоне', () => {
    expect(renderLeadEmail(input).text).toContain('14:22');
  });

  it('html-версия содержит те же обязательные строки и экранирует разметку', () => {
    const { html } = renderLeadEmail({ ...input, name: '<b>Артём</b>' });
    expect(html).toContain('https://hrum.duckdns.org');
    expect(html).toContain('Иванов Иван Иванович');
    expect(html).toContain('&lt;b&gt;');
    expect(html).not.toContain('<b>Артём</b>');
  });

  it('не даёт подставить перевод строки в тему письма', () => {
    const { subject } = renderLeadEmail({ ...input, name: 'Артём\nBcc: leak@evil.example' });
    expect(subject).not.toContain('\n');
    expect(subject).not.toContain('\r');
  });
});
