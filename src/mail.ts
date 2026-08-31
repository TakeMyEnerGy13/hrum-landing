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

// Переводы строк в теме письма позволяют дописать свои заголовки,
// поэтому в subject они схлопываются в пробел.
function singleLine(s: string): string {
  return s.replace(/[\r\n]+/g, ' ').trim();
}

function formatMoscow(date: Date): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function renderLeadEmail(input: LeadEmailInput): RenderedEmail {
  const humanPhone = formatPhoneHuman(input.phone);
  const when = `${formatMoscow(input.createdAt)} (МСК)`;

  const subject = singleLine(
    `Новая заявка с сайта ХРУМ — ${input.name}, ${input.phone}`,
  );

  const text = [
    `Новая заявка с сайта ${input.siteUrl}`,
    '',
    `Автор: ${input.authorName}`,
    '',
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
