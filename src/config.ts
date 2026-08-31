import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  SITE_URL: z.string().url(),
  AUTHOR_NAME: z.string().min(1),
  BOT_TOKEN: z.string().min(1),
  // Имя бота нужно только для сборки deep-link, поэтому @ здесь лишний.
  BOT_USERNAME: z.string().min(1).transform((s) => s.replace(/^@/, '')),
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
