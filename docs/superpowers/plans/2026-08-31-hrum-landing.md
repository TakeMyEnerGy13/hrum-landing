# ХРУМ Landing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Двухэкранный лендинг вымышленного продукта ХРУМ с формой заявок, почтовыми уведомлениями на `superhumansmm@yandex.ru` и Telegram-ботом, который встречает пользователя после редиректа и узнаёт его по имени из заявки.

**Architecture:** Один Node-процесс поднимает Fastify (статика + `POST /api/lead`) и grammY-бота на long polling. Данные — SQLite-файл через better-sqlite3. Заявка сохраняется в БД до попытки отправки письма, поэтому сбой SMTP не теряет заявку: письмо уходит в фоновый ретрай. Вся бизнес-логика вынесена в чистые функции (`validateLead`, `renderLeadEmail`, `buildStartMessage`), поэтому тесты не требуют ни сети, ни живого Telegram, ни живого SMTP.

**Tech Stack:** TypeScript (ESM, Node 20+), Fastify 5, `@fastify/static`, `@fastify/rate-limit`, zod, better-sqlite3, nanoid, grammY, nodemailer, vitest. Фронтенд — ванильный HTML/CSS/JS без фреймворка и без сборщика.

**Spec:** `docs/superpowers/specs/2026-08-31-hrum-landing-design.md`

## Global Constraints

- Node.js ≥ 20, ESM (`"type": "module"`), TypeScript strict.
- Почта уходит только на `superhumansmm@yandex.ru` (значение `MAIL_TO`). Транспорт — `smtp.yandex.ru:465`, SSL, пароль приложения.
- Текст письма обязан содержать три вещи из ТЗ: строку `Новая заявка с сайта <SITE_URL>`, строку `Автор: <AUTHOR_NAME>`, данные заявки (имя и телефон).
- Порядок операций при заявке неизменен: валидация → запись в БД → попытка отправки письма → ответ с редиректом. Письмо никогда не блокирует ответ пользователю.
- Телефон нормализуется к формату `+7XXXXXXXXXX` (11 цифр после плюса).
- Токен заявки — `nanoid(16)`. Deep-link имеет вид `https://t.me/<BOT_USERNAME>?start=<token>`.
- Бот работает на long polling. Webhook не используется.
- В тестах нет живых вызовов SMTP и Telegram API — оба замоканы.
- Палитра: фон `#FBF7F0`, существо/акцент `#FF6B4A`, текст `#1C1B19`.
- Все анимации отключаются при `prefers-reduced-motion: reduce`; слежение зрачков за курсором не активируется на тач-устройствах.
- `.env` не коммитится. В репозитории лежит только `.env.example`.

**Отклонение от спеки, внесённое осознанно:** в таблицу `leads` добавлена колонка `mail_attempts INTEGER NOT NULL DEFAULT 0`. Спека требует «максимум 5 попыток», но не описывает, где хранится счётчик. Без колонки требование неисполнимо после рестарта процесса.

---

### Task 1: Скаффолд проекта и конфигурация

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `.env.example`
- Create: `src/config.ts`
- Test: `tests/config.test.ts`

**Interfaces:**
- Consumes: ничего.
- Produces: `loadConfig(env?: NodeJS.ProcessEnv): Config`, где
  `Config = { PORT: number; SITE_URL: string; AUTHOR_NAME: string; BOT_TOKEN: string; BOT_USERNAME: string; SMTP_USER: string; SMTP_PASS: string; MAIL_TO: string; DB_PATH: string }`.
  Бросает `Error` с перечислением невалидных ключей.

- [ ] **Step 1: Создать `package.json`**

```json
{
  "name": "hrum-landing",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc -p tsconfig.json",
    "start": "node dist/index.js",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "@fastify/rate-limit": "^10.2.0",
    "@fastify/static": "^8.0.0",
    "better-sqlite3": "^11.5.0",
    "fastify": "^5.1.0",
    "grammy": "^1.31.0",
    "nanoid": "^5.0.9",
    "nodemailer": "^6.9.16",
    "zod": "^3.23.8"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.11",
    "@types/node": "^22.9.0",
    "@types/nodemailer": "^6.4.16",
    "tsx": "^4.19.2",
    "typescript": "^5.6.3",
    "vitest": "^2.1.5"
  }
}
```

- [ ] **Step 2: Создать `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "outDir": "dist",
    "rootDir": "src",
    "resolveJsonModule": true
  },
  "include": ["src/**/*.ts"]
}
```

- [ ] **Step 3: Создать `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
```

- [ ] **Step 4: Создать `.env.example`**

```
PORT=3000
SITE_URL=https://hrum.duckdns.org
AUTHOR_NAME=Фамилия Имя Отчество
BOT_TOKEN=123456:AA...
BOT_USERNAME=hrum_pet_bot
SMTP_USER=you@yandex.ru
SMTP_PASS=app-password
MAIL_TO=superhumansmm@yandex.ru
DB_PATH=./data/hrum.sqlite
```

- [ ] **Step 5: Установить зависимости**

Run: `npm install`
Expected: установка без ошибок. Если `better-sqlite3` не находит prebuild для текущей версии Node и пытается собираться из исходников — остановиться и сообщить: на Windows это требует Visual Studio Build Tools. Обходной путь — перейти на встроенный `node:sqlite` (Node 22+), но это меняет Task 3, поэтому решение принимает человек, а не исполнитель задачи.

- [ ] **Step 6: Написать падающий тест**

```ts
// tests/config.test.ts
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
    const cfg = loadConfig(valid as NodeJS.ProcessEnv);
    expect(cfg.DB_PATH).toBe('./data/hrum.sqlite');
  });

  it('падает с именем отсутствующего ключа', () => {
    const { BOT_TOKEN, ...broken } = valid;
    expect(() => loadConfig(broken as NodeJS.ProcessEnv)).toThrow(/BOT_TOKEN/);
  });

  it('падает при невалидном SITE_URL', () => {
    expect(() => loadConfig({ ...valid, SITE_URL: 'not-a-url' } as NodeJS.ProcessEnv))
      .toThrow(/SITE_URL/);
  });
});
```

- [ ] **Step 7: Запустить тест и убедиться, что он падает**

Run: `npx vitest run tests/config.test.ts`
Expected: FAIL — `Failed to resolve import "../src/config.js"`.

- [ ] **Step 8: Реализовать `src/config.ts`**

