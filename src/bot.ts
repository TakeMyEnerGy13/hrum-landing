import { Bot, InputFile } from 'grammy';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Store } from './store.js';

const here = dirname(fileURLToPath(import.meta.url));

// Тот же файл отдаётся и сайтом, поэтому лежит в public.
const HELLO_PHOTO = resolve(here, '../public/assets/hrum-hello.jpg');

export type StartOutcome = {
  kind: 'welcome' | 'known' | 'anon';
  text: string;
};

export const HATCH_STEPS = ['🥚', '🥚💥', '🐣'] as const;

export type StartDeps = { store: Store; siteUrl: string };

/**
 * Решает, что ответить на /start. Вынесено из обработчика, чтобы все четыре
 * сценария проверялись без живого Telegram.
 */
export function resolveStart(
  deps: StartDeps,
  token: string | undefined,
  tgUserId: number,
): StartOutcome {
  const lead = token ? deps.store.findByToken(token) : undefined;

  if (!lead) {
    // Невалидный токен намеренно неотличим от отсутствующего:
    // так перебор токенов не даёт подсказок.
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
    const outcome = resolveStart(
      { store: deps.store, siteUrl: deps.siteUrl },
      token,
      ctx.from?.id ?? 0,
    );

    if (outcome.kind !== 'welcome') {
      await ctx.reply(outcome.text);
      return;
    }

    // Вылупление редактированием одного сообщения, а не тремя новыми:
    // эффект анимации есть, чат не засоряется.
    const message = await ctx.reply(HATCH_STEPS[0]);

    for (const frame of HATCH_STEPS.slice(1)) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await ctx.api.editMessageText(ctx.chat.id, message.message_id, frame);
    }

    await new Promise((r) => setTimeout(r, 600));

    // Вылупился — показываем самого ХРУМа. Если картинки на месте нет,
    // приветствие всё равно доходит текстом, просто без фото.
    if (existsSync(HELLO_PHOTO)) {
      await ctx.replyWithPhoto(new InputFile(HELLO_PHOTO), { caption: outcome.text });
    } else {
      await ctx.api.editMessageText(ctx.chat.id, message.message_id, outcome.text);
    }
  });

  bot.catch((err) => {
    console.error('[bot] error:', err);
  });

  return bot;
}
