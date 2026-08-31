import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/config.js';

const valid = {
  PORT: '3000',
  SITE_URL: 'https://hrum.duckdns.org',
  AUTHOR_NAME: 'Иванов Иван Иванович',
  BOT_TOKEN: '123:abc',
  BOT_USERNAME: 'hrum_pet_bot',
  SMTP_USER: 'me@yandex.ru',
  SMTP_PASS: 'secret',
  MAIL_TO: 'superhumansmm@yandex.ru',
};

describe('loadConfig', () => {
  it('парсит валидное окружение и приводит PORT к числу', () => {
    const cfg = loadConfig(valid as NodeJS.ProcessEnv);
    expect(cfg.PORT).toBe(3000);
    expect(cfg.MAIL_TO).toBe('superhumansmm@yandex.ru');
  });

  it('подставляет DB_PATH по умолчанию', () => {
    expect(loadConfig(valid as NodeJS.ProcessEnv).DB_PATH).toBe('./data/hrum.sqlite');
  });

  it('падает с именем отсутствующего ключа', () => {
    const { BOT_TOKEN, ...broken } = valid;
    expect(() => loadConfig(broken as NodeJS.ProcessEnv)).toThrow(/BOT_TOKEN/);
  });

  it('падает при невалидном SITE_URL', () => {
    expect(() => loadConfig({ ...valid, SITE_URL: 'not-a-url' } as NodeJS.ProcessEnv))
      .toThrow(/SITE_URL/);
  });

  it('срезает ведущий @ у имени бота', () => {
    const cfg = loadConfig({ ...valid, BOT_USERNAME: '@hrum_pet_bot' } as NodeJS.ProcessEnv);
    expect(cfg.BOT_USERNAME).toBe('hrum_pet_bot');
  });
});