```ts
import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  SITE_URL: z.string().url(),
  AUTHOR_NAME: z.string().min(1),
  BOT_TOKEN: z.string().min(1),
  BOT_USERNAME: z.string().min(1),
  SMTP_USER: z.string().email(),
  SMTP_PASS: z.string().min(1),
  MAIL_TO: z.string().email(),
  DB_PATH: z.string().default('./data/hrum.sqlite'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const keys = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid environment configuration: ${keys}`);
  }
  return parsed.data;
}
```

- [ ] **Step 9: Запустить тест и убедиться, что он проходит**

Run: `npx vitest run tests/config.test.ts`
Expected: PASS, 4 теста.

- [ ] **Step 10: Коммит**

```bash
git add package.json package-lock.json tsconfig.json vitest.config.ts .env.example src/config.ts tests/config.test.ts
git commit -m "feat: project scaffold and env config loader"
```

---

### Task 2: Валидация заявки и нормализация телефона

**Files:**
- Create: `src/lead-schema.ts`
- Test: `tests/lead-schema.test.ts`

**Interfaces:**
- Consumes: ничего.
- Produces:
  - `normalizePhone(raw: string): string | null` — возвращает `+7XXXXXXXXXX` или `null`.
  - `type LeadInput = { name: string; phone: string }`
  - `type ValidationResult = { ok: true; value: LeadInput } | { ok: false; fields: Record<string, string> }`
  - `validateLead(raw: unknown): ValidationResult`
  - `detectSpam(raw: { website?: string; renderedAt?: number }, now?: number): boolean`

- [ ] **Step 1: Написать падающий тест**

```ts
// tests/lead-schema.test.ts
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
    expect(detectSpam({ website: 'http://spam.example' })).toBe(true);
  });

  it('игнорирует пустой honeypot', () => {
    expect(detectSpam({ website: '   ' })).toBe(false);
  });

  it('ловит отправку быстрее 2 секунд', () => {
    expect(detectSpam({ renderedAt: 10_000 }, 11_000)).toBe(true);
  });

  it('пропускает отправку через 3 секунды', () => {
    expect(detectSpam({ renderedAt: 10_000 }, 13_000)).toBe(false);
  });

  it('пропускает заявку без renderedAt', () => {
    expect(detectSpam({})).toBe(false);
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npx vitest run tests/lead-schema.test.ts`
Expected: FAIL — модуль `../src/lead-schema.js` не найден.

- [ ] **Step 3: Реализовать `src/lead-schema.ts`**

```ts
import { z } from 'zod';

export type LeadInput = { name: string; phone: string };

export type ValidationResult =
  | { ok: true; value: LeadInput }
  | { ok: false; fields: Record<string, string> };

export function normalizePhone(raw: string): string | null {
  const digits = String(raw).replace(/\D/g, '');
  let d = digits;
  if (d.length === 11 && (d.startsWith('8') || d.startsWith('7'))) {
    d = '7' + d.slice(1);
  } else if (d.length === 10) {
    d = '7' + d;
  } else {
    return null;
  }
  return '+' + d;
}

const nameSchema = z
  .string()
  .transform((s) => s.replace(/[\u0000-\u001F\u007F]/g, '').trim())
  .refine((s) => s.length >= 2 && s.length <= 60, {
    message: 'Имя от 2 до 60 символов',
  });

const rawSchema = z.object({
  name: nameSchema,
  phone: z.string(),
});

export function validateLead(raw: unknown): ValidationResult {
  const parsed = rawSchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      fields[key] = issue.message;
    }
    if (Object.keys(fields).length === 0) fields.form = 'Проверь поля';
    return { ok: false, fields };
  }

  const phone = normalizePhone(parsed.data.phone);
  if (!phone) {
    return { ok: false, fields: { phone: 'Похоже, номер неполный' } };
  }

  return { ok: true, value: { name: parsed.data.name, phone } };
}

export function detectSpam(
  raw: { website?: string; renderedAt?: number },
  now: number = Date.now(),
): boolean {
  if (typeof raw.website === 'string' && raw.website.trim() !== '') return true;
  if (typeof raw.renderedAt === 'number' && now - raw.renderedAt < 2000) return true;
  return false;
}
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `npx vitest run tests/lead-schema.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add src/lead-schema.ts tests/lead-schema.test.ts
git commit -m "feat: lead validation, phone normalization and spam detection"
```

---

### Task 3: Хранилище заявок на SQLite

**Files:**
- Create: `src/store.ts`
- Test: `tests/store.test.ts`

**Interfaces:**
- Consumes: `LeadInput` из `src/lead-schema.ts`.
- Produces:
  - `type LeadRow = { id: number; name: string; phone: string; token: string; tg_user_id: number | null; claimed_at: string | null; mail_status: 'sent' | 'pending' | 'failed'; mail_attempts: number; created_at: string; ip: string | null }`
  - `type Store = { insertLead(input: LeadInput & { ip?: string }): LeadRow; findByToken(token: string): LeadRow | undefined; markClaimed(token: string, tgUserId: number): boolean; setMailStatus(id: number, status: LeadRow['mail_status'], attempts: number): void; pendingMail(maxAttempts: number): LeadRow[]; close(): void }`
  - `createStore(path: string): Store`

- [ ] **Step 1: Написать падающий тест**

```ts
// tests/store.test.ts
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

  it('помечает заявку забранной и второй раз возвращает false', () => {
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
    const c = store.insertLead({ name: 'C', phone: '+79991234563' });
    store.setMailStatus(a.id, 'sent', 1);
    store.setMailStatus(b.id, 'pending', 5);
    const pending = store.pendingMail(5);
    expect(pending.map((l) => l.name)).toEqual(['C']);
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npx vitest run tests/store.test.ts`
Expected: FAIL — модуль не найден.

- [ ] **Step 3: Реализовать `src/store.ts`**

```ts
import Database from 'better-sqlite3';
import { nanoid } from 'nanoid';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { LeadInput } from './lead-schema.js';

export type MailStatus = 'sent' | 'pending' | 'failed';

export type LeadRow = {
  id: number;
  name: string;
  phone: string;
  token: string;
  tg_user_id: number | null;
  claimed_at: string | null;
  mail_status: MailStatus;
  mail_attempts: number;
  created_at: string;
  ip: string | null;
};

export type Store = {
  insertLead(input: LeadInput & { ip?: string }): LeadRow;
  findByToken(token: string): LeadRow | undefined;
  markClaimed(token: string, tgUserId: number): boolean;
  setMailStatus(id: number, status: MailStatus, attempts: number): void;
  pendingMail(maxAttempts: number): LeadRow[];
  close(): void;
};

export function createStore(path: string): Store {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });

  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS leads (
      id            INTEGER PRIMARY KEY,
      name          TEXT    NOT NULL,
      phone         TEXT    NOT NULL,
      token         TEXT    NOT NULL UNIQUE,
      tg_user_id    INTEGER,
      claimed_at    TEXT,
      mail_status   TEXT    NOT NULL DEFAULT 'pending',
      mail_attempts INTEGER NOT NULL DEFAULT 0,
      created_at    TEXT    NOT NULL,
      ip            TEXT
    );
  `);

  const insert = db.prepare(
    `INSERT INTO leads (name, phone, token, created_at, ip)
     VALUES (@name, @phone, @token, @created_at, @ip)`,
  );
  const byToken = db.prepare(`SELECT * FROM leads WHERE token = ?`);
  const byId = db.prepare(`SELECT * FROM leads WHERE id = ?`);
  const claim = db.prepare(
    `UPDATE leads SET tg_user_id = ?, claimed_at = ?
     WHERE token = ? AND claimed_at IS NULL`,
  );
  const status = db.prepare(
    `UPDATE leads SET mail_status = ?, mail_attempts = ? WHERE id = ?`,
  );
  const pending = db.prepare(
    `SELECT * FROM leads WHERE mail_status = 'pending' AND mail_attempts < ?
     ORDER BY id ASC LIMIT 20`,
  );

  return {
    insertLead(input) {
      const token = nanoid(16);
      const created_at = new Date().toISOString();
      const info = insert.run({
        name: input.name,
        phone: input.phone,
        token,
        created_at,
        ip: input.ip ?? null,
      });
      return byId.get(info.lastInsertRowid as number) as LeadRow;
    },
    findByToken(token) {
      return byToken.get(token) as LeadRow | undefined;
    },
    markClaimed(token, tgUserId) {
      return claim.run(tgUserId, new Date().toISOString(), token).changes > 0;
    },
    setMailStatus(id, s, attempts) {
      status.run(s, attempts, id);
    },
    pendingMail(maxAttempts) {
      return pending.all(maxAttempts) as LeadRow[];
    },
    close() {
      db.close();
    },
  };
}
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `npx vitest run tests/store.test.ts`
Expected: PASS, 7 тестов.

- [ ] **Step 5: Коммит**

```bash
git add src/store.ts tests/store.test.ts
git commit -m "feat: sqlite lead store with claim and mail status tracking"
```

---

### Task 4: Рендер письма о новой заявке

**Files:**
- Create: `src/mail.ts`
- Test: `tests/mail.test.ts`

**Interfaces:**
- Consumes: ничего (принимает простые поля, не `LeadRow`, чтобы не тянуть БД в рендер).
- Produces:
  - `type RenderedEmail = { subject: string; text: string; html: string }`
  - `renderLeadEmail(input: { name: string; phone: string; createdAt: Date; siteUrl: string; authorName: string }): RenderedEmail`
  - `formatPhoneHuman(phone: string): string` — `+79991234567` → `+7 999 123-45-67`

- [ ] **Step 1: Написать падающий тест**

```ts
// tests/mail.test.ts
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
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npx vitest run tests/mail.test.ts`
Expected: FAIL — модуль не найден.

- [ ] **Step 3: Реализовать `src/mail.ts`**

