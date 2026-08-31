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
  retryPending(now?: number): Promise<void>;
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
    // Без явных таймаутов зависший SMTP держит соединение минутами.
    // Заявка уже сохранена, поэтому лучше быстро сдаться и уйти в ретрай.
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 15_000,
  }) as Transport;
}

export function createMailer(deps: MailerDeps): Mailer {
  const maxAttempts = deps.maxAttempts ?? 5;

  // Заявки, письма по которым отправляются прямо сейчас. Статус в базе всё
  // это время остаётся pending, поэтому без такой отметки фоновый ретрай
  // подхватывал ту же заявку и заказчик получал два одинаковых письма.
  const inFlight = new Set<number>();

  async function deliver(lead: LeadRow): Promise<MailStatus> {
    if (inFlight.has(lead.id)) return lead.mail_status;
    inFlight.add(lead.id);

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
      // Заявка уже сохранена, поэтому сбой почты не теряет её: она остаётся
      // в очереди. Статус failed больше не терминальный — он лишь означает,
      // что быстрые попытки исчерпаны и следующая будет нескоро.
      const status: MailStatus = attempts >= maxAttempts ? 'failed' : 'pending';
      deps.store.setMailStatus(lead.id, status, attempts);

      if (status === 'failed') {
        console.error(
          `[mail] ALERT lead ${lead.id} (${lead.name}, ${lead.phone}) не доставлен ` +
            `за ${attempts} попыток, ждёт следующего захода:`,
          err,
        );
      } else {
        console.error(`[mail] lead ${lead.id} attempt ${attempts} failed:`, err);
      }
      return status;
    } finally {
      inFlight.delete(lead.id);
    }
  }

  async function retryPending(now: number = Date.now()): Promise<void> {
    for (const lead of deps.store.pendingMail(maxAttempts)) {
      await deliver(lead);
    }
    // Заявки, отложенные после исчерпания быстрых попыток: их черёд приходит
    // реже, но они не выпадают из очереди навсегда.
    for (const lead of deps.store.dueForRetry(now)) {
      await deliver(lead);
    }
  }

  return { deliver, retryPending };
}
