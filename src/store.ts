import Database from 'better-sqlite3';
import { nanoid } from 'nanoid';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { LeadInput } from './lead-schema.js';

export type MailStatus = 'sent' | 'pending' | 'failed';

/** Пауза перед тем, как вернуть в очередь заявку, исчерпавшую быстрые попытки. */
const RETRY_BACKOFF_MS = 60 * 60 * 1000;

export type LeadRow = {
  id: number;
  name: string;
  phone: string;
  token: string;
  tg_user_id: number | null;
  claimed_at: string | null;
  mail_status: MailStatus;
  mail_attempts: number;
  mail_last_attempt: string | null;
  created_at: string;
  ip: string | null;
};

export type Store = {
  insertLead(input: LeadInput & { ip?: string }): LeadRow;
  findByToken(token: string): LeadRow | undefined;
  markClaimed(token: string, tgUserId: number): boolean;
  setMailStatus(id: number, status: MailStatus, attempts: number): void;
  pendingMail(maxAttempts: number): LeadRow[];
  dueForRetry(now: number): LeadRow[];
  countUndelivered(): number;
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

  // Колонка добавлена позже схемы, поэтому ставится отдельно:
  // на уже работающей базе CREATE TABLE IF NOT EXISTS её не создаст.
  const columns = db.prepare('PRAGMA table_info(leads)').all() as { name: string }[];
  if (!columns.some((c) => c.name === 'mail_last_attempt')) {
    db.exec('ALTER TABLE leads ADD COLUMN mail_last_attempt TEXT');
  }

  const insert = db.prepare(
    `INSERT INTO leads (name, phone, token, created_at, ip)
     VALUES (@name, @phone, @token, @created_at, @ip)`,
  );
  const byToken = db.prepare('SELECT * FROM leads WHERE token = ?');
  const byId = db.prepare('SELECT * FROM leads WHERE id = ?');
  // Условие claimed_at IS NULL делает повторный /start безопасным:
  // второй раз запрос просто не найдёт строку и вернёт 0 изменений.
  const claim = db.prepare(
    `UPDATE leads SET tg_user_id = ?, claimed_at = ?
     WHERE token = ? AND claimed_at IS NULL`,
  );
  const status = db.prepare(
    `UPDATE leads SET mail_status = ?, mail_attempts = ?, mail_last_attempt = ?
     WHERE id = ?`,
  );
  const pending = db.prepare(
    `SELECT * FROM leads
     WHERE mail_status = 'pending' AND mail_attempts < ?
     ORDER BY id ASC LIMIT 20`,
  );
  // Заявки, которые исчерпали быстрые попытки, но всё ещё не доставлены.
  // Пауза растёт с числом попыток, чтобы не долбить лежащий SMTP.
  const stale = db.prepare(
    `SELECT * FROM leads
     WHERE mail_status = 'failed'
       AND (mail_last_attempt IS NULL OR mail_last_attempt <= ?)
     ORDER BY id ASC LIMIT 20`,
  );
  const undelivered = db.prepare(
    `SELECT COUNT(*) AS n FROM leads WHERE mail_status <> 'sent'`,
  );

  return {
    insertLead(input) {
      const token = nanoid(16);
      const info = insert.run({
        name: input.name,
        phone: input.phone,
        token,
        created_at: new Date().toISOString(),
        ip: input.ip ?? null,
      });
      return byId.get(Number(info.lastInsertRowid)) as LeadRow;
    },

    findByToken(token) {
      return byToken.get(token) as LeadRow | undefined;
    },

    markClaimed(token, tgUserId) {
      return claim.run(tgUserId, new Date().toISOString(), token).changes > 0;
    },

    setMailStatus(id, mailStatus, attempts) {
      status.run(mailStatus, attempts, new Date().toISOString(), id);
    },

    pendingMail(maxAttempts) {
      return pending.all(maxAttempts) as LeadRow[];
    },

    dueForRetry(now) {
      // Час на попытку сверх быстрых, но не дольше суток между заходами.
      const threshold = new Date(now - RETRY_BACKOFF_MS).toISOString();
      return stale.all(threshold) as LeadRow[];
    },

    countUndelivered() {
      return (undelivered.get() as { n: number }).n;
    },

    close() {
      db.close();
    },
  };
}