```ts
export type RenderedEmail = { subject: string; text: string; html: string };

export type LeadEmailInput = {
  name: string;
  phone: string;
  createdAt: Date;
  siteUrl: string;
  authorName: string;
};

export function formatPhoneHuman(phone: string): string {
  const m = /^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(phone);
  if (!m) return phone;
  return `+7 ${m[1]} ${m[2]}-${m[3]}-${m[4]}`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMoscow(date: Date): string {
  const fmt = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return fmt.format(date);
}

export function renderLeadEmail(input: LeadEmailInput): RenderedEmail {
  const humanPhone = formatPhoneHuman(input.phone);
  const when = `${formatMoscow(input.createdAt)} (МСК)`;

  const subject = `Новая заявка с сайта ХРУМ — ${input.name}, ${input.phone}`;

  const text = [
    `Новая заявка с сайта ${input.siteUrl}`,
    ``,
    `Автор: ${input.authorName}`,
    ``,
    `Имя:     ${input.name}`,
    `Телефон: ${humanPhone}`,
    `Время:   ${when}`,
  ].join('\n');

  const html = `<!doctype html>
<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;color:#1C1B19">
  <p>Новая заявка с сайта <a href="${escapeHtml(input.siteUrl)}">${escapeHtml(input.siteUrl)}</a></p>
  <p>Автор: <b>${escapeHtml(input.authorName)}</b></p>
  <table cellpadding="4" style="border-collapse:collapse">
    <tr><td>Имя</td><td><b>${escapeHtml(input.name)}</b></td></tr>
    <tr><td>Телефон</td><td><b>${escapeHtml(humanPhone)}</b></td></tr>
    <tr><td>Время</td><td>${escapeHtml(when)}</td></tr>
  </table>
</div>`;

  return { subject, text, html };
}
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `npx vitest run tests/mail.test.ts`
Expected: PASS, 8 тестов. Если тест про `14:22` падает — проверить, что в системе доступна tz-база (Node 20+ собран с full-icu; на урезанных сборках `Europe/Moscow` игнорируется и печатается UTC).

- [ ] **Step 5: Коммит**

```bash
git add src/mail.ts tests/mail.test.ts
git commit -m "feat: lead notification email rendering"
```

---

### Task 5: Отправка письма и фоновый ретрай

**Files:**
- Create: `src/mailer.ts`
- Test: `tests/mailer.test.ts`

**Interfaces:**
- Consumes: `Store`, `LeadRow` из `src/store.ts`; `renderLeadEmail` из `src/mail.ts`.
- Produces:
  - `type Transport = { sendMail(options: { from: string; to: string; subject: string; text: string; html: string }): Promise<unknown> }`
  - `type Mailer = { deliver(lead: LeadRow): Promise<MailStatus>; retryPending(): Promise<void> }`
  - `createMailer(deps: { transport: Transport; store: Store; siteUrl: string; authorName: string; mailTo: string; mailFrom: string; maxAttempts?: number }): Mailer`
  - `createSmtpTransport(user: string, pass: string): Transport`

`MAX_ATTEMPTS` по умолчанию 5.

- [ ] **Step 1: Написать падающий тест**

```ts
// tests/mailer.test.ts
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
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npx vitest run tests/mailer.test.ts`
Expected: FAIL — модуль не найден.

- [ ] **Step 3: Реализовать `src/mailer.ts`**

```ts
import nodemailer from 'nodemailer';
import { renderLeadEmail } from './mail.js';
import type { LeadRow, MailStatus, Store } from './store.js';

export type Transport = {
  sendMail(options: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<unknown>;
};

export type Mailer = {
  deliver(lead: LeadRow): Promise<MailStatus>;
  retryPending(): Promise<void>;
};

export type MailerDeps = {
  transport: Transport;
  store: Store;
  siteUrl: string;
  authorName: string;
  mailTo: string;
  mailFrom: string;
  maxAttempts?: number;
};

export function createSmtpTransport(user: string, pass: string): Transport {
  return nodemailer.createTransport({
    host: 'smtp.yandex.ru',
    port: 465,
    secure: true,
    auth: { user, pass },
  });
}

export function createMailer(deps: MailerDeps): Mailer {
  const maxAttempts = deps.maxAttempts ?? 5;

  async function deliver(lead: LeadRow): Promise<MailStatus> {
    const email = renderLeadEmail({
      name: lead.name,
      phone: lead.phone,
      createdAt: new Date(lead.created_at),
      siteUrl: deps.siteUrl,
      authorName: deps.authorName,
    });

    const attempts = lead.mail_attempts + 1;

    try {
      await deps.transport.sendMail({
        from: deps.mailFrom,
        to: deps.mailTo,
        subject: email.subject,
        text: email.text,
        html: email.html,
      });
      deps.store.setMailStatus(lead.id, 'sent', attempts);
      return 'sent';
    } catch (err) {
      const status: MailStatus = attempts >= maxAttempts ? 'failed' : 'pending';
      deps.store.setMailStatus(lead.id, status, attempts);
      console.error(`[mail] lead ${lead.id} attempt ${attempts} failed:`, err);
      return status;
    }
  }

  async function retryPending(): Promise<void> {
    for (const lead of deps.store.pendingMail(maxAttempts)) {
      await deliver(lead);
    }
  }

  return { deliver, retryPending };
}
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `npx vitest run tests/mailer.test.ts`
Expected: PASS, 5 тестов.

- [ ] **Step 5: Коммит**

```bash
git add src/mailer.ts tests/mailer.test.ts
git commit -m "feat: smtp delivery with pending retry queue"
```

---

### Task 6: HTTP-эндпоинт приёма заявки

**Files:**
- Create: `src/routes/lead.ts`
- Create: `src/server.ts`
- Test: `tests/lead-route.test.ts`

**Interfaces:**
- Consumes: `validateLead`, `detectSpam`; `Store`; `Mailer`.
- Produces:
  - `registerLeadRoute(app: FastifyInstance, deps: { store: Store; mailer: Mailer; botUsername: string }): void`
  - `buildServer(deps: { store: Store; mailer: Mailer; botUsername: string; publicDir?: string }): Promise<FastifyInstance>`

Контракт эндпоинта:
```
POST /api/lead   { name, phone, website?, renderedAt? }
→ 200 { redirect: "https://t.me/<botUsername>?start=<token>" }
→ 400 { error: "validation", fields: { ... } }
→ 429 { error: "rate_limit" }
```

- [ ] **Step 1: Написать падающий тест**

```ts
// tests/lead-route.test.ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { buildServer } from '../src/server.js';
import { createStore, type Store } from '../src/store.js';
import type { Mailer } from '../src/mailer.js';

let store: Store;
let deliver: ReturnType<typeof vi.fn>;

async function app() {
  const mailer: Mailer = { deliver: deliver as any, retryPending: vi.fn() };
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
      payload: { name: 'Артём', phone: '8 999 123-45-67' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.redirect).toMatch(/^https:\/\/t\.me\/hrum_pet_bot\?start=.{16}$/);
    await server.close();
  });

  it('сохраняет заявку с нормализованным телефоном', async () => {
    const server = await app();
    const res = await server.inject({
      method: 'POST',
      url: '/api/lead',
      payload: { name: 'Артём', phone: '8 999 123-45-67' },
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
      payload: { name: 'Артём', phone: '+79991234567' },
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
      payload: { name: 'Артём', phone: '+79991234567' },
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
      payload: { name: 'Артём', phone: 'позвони мне' },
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
      payload: { name: 'Бот', phone: '+79991234567', website: 'http://spam' },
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
      payload: { name: 'Бот', phone: '+79991234567', renderedAt: Date.now() - 500 },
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
        payload: { name: `Гость ${i}`, phone: '+79991234567' },
      });
      expect(ok.statusCode).toBe(200);
    }
    const blocked = await server.inject({
      method: 'POST',
      url: '/api/lead',
      payload: { name: 'Шестой', phone: '+79991234567' },
    });
    expect(blocked.statusCode).toBe(429);
    await server.close();
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npx vitest run tests/lead-route.test.ts`
Expected: FAIL — модуль `../src/server.js` не найден.

- [ ] **Step 3: Реализовать `src/routes/lead.ts`**

```ts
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
  app.post('/api/lead', async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;

    const link = (token: string) =>
      `https://t.me/${deps.botUsername}?start=${token}`;

    if (
      detectSpam({
        website: typeof body.website === 'string' ? body.website : undefined,
        renderedAt: typeof body.renderedAt === 'number' ? body.renderedAt : undefined,
      })
    ) {
      // Тихий отказ: бот получает правдоподобный ответ, данные не сохраняются.
      return reply.send({ redirect: link('0000000000000000') });
    }

    const result = validateLead({ name: body.name, phone: body.phone });
    if (!result.ok) {
      return reply.code(400).send({ error: 'validation', fields: result.fields });
    }

    const lead = deps.store.insertLead({ ...result.value, ip: request.ip });

    try {
      await deps.mailer.deliver(lead);
    } catch (err) {
      // Заявка уже в БД, ретрай подберёт её позже — пользователя это не касается.
      request.log.error({ err }, 'mail delivery threw');
    }

    return reply.send({ redirect: link(lead.token) });
  });
}
```

- [ ] **Step 4: Реализовать `src/server.ts`**

```ts
import Fastify, { type FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { registerLeadRoute } from './routes/lead.js';
import type { Store } from './store.js';
import type { Mailer } from './mailer.js';

export type ServerDeps = {
  store: Store;
  mailer: Mailer;
  botUsername: string;
  publicDir?: string;
};

export async function buildServer(deps: ServerDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, trustProxy: true });

  await app.register(rateLimit, {
    max: 5,
    timeWindow: '10 minutes',
    allowList: [],
    errorResponseBuilder: () => ({ error: 'rate_limit' }),
  });

  if (deps.publicDir && existsSync(deps.publicDir)) {
    await app.register(fastifyStatic, { root: deps.publicDir, prefix: '/' });
  }

  registerLeadRoute(app, deps);

  app.get('/healthz', async () => ({ ok: true }));

  return app;
}
```

- [ ] **Step 5: Запустить тест и убедиться, что он проходит**

Run: `npx vitest run tests/lead-route.test.ts`
Expected: PASS, 8 тестов. Если тест на 429 падает — убедиться, что `@fastify/rate-limit` зарегистрирован до маршрута и что все инъекции идут с одного `request.ip` (в `inject` это `127.0.0.1` по умолчанию).

- [ ] **Step 6: Коммит**

```bash
git add src/routes/lead.ts src/server.ts tests/lead-route.test.ts
git commit -m "feat: POST /api/lead with honeypot, time-trap and rate limit"
```

---

### Task 7: Telegram-бот

**Files:**
- Create: `src/bot.ts`
- Test: `tests/bot.test.ts`

**Interfaces:**
- Consumes: `Store`, `LeadRow`.
- Produces:
  - `type StartOutcome = { kind: 'welcome' | 'known' | 'anon'; text: string }`
  - `resolveStart(deps: { store: Store; siteUrl: string }, token: string | undefined, tgUserId: number): StartOutcome`
  - `createBot(deps: { token: string; store: Store; siteUrl: string }): Bot`
  - `HATCH_STEPS: readonly string[]` — кадры анимации вылупления.

`resolveStart` — чистая относительно сети функция: тестируется без Telegram.

- [ ] **Step 1: Написать падающий тест**

```ts
// tests/bot.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { createStore, type Store } from '../src/store.js';
import { resolveStart, HATCH_STEPS } from '../src/bot.js';

