import { z } from 'zod';

export type LeadInput = { name: string; phone: string };

export type ValidationResult =
  | { ok: true; value: LeadInput }
  | { ok: false; fields: Record<string, string> };

/** Приводит любой человеческий ввод к +7XXXXXXXXXX или отдаёт null. */
export function normalizePhone(raw: string): string | null {
  const digits = String(raw).replace(/\D/g, '');
  let d = digits;

  if (d.length === 11 && (d.startsWith('8') || d.startsWith('7'))) {
    d = `7${d.slice(1)}`;
  } else if (d.length === 10) {
    d = `7${d}`;
  } else {
    return null;
  }

  return `+${d}`;
}

// Вырезаются только управляющие символы: пробелы и дефисы в именах
// вроде «Анна-Мария Ли» законны и должны выживать.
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
      fields[String(issue.path[0] ?? 'form')] = issue.message;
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

/** Honeypot и слишком быстрая отправка — два признака небраузерного клиента. */
export function detectSpam(
  raw: { website?: string; renderedAt?: number },
  now: number = Date.now(),
): boolean {
  if (typeof raw.website === 'string' && raw.website.trim() !== '') return true;
  if (typeof raw.renderedAt === 'number' && now - raw.renderedAt < 2000) return true;
  return false;
}
