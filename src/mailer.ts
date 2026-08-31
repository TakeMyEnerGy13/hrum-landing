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
  }) as Transport;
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
      // Заявка уже сохранена, поэтому сбой почты не теряет её:
      // либо следующий проход добьёт, либо она осядет как failed в логе.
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