let store: Store;
const siteUrl = 'https://hrum.duckdns.org';

beforeEach(() => {
  store = createStore(':memory:');
});

describe('resolveStart', () => {
  it('валидный токен: приветствие по имени и заявка помечается забранной', () => {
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
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npx vitest run tests/bot.test.ts`
Expected: FAIL — модуль не найден.

- [ ] **Step 3: Реализовать `src/bot.ts`**

```ts
import { Bot } from 'grammy';
import type { Store } from './store.js';

export type StartOutcome = {
  kind: 'welcome' | 'known' | 'anon';
  text: string;
};

export const HATCH_STEPS = ['🥚', '🥚💥', '🐣'] as const;

export type StartDeps = { store: Store; siteUrl: string };

export function resolveStart(
  deps: StartDeps,
  token: string | undefined,
  tgUserId: number,
): StartOutcome {
  const lead = token ? deps.store.findByToken(token) : undefined;

  if (!lead) {
    return {
      kind: 'anon',
      text:
        'Привет! Я ХРУМ — питомец, который растёт от твоих привычек.\n\n' +
        `Чтобы завести своего, оставь заявку на сайте: ${deps.siteUrl}`,
    };
  }

  const claimed = deps.store.markClaimed(lead.token, tgUserId);

  if (!claimed) {
    return {
      kind: 'known',
      text: `${lead.name}, мы уже знакомы! Я тебя помню и никуда не убежал 🐣`,
    };
  }

  return {
    kind: 'welcome',
    text:
      `${lead.name}, привет! Спасибо за регистрацию 🎉\n\n` +
      'Я твой ХРУМ. Пока я маленький, но с каждой выполненной привычкой буду расти.\n' +
      'Как только запустимся — напишу тебе первым.',
  };
}

export function createBot(deps: { token: string; store: Store; siteUrl: string }): Bot {
  const bot = new Bot(deps.token);

  bot.command('start', async (ctx) => {
    const token = ctx.match?.trim() || undefined;
    const tgUserId = ctx.from?.id ?? 0;
    const outcome = resolveStart({ store: deps.store, siteUrl: deps.siteUrl }, token, tgUserId);

    if (outcome.kind !== 'welcome') {
      await ctx.reply(outcome.text);
      return;
    }

    const msg = await ctx.reply(HATCH_STEPS[0]);
    for (const frame of HATCH_STEPS.slice(1)) {
      await new Promise((r) => setTimeout(r, 1200));
      await ctx.api.editMessageText(ctx.chat.id, msg.message_id, frame);
    }
    await new Promise((r) => setTimeout(r, 600));
    await ctx.api.editMessageText(ctx.chat.id, msg.message_id, outcome.text);
  });

  bot.catch((err) => {
    console.error('[bot] error:', err);
  });

  return bot;
}
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `npx vitest run tests/bot.test.ts`
Expected: PASS, 5 тестов.

- [ ] **Step 5: Коммит**

```bash
git add src/bot.ts tests/bot.test.ts
git commit -m "feat: telegram bot with deep-link greeting and hatch animation"
```

---

### Task 8: Точка входа — сервер и бот в одном процессе

**Files:**
- Create: `src/index.ts`
- Test: ручная проверка (юнит-тестов нет: файл только связывает уже покрытые модули)

**Interfaces:**
- Consumes: `loadConfig`, `createStore`, `createSmtpTransport`, `createMailer`, `buildServer`, `createBot`.
- Produces: исполняемый вход `node dist/index.js`.

- [ ] **Step 1: Реализовать `src/index.ts`**

```ts
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { loadConfig } from './config.js';
import { createStore } from './store.js';
import { createMailer, createSmtpTransport } from './mailer.js';
import { buildServer } from './server.js';
import { createBot } from './bot.js';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(here, '../public');

const config = loadConfig();
const store = createStore(config.DB_PATH);

const mailer = createMailer({
  transport: createSmtpTransport(config.SMTP_USER, config.SMTP_PASS),
  store,
  siteUrl: config.SITE_URL,
  authorName: config.AUTHOR_NAME,
  mailTo: config.MAIL_TO,
  mailFrom: config.SMTP_USER,
});

const retryTimer = setInterval(() => {
  mailer.retryPending().catch((err) => console.error('[mail] retry failed:', err));
}, 60_000);
retryTimer.unref();

const app = await buildServer({
  store,
  mailer,
  botUsername: config.BOT_USERNAME,
  publicDir,
});

await app.listen({ port: config.PORT, host: '0.0.0.0' });
console.log(`[http] listening on :${config.PORT}`);

const bot = createBot({ token: config.BOT_TOKEN, store, siteUrl: config.SITE_URL });
void bot.start({ onStart: (me) => console.log(`[bot] @${me.username} started`) });

async function shutdown(signal: string) {
  console.log(`[app] ${signal} received, shutting down`);
  clearInterval(retryTimer);
  await bot.stop();
  await app.close();
  store.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
```

- [ ] **Step 2: Проверить, что проект собирается**

Run: `npx tsc -p tsconfig.json --noEmit`
Expected: без ошибок.

- [ ] **Step 3: Проверить запуск с тестовым окружением**

Скопировать `.env.example` в `.env`, подставить реальные значения (или временные заглушки для `BOT_TOKEN`, если бот ещё не создан).
Run: `npm run dev`
Expected: в логе `[http] listening on :3000`. Если `BOT_TOKEN` фиктивный — grammY напечатает ошибку авторизации, но HTTP-часть должна продолжать работать.

Run: `curl http://localhost:3000/healthz`
Expected: `{"ok":true}`

- [ ] **Step 4: Коммит**

```bash
git add src/index.ts
git commit -m "feat: application entrypoint wiring server, bot and retry timer"
```

---

### Task 9: Разметка и стили двух экранов

**Files:**
- Create: `public/index.html`
- Create: `public/style.css`
- Create: `public/assets/.gitkeep`
- Test: визуальная проверка в браузере

**Interfaces:**
- Consumes: ничего.
- Produces: DOM-контракт, на который опирается Task 10 и Task 11 —
  `.hero-char`, `.char-body`, `.eye--l`, `.eye--r`, `.pupil`, `.lid`, `.char-shadow`,
  `#lead-form`, `input[name="name"]`, `input[name="phone"]`, `input[name="website"]`,
  `#submit-btn`, `#form-error`, `#thanks`, `#thanks-link`.

Ассеты персонажа кладутся в `public/assets/` как `char.png` (тело с пустыми белками) и `pupil.png`. До их появления страница верстается с placeholder-кругами — вёрстка не блокируется генерациями.

- [ ] **Step 1: Создать `public/index.html`**

```html
<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ХРУМ — питомец, который растёт от твоих привычек</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/style.css">
</head>
<body>

<section class="screen screen--hero">
  <p class="eyebrow">трекер привычек</p>

  <h1 class="title">
    <span class="title__line">ЗАВЕДИ</span>
    <span class="title__line title__line--accent">ПРИВЫЧКУ</span>
  </h1>

  <div class="hero-char" id="hero-char">
    <img class="char-body" src="/assets/char.png" alt="ХРУМ — существо-питомец" draggable="false">
    <div class="eye eye--l"><div class="pupil"></div><div class="lid"></div></div>
    <div class="eye eye--r"><div class="pupil"></div><div class="lid"></div></div>
    <div class="char-shadow"></div>
  </div>

  <p class="lede">
    Это ХРУМ. Он ест твои выполненные привычки и растёт.
    Забросишь — загрустит. Совесть в виде питомца работает лучше уведомлений.
  </p>

  <ul class="habits">
    <li class="habit"><span>💧</span>вода</li>
    <li class="habit"><span>🏃</span>движение</li>
    <li class="habit"><span>📖</span>чтение</li>
  </ul>

  <a class="btn btn--primary" href="#form">Завести питомца</a>
</section>

<section class="screen screen--form" id="form">
  <div class="form-wrap">
    <div class="form-col">
      <h2 class="form-title">Забери своего ХРУМа</h2>
      <p class="form-sub">Оставь контакты — и он будет ждать тебя в телеграме.</p>

      <form id="lead-form" novalidate>
        <label class="field">
          <span class="field__label">Как тебя зовут</span>
          <input type="text" name="name" autocomplete="name" placeholder="Артём" required>
          <span class="field__error" data-error-for="name"></span>
        </label>

        <label class="field">
          <span class="field__label">Телефон</span>
          <input type="tel" name="phone" autocomplete="tel" placeholder="+7 999 123-45-67" required>
          <span class="field__error" data-error-for="phone"></span>
        </label>

        <input type="text" name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">

        <button type="submit" class="btn btn--primary btn--wide" id="submit-btn">
          Забрать питомца в телеграм
        </button>

        <p class="form-error" id="form-error" hidden></p>
        <p class="form-note">Никакого спама. Только ХРУМ.</p>
      </form>
    </div>

    <div class="form-col form-col--char">
      <div class="bubble">ну чего ты</div>
      <div class="hero-char hero-char--small" id="form-char">
        <img class="char-body" src="/assets/char.png" alt="" draggable="false">
        <div class="eye eye--l"><div class="pupil"></div><div class="lid"></div></div>
        <div class="eye eye--r"><div class="pupil"></div><div class="lid"></div></div>
        <div class="char-shadow"></div>
      </div>
    </div>
  </div>

  <div class="thanks" id="thanks" hidden>
    <div class="thanks__emoji">🐣</div>
    <h2>Готово! Забираем питомца…</h2>
    <p>Сейчас откроется телеграм. Если ничего не произошло —
      <a id="thanks-link" href="#">открой бота вручную</a>.</p>
  </div>
</section>

<script src="/main.js"></script>
</body>
</html>
```

- [ ] **Step 2: Создать `public/style.css`**

```css
:root {
  --bg: #FBF7F0;
  --ink: #1C1B19;
  --accent: #FF6B4A;
  --muted: rgba(28, 27, 25, .58);
  --line: rgba(28, 27, 25, .14);
  --radius: 20px;
}

* { box-sizing: border-box; }

html { scroll-behavior: smooth; }

body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: Nunito, -apple-system, "Segoe UI", Roboto, sans-serif;
  font-size: 17px;
  line-height: 1.55;
  overflow-x: hidden;
}

.screen {
  min-height: 100svh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 48px 24px;
  text-align: center;
}

.eyebrow {
  margin: 0 0 8px;
  text-transform: uppercase;
  letter-spacing: .18em;
  font-size: 12px;
  font-weight: 700;
  color: var(--muted);
}

.title {
  margin: 0;
  font-weight: 800;
  font-size: clamp(56px, 11vw, 120px);
  line-height: .88;
  letter-spacing: -.03em;
}

.title__line { display: block; }
.title__line--accent { color: var(--accent); }

.hero-char {
  position: relative;
  width: clamp(220px, 34vw, 380px);
  margin: 8px 0 4px;
  cursor: pointer;
  user-select: none;
}

.hero-char--small { width: clamp(180px, 22vw, 260px); cursor: default; }

.char-body {
  display: block;
  width: 100%;
  height: auto;
  position: relative;
  z-index: 2;
  animation: breathe 4s ease-in-out infinite;
}

.char-shadow {
  position: absolute;
  left: 50%;
  bottom: -14px;
  width: 58%;
  height: 22px;
  transform: translateX(-50%);
  background: rgba(28, 27, 25, .16);
  filter: blur(12px);
  border-radius: 50%;
  z-index: 1;
  animation: shadow-pulse 4s ease-in-out infinite;
}

/* Позиции глаз подгоняются под финальный PNG персонажа.
   Значения ниже — стартовые, они рассчитаны на существо,
   у которого глаза примерно на 38% высоты и в 34%/58% ширины. */
.eye {
  position: absolute;
  z-index: 3;
  width: 13%;
  aspect-ratio: 1;
  top: 34%;
  display: grid;
  place-items: center;
  overflow: hidden;
  border-radius: 50%;
}

.eye--l { left: 30%; }
.eye--r { left: 56%; }

.pupil {
  width: 52%;
  height: 52%;
  border-radius: 50%;
  background: var(--ink);
  background-image: url('/assets/pupil.png');
  background-size: cover;
  transition: transform .12s ease-out;
}

.lid {
  position: absolute;
  inset: -10%;
  background: var(--accent);
  transform: scaleY(0);
  transform-origin: top;
}

.lid.is-blinking { animation: blink .12s ease-in-out; }

.lede {
  max-width: 480px;
  margin: 20px 0 0;
  color: var(--muted);
}

.habits {
  display: flex;
  gap: 12px;
  list-style: none;
  padding: 0;
  margin: 24px 0;
  flex-wrap: wrap;
  justify-content: center;
}

.habit {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border: 1px solid var(--line);
  border-radius: 999px;
  font-weight: 700;
  font-size: 15px;
  background: #fff;
}

.btn {
  display: inline-block;
  padding: 16px 32px;
  border: none;
  border-radius: 999px;
  font: inherit;
  font-weight: 800;
  text-decoration: none;
  cursor: pointer;
  transition: transform .18s cubic-bezier(.34, 1.56, .64, 1), box-shadow .18s;
}

.btn--primary {
  background: var(--accent);
  color: #fff;
  box-shadow: 0 6px 0 rgba(0, 0, 0, .12);
}

.btn--primary:hover { transform: translateY(-2px); box-shadow: 0 8px 0 rgba(0, 0, 0, .12); }
.btn--primary:active { transform: translateY(2px); box-shadow: 0 2px 0 rgba(0, 0, 0, .12); }
.btn--wide { width: 100%; margin-top: 8px; }
.btn[disabled] { opacity: .6; cursor: progress; }

.form-wrap {
  display: grid;
  grid-template-columns: minmax(0, 420px) minmax(0, 300px);
  gap: 48px;
  align-items: center;
  text-align: left;
  width: 100%;
  max-width: 860px;
}

.form-title { margin: 0 0 6px; font-size: clamp(30px, 5vw, 44px); line-height: 1.05; letter-spacing: -.02em; }
.form-sub { margin: 0 0 24px; color: var(--muted); }

.field { display: block; margin-bottom: 16px; }
.field__label { display: block; font-size: 14px; font-weight: 700; margin-bottom: 6px; }

.field input {
  width: 100%;
  padding: 14px 16px;
  font: inherit;
  color: var(--ink);
  background: #fff;
  border: 2px solid var(--line);
  border-radius: var(--radius);
  outline: none;
  transition: border-color .16s, box-shadow .16s;
}

.field input:focus { border-color: var(--accent); box-shadow: 0 0 0 4px rgba(255, 107, 74, .16); }
.field.is-invalid input { border-color: #D33; }

.field__error { display: block; min-height: 18px; margin-top: 4px; font-size: 13px; color: #D33; }

.hp { position: absolute; left: -9999px; width: 1px; height: 1px; opacity: 0; }

.form-error { margin: 12px 0 0; color: #D33; font-weight: 700; }
.form-note { margin: 12px 0 0; font-size: 13px; color: var(--muted); }

.form-col--char { position: relative; display: flex; flex-direction: column; align-items: center; }

.bubble {
  position: relative;
  padding: 10px 18px;
  margin-bottom: 12px;
  background: #fff;
  border: 1px solid var(--line);
  border-radius: 999px;
  font-weight: 700;
  font-size: 15px;
}

.bubble::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -7px;
  width: 12px;
  height: 12px;
  background: #fff;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  transform: translateX(-50%) rotate(45deg);
}

.thanks { text-align: center; }
.thanks__emoji { font-size: 72px; animation: hop .6s cubic-bezier(.34, 1.56, .64, 1) infinite alternate; }

.is-eager .char-body { animation: hop .5s cubic-bezier(.34, 1.56, .64, 1) infinite alternate; }
.is-sad .char-body { animation: none; transform: rotate(-4deg) translateY(4px); }
.is-poked .char-body { animation: squash .42s cubic-bezier(.34, 1.56, .64, 1); }

@keyframes breathe { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.015); } }
@keyframes shadow-pulse { 0%, 100% { transform: translateX(-50%) scaleX(1); opacity: .16; } 50% { transform: translateX(-50%) scaleX(.94); opacity: .12; } }
@keyframes blink { 0%, 100% { transform: scaleY(0); } 50% { transform: scaleY(1); } }
@keyframes hop { from { transform: translateY(0); } to { transform: translateY(-10px); } }
@keyframes squash {
  0%   { transform: scale(1, 1); }
  30%  { transform: scale(1.14, .86); }
  60%  { transform: scale(.94, 1.08); }
  100% { transform: scale(1, 1); }
}

.particle {
  position: absolute;
  z-index: 4;
  font-size: 22px;
  pointer-events: none;
  animation: fly .9s ease-out forwards;
}

@keyframes fly {
  from { opacity: 1; transform: translate(0, 0) scale(.6); }
  to   { opacity: 0; transform: translate(var(--dx), -90px) scale(1.2); }
}

@media (max-width: 760px) {
  .form-wrap { grid-template-columns: 1fr; gap: 24px; }
  .form-col--char { order: -1; }
  .hero-char--small { width: 180px; }
}

@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
  *, *::before, *::after {
    animation: none !important;
    transition: none !important;
  }
}
```

- [ ] **Step 3: Создать пустую папку ассетов**

```bash
mkdir -p public/assets && touch public/assets/.gitkeep
```

- [ ] **Step 4: Проверить визуально**

Run: `npm run dev`, открыть `http://localhost:3000`.
Expected: два полноэкранных экрана, скролл между ними работает, форма отображается в две колонки на десктопе и в одну на ширине < 760px. Картинка персонажа пока битая — это ожидаемо до Task 12.

- [ ] **Step 5: Коммит**

```bash
git add public/index.html public/style.css public/assets/.gitkeep
git commit -m "feat: two-screen landing markup and styles"
```

---

### Task 10: Оживление персонажа

**Files:**
- Create: `public/main.js`
- Test: ручная проверка в браузере

**Interfaces:**
- Consumes: DOM-контракт из Task 9.
- Produces: `window.hrumChars` — массив объектов `{ root: HTMLElement; lookAt(x: number, y: number): void; setMood(mood: 'idle' | 'eager' | 'sad'): void }`, по одному на каждого персонажа на странице. Локальная переменная `chars` с тем же массивом используется в Task 11.

Этот таск покрывает только жизнь персонажа. Логика формы — следующий таск, он дописывает тот же файл.

- [ ] **Step 1: Создать `public/main.js`**

```js
(() => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const MAX_PUPIL_SHIFT = 6;

  function createChar(root) {
    if (!root) return null;

    const eyes = [...root.querySelectorAll('.eye')];
    const lids = [...root.querySelectorAll('.lid')];

    function lookAt(x, y) {
      for (const eye of eyes) {
        const b = eye.getBoundingClientRect();
        const cx = b.left + b.width / 2;
        const cy = b.top + b.height / 2;
        const angle = Math.atan2(y - cy, x - cx);
        const dist = Math.min(Math.hypot(x - cx, y - cy) / 40, 1);
        const pupil = eye.querySelector('.pupil');
        pupil.style.transform =
          `translate(${Math.cos(angle) * MAX_PUPIL_SHIFT * dist}px, ` +
          `${Math.sin(angle) * MAX_PUPIL_SHIFT * dist}px)`;
      }
    }

    function setMood(mood) {
      root.classList.remove('is-eager', 'is-sad');
      if (mood === 'eager') root.classList.add('is-eager');
      if (mood === 'sad') root.classList.add('is-sad');
    }

    function blink() {
      for (const lid of lids) {
        lid.classList.add('is-blinking');
        setTimeout(() => lid.classList.remove('is-blinking'), 140);
      }
      setTimeout(blink, 3000 + Math.random() * 4000);
    }

    function poke(event) {
      root.classList.remove('is-poked');
      void root.offsetWidth;               // рестарт анимации
      root.classList.add('is-poked');

      const rect = root.getBoundingClientRect();
      for (let i = 0; i < 5; i++) {
        const p = document.createElement('span');
        p.className = 'particle';
        p.textContent = ['❤️', '✨', '🍪'][i % 3];
        p.style.left = `${event.clientX - rect.left}px`;
        p.style.top = `${event.clientY - rect.top}px`;
        p.style.setProperty('--dx', `${(Math.random() - 0.5) * 120}px`);
        root.appendChild(p);
        setTimeout(() => p.remove(), 900);
      }
    }

    if (!reduced) {
      blink();
      root.addEventListener('click', poke);
    }

    return { root, lookAt, setMood };
  }

  const chars = [createChar(document.getElementById('hero-char')),
                 createChar(document.getElementById('form-char'))].filter(Boolean);

  if (!coarse && !reduced) {
    window.addEventListener('mousemove', (e) => {
      for (const c of chars) c.lookAt(e.clientX, e.clientY);
    }, { passive: true });
  }

  window.hrumChars = chars;
})();
```

- [ ] **Step 2: Проверить в браузере**

Run: `npm run dev`, открыть `http://localhost:3000`, подвигать мышью.
Expected: зрачки следуют за курсором с лёгкой задержкой; существо моргает нерегулярно; клик по существу вызывает squash & stretch и вылет частиц. При включённом «уменьшении движения» в системе — никаких анимаций.

- [ ] **Step 3: Проверить с эмуляцией тач-устройства**

DevTools → Toggle device toolbar → перезагрузить.
Expected: обработчик `mousemove` не навешивается, зрачки стоят по центру, страница не дёргается.

- [ ] **Step 4: Коммит**

```bash
git add public/main.js
git commit -m "feat: character idle, blinking, cursor tracking and poke reaction"
```

---

### Task 11: Отправка формы, экран благодарности, редирект

**Files:**
- Modify: `public/main.js` (дописать блок формы в конец IIFE, перед `window.hrumChars = chars;`)
- Test: ручная проверка полного сценария

**Interfaces:**
- Consumes: `chars` и метод `setMood` из Task 10; контракт `POST /api/lead` из Task 6.
- Produces: полный пользовательский путь «форма → 200 → экран благодарности → redirect в бота».

- [ ] **Step 1: Дописать логику формы в `public/main.js`**

Вставить перед строкой `window.hrumChars = chars;`:

```js
  const form = document.getElementById('lead-form');
  const submitBtn = document.getElementById('submit-btn');
  const formError = document.getElementById('form-error');
  const thanks = document.getElementById('thanks');
  const thanksLink = document.getElementById('thanks-link');
  const renderedAt = Date.now();

  function setFieldError(name, message) {
    const input = form.elements[name];
    const field = input.closest('.field');
    const slot = form.querySelector(`[data-error-for="${name}"]`);
    field.classList.toggle('is-invalid', Boolean(message));
    slot.textContent = message || '';
  }

  function clearErrors() {
    for (const name of ['name', 'phone']) setFieldError(name, '');
    formError.hidden = true;
  }

  function isReady() {
    return form.elements.name.value.trim().length >= 2 &&
           form.elements.phone.value.replace(/\D/g, '').length >= 10;
  }

  // Существо смотрит на активное поле и радуется, когда форма заполнена.
  for (const name of ['name', 'phone']) {
    const input = form.elements[name];
    input.addEventListener('focus', () => {
      const b = input.getBoundingClientRect();
      for (const c of chars) c.lookAt(b.left + b.width / 2, b.top + b.height / 2);
    });
    input.addEventListener('input', () => {
      setFieldError(name, '');
      for (const c of chars) c.setMood(isReady() ? 'eager' : 'idle');
    });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors();
    submitBtn.disabled = true;
    submitBtn.textContent = 'Секунду…';

    try {
      const res = await fetch('/api/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.elements.name.value,
          phone: form.elements.phone.value,
          website: form.elements.website.value,
          renderedAt,
        }),
      });

      if (res.status === 400) {
        const data = await res.json();
        for (const [field, message] of Object.entries(data.fields || {})) {
          setFieldError(field, message);
        }
        for (const c of chars) c.setMood('sad');
        return;
      }

      if (res.status === 429) {
        formError.textContent = 'Слишком много заявок подряд. Попробуй через несколько минут.';
        formError.hidden = false;
        for (const c of chars) c.setMood('sad');
        return;
      }

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const { redirect } = await res.json();
      form.hidden = true;
      thanks.hidden = false;
      thanksLink.href = redirect;
      for (const c of chars) c.setMood('eager');
      setTimeout(() => { window.location.href = redirect; }, 1500);
      return;
    } catch (err) {
      formError.textContent = 'Не дошло. Проверь соединение и попробуй ещё раз.';
      formError.hidden = false;
      for (const c of chars) c.setMood('sad');
    } finally {
      // Кнопка возвращается в рабочее состояние, только если экран
      // благодарности не показан — иначе пользователь уже уходит в бота.
      if (thanks.hidden) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Забрать питомца в телеграм';
      }
    }
  });
```

- [ ] **Step 2: Проверить успешный сценарий**

Run: `npm run dev`, заполнить форму валидными данными, подождать больше 2 секунд после загрузки страницы, отправить.
Expected: показывается экран благодарности, через 1.5 секунды браузер уходит на `https://t.me/<bot>?start=<token>`. В консоли сервера — попытка отправки письма.

- [ ] **Step 3: Проверить сценарий ошибки валидации**

Ввести имя из одной буквы и телефон `123`, отправить.
Expected: оба поля подсвечены красным, под ними тексты ошибок, существо приняло грустный вид, кнопка снова активна, введённые данные не потеряны.

- [ ] **Step 4: Проверить сценарий недоступного сервера**

Остановить сервер, отправить форму.
Expected: сообщение «Не дошло. Проверь соединение и попробуй ещё раз.», кнопка активна.

- [ ] **Step 5: Коммит**

```bash
git add public/main.js
git commit -m "feat: lead form submission, thanks screen and telegram redirect"
```

---

### Task 12: Подключение ассетов персонажа и калибровка глаз

**Files:**
- Create: `public/assets/char.png`
- Create: `public/assets/pupil.png`
- Modify: `public/style.css` (селекторы `.eye`, `.eye--l`, `.eye--r`, `.lid`)
- Test: визуальная проверка

**Interfaces:**
- Consumes: DOM-контракт из Task 9, `lookAt` из Task 10.
- Produces: ничего для последующих задач.

Задача выполняется после того, как получены ассеты по требованиям раздела 3.3 спеки.

- [ ] **Step 1: Положить ассеты**

`public/assets/char.png` — существо целиком, глаза = пустые белки, PNG с альфой, ≥2000px по длинной стороне.
`public/assets/pupil.png` — зрачок, PNG с альфой, ~200px.

- [ ] **Step 2: Измерить позиции глаз**

Открыть `char.png` в любом редакторе, снять для левого и правого глаза: `left` и `top` центра в процентах от размеров изображения, а также диаметр глаза в процентах от ширины изображения.

- [ ] **Step 3: Подставить измеренные значения в `public/style.css`**

```css
.eye {
  position: absolute;
  z-index: 3;
  width: <диаметр>%;          /* например 13% */
  aspect-ratio: 1;
  top: <центр по вертикали минус половина диаметра>%;
  display: grid;
  place-items: center;
  overflow: hidden;
  border-radius: 50%;
}

.eye--l { left: <центр левого глаза минус половина диаметра>%; }
.eye--r { left: <центр правого глаза минус половина диаметра>%; }
```

- [ ] **Step 4: Подставить цвет века**

Пипеткой снять цвет тела вокруг глаз в `char.png` и заменить в правиле `.lid`:

```css
.lid {
  position: absolute;
  inset: -10%;
  background: <цвет тела вокруг глаза>;
  transform: scaleY(0);
  transform-origin: top;
}
```

- [ ] **Step 5: Проверить визуально**

Открыть страницу, поводить мышью вокруг существа, дождаться моргания.
Expected: зрачки не вылезают за пределы белков ни в одном положении курсора; при моргании веко полностью закрывает глаз и не даёт видимого шва с телом. Если шов виден — область вокруг глаз в генерации не плоская: вернуться к ассету, а не подгонять CSS.

- [ ] **Step 6: Коммит**

```bash
git add public/assets/char.png public/assets/pupil.png public/style.css
git commit -m "feat: character assets and calibrated eye positions"
```

---

### Task 13: Полный прогон тестов и сквозная ручная проверка

**Files:**
- Create: `README.md`
- Test: весь набор

**Interfaces:**
- Consumes: всё предыдущее.
- Produces: ничего.

- [ ] **Step 1: Прогнать весь набор тестов**

Run: `npm test`
Expected: PASS во всех файлах — `config`, `lead-schema`, `store`, `mail`, `mailer`, `lead-route`, `bot`.

- [ ] **Step 2: Проверить сборку**

Run: `npm run build && node dist/index.js`
Expected: сервер стартует из `dist/`, статика отдаётся, `/healthz` отвечает.

- [ ] **Step 3: Сквозная проверка с реальными кредами**

Заполнить `.env` реальными значениями: токен бота от `@BotFather`, Yandex-ящик и пароль приложения, `SITE_URL`, `AUTHOR_NAME`.
Отправить заявку через форму.
Expected, по пунктам:
1. Браузер ушёл на `t.me/<bot>?start=<token>`
2. Бот показал `🥚`, затем `🥚💥`, затем `🐣`, затем приветствие с именем из формы
3. На `superhumansmm@yandex.ru` пришло письмо; проверить и «Входящие», и «Спам»
4. В письме есть строка `Новая заявка с сайта <SITE_URL>`, строка `Автор: <ФИО>`, имя и телефон
5. Повторный `/start` в боте даёт «мы уже знакомы», а не второе вылупление

- [ ] **Step 4: Проверить на мобильном**

Открыть сайт с телефона в одной сети с машиной разработки (`http://<локальный-IP>:3000`).
Expected: одноколоночная вёрстка, форма заполняется, клавиатура не ломает layout, редирект открывает приложение Telegram, а не веб-версию.

- [ ] **Step 5: Написать `README.md`**

```markdown
# ХРУМ — лендинг, бот и уведомления

Двухэкранный лендинг вымышленного трекера привычек с формой заявок,
письмами на почту и Telegram-ботом, который встречает пользователя
после отправки формы и узнаёт его по имени.

## Стек

Node 20+, TypeScript, Fastify, grammY, better-sqlite3, nodemailer, vitest.
Фронтенд — ванильный HTML/CSS/JS без сборщика.

## Запуск

```bash
npm install
cp .env.example .env    # заполнить значения
npm run dev             # http://localhost:3000
```

## Тесты

```bash
npm test
```

Живых вызовов SMTP и Telegram API в тестах нет — оба замоканы.

## Как это работает

1. Форма шлёт `POST /api/lead`.
2. Сервер валидирует данные, отсекает ботов (honeypot, time-trap, rate-limit)
   и сохраняет заявку в SQLite, получая уникальный токен.
3. Уходит письмо на `superhumansmm@yandex.ru`. Если SMTP недоступен —
   заявка остаётся в статусе `pending`, фоновый таймер повторяет отправку
   раз в минуту, максимум 5 попыток.
4. Ответ содержит deep-link `https://t.me/<bot>?start=<token>`.
   Пользователь видит экран благодарности и через 1.5 секунды
   перенаправляется в бота.
5. Бот по токену находит заявку, показывает анимацию вылупления
   и здоровается по имени.

## Документы

- Дизайн-спека: `docs/superpowers/specs/2026-08-31-hrum-landing-design.md`
- План реализации: `docs/superpowers/plans/2026-08-31-hrum-landing.md`
- Деплой: `docs/deploy.md`
```

- [ ] **Step 6: Коммит**

```bash
git add README.md
git commit -m "docs: readme with setup, test and flow description"
```

---

### Task 14: Деплой на VPS

**Files:**
- Create: `deploy/hrum-landing.service`
- Create: `deploy/Caddyfile.snippet`
- Create: `docs/deploy.md`
- Test: проверка на живом домене

**Interfaces:**
- Consumes: собранный проект.
- Produces: работающий сайт на `https://<имя>.duckdns.org`.

**Внимание:** VPS `89.127.202.41` уже занят другими сервисами (Caddy на :80, xray, amnezia). Шаги 2 и 5 обязательны — без них есть риск задеть работающие сервисы.

- [ ] **Step 1: Зарегистрировать поддомен DuckDNS**

На `duckdns.org` войти, создать поддомен, указать IP `89.127.202.41`.
Проверить: `nslookup <имя>.duckdns.org` → возвращает нужный IP.

- [ ] **Step 2: Проверить, что порт 3000 свободен, и сделать бэкап Caddyfile**

```bash
ssh -i ~/.ssh/redpill_vps root@89.127.202.41 \
  'ss -tlnp | grep -E ":3000|:80|:443"; cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak.$(date +%F)'
```
Expected: порт 3000 не занят. Если занят — выбрать другой и синхронно поменять `PORT` в `.env` и `deploy/Caddyfile.snippet`.

- [ ] **Step 3: Создать `deploy/hrum-landing.service`**

```ini
[Unit]
Description=HRUM landing (site + telegram bot)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/hrum-landing
EnvironmentFile=/opt/hrum-landing/.env
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=5
User=root
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```

- [ ] **Step 4: Создать `deploy/Caddyfile.snippet`**

```
<имя>.duckdns.org {
    encode zstd gzip
    reverse_proxy localhost:3000
}
```

- [ ] **Step 5: Выкатить**

```bash
ssh -i ~/.ssh/redpill_vps root@89.127.202.41 'mkdir -p /opt/hrum-landing'
# с локальной машины, из корня проекта:
npm run build
scp -i ~/.ssh/redpill_vps -r dist public package.json package-lock.json \
    root@89.127.202.41:/opt/hrum-landing/
scp -i ~/.ssh/redpill_vps .env root@89.127.202.41:/opt/hrum-landing/.env
ssh -i ~/.ssh/redpill_vps root@89.127.202.41 \
    'cd /opt/hrum-landing && npm ci --omit=dev'
```

`npm ci --omit=dev` на сервере обязателен: `better-sqlite3` — нативный модуль, собранный под Windows бинарник на Linux не заработает.

- [ ] **Step 6: Подключить Caddy и systemd**

```bash
scp -i ~/.ssh/redpill_vps deploy/hrum-landing.service \
    root@89.127.202.41:/etc/systemd/system/hrum-landing.service
ssh -i ~/.ssh/redpill_vps root@89.127.202.41 \
    'systemctl daemon-reload && systemctl enable --now hrum-landing && systemctl status hrum-landing --no-pager'
```

Затем дописать содержимое `deploy/Caddyfile.snippet` в `/etc/caddy/Caddyfile`, проверить и перезагрузить:

```bash
ssh -i ~/.ssh/redpill_vps root@89.127.202.41 \
    'caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy'
```

Если `caddy validate` ругается — восстановить бэкап из шага 2 и разобраться, не трогая работающую конфигурацию.

- [ ] **Step 7: Проверить на живом домене**

Expected:
1. `https://<имя>.duckdns.org` открывается с валидным сертификатом
2. Заявка проходит, письмо доходит на `superhumansmm@yandex.ru`
3. Редирект открывает бота, бот здоровается по имени
4. `systemctl status hrum-landing` — active (running)
5. Существующие сервисы на сервере не пострадали: проверить, что остальные сайты в Caddy по-прежнему отвечают

- [ ] **Step 8: Написать `docs/deploy.md`**

Зафиксировать: адрес сервера, путь `/opt/hrum-landing`, имя юнита, где лежит `.env`, команды обновления:

```bash
npm run build
scp -i ~/.ssh/redpill_vps -r dist public root@89.127.202.41:/opt/hrum-landing/
ssh -i ~/.ssh/redpill_vps root@89.127.202.41 'systemctl restart hrum-landing'
```

И команду чтения логов: `journalctl -u hrum-landing -f`.

- [ ] **Step 9: Коммит**

```bash
git add deploy/hrum-landing.service deploy/Caddyfile.snippet docs/deploy.md
git commit -m "chore: systemd unit, caddy snippet and deploy runbook"
```

---

## Порядок выполнения и зависимости

Задачи 1–8 строго последовательны: каждая опирается на интерфейсы предыдущих.

Задачи 9–11 (фронтенд) зависят только от контракта `POST /api/lead` из задачи 6 — их можно делать параллельно с задачами 7–8.

Задача 12 блокируется ассетами персонажа и выполняется, когда они получены. Всё остальное до неё не блокируется: страница верстается и тестируется с битой картинкой.

Задачи 13 и 14 — последние, обе требуют реальных кредов из раздела «Открытые пункты» спеки.

## Данные, которые нужны до задач 13–14

Из раздела 9 спеки:

1. ФИО для `AUTHOR_NAME`
2. Имя бота и токен от `@BotFather` → `BOT_USERNAME`, `BOT_TOKEN`
3. Yandex-ящик и пароль приложения → `SMTP_USER`, `SMTP_PASS` (передаются файлом, не в переписке)
4. Имя поддомена DuckDNS → `SITE_URL`
5. Ассеты персонажа по требованиям раздела 3.3 спеки
