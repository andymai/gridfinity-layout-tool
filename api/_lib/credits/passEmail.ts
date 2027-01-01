import type { Redis } from 'ioredis';
import { PostHog } from 'posthog-node';
import { APP_NAME, emailHtml, emailText } from '../email/layout.js';
import type { EmailParts } from '../email/layout.js';
import { logger } from '../logger.js';
import { creditPaymentKey, userProfileKey } from '../redisKeys.js';
import { DAY_MS } from './economy.js';
import { verifiedEmailOf } from './kofiRewards.js';
import { supporterOf } from './ledger.js';

const POSTHOG_HOST = 'https://us.i.posthog.com';
const FROM = 'Gridfinity Layout Tool <hello@mail.gridfinitylayouttool.com>';
const SUPPORT = 'support@gridfinitylayouttool.com';
const APP_URL = 'https://gridfinitylayouttool.com';
const TEMPLATE_KEY = 'pass-active';

interface PassSale {
  /** Stripe's ID of the payment. */
  readonly id: string;
  readonly userId: string;
}

const endDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });

export function passEmailParts(days: number, until: number): EmailParts {
  // The day is in UTC, so it can be one off for the buyer: the text says `about`.
  // No-break spaces, so that a phone does not split the date.
  const added = days === 1 ? '1 day' : `${days} days`;
  const end = endDate.format(until).replaceAll(' ', '\u00a0');
  return {
    preview: `We added ${added} to your account. Your pass runs until about ${end}.`,
    bin: `+${added}`,
    title: 'Your AI Pass is active',
    lead: `Thank you! It runs until about ${end}.`,
    rows: [
      ['Trace with AI', 'Take a photo of your tools, and get their outlines for a bin.'],
      [
        'Ask AI',
        'Ask about your layout or bin, and apply the changes that it proposes. Deep, for big changes and the hardest questions, is included.',
      ],
    ],
    button: { label: `Open ${APP_NAME}`, url: APP_URL },
    notes: [
      'Sign in with the account you used to buy it. It does not renew.',
      'Your Stripe receipt comes separately. Reply here if something is wrong.',
    ],
    reason: 'You got this email because you bought an AI Pass.',
  };
}

/** PostHog's answer is in the result: this does not throw when PostHog refuses the email. */
export function sendPassEmail(
  sale: PassSale & { readonly to: string; readonly days: number; readonly until: number }
): ReturnType<PostHog['emails']['send']> {
  const parts = passEmailParts(sale.days, sale.until);
  const posthog = new PostHog(process.env.VITE_PUBLIC_POSTHOG_KEY ?? '', {
    host: POSTHOG_HOST,
    secretKey: process.env.POSTHOG_PROJECT_SECRET_API_KEY,
    enableLocalEvaluation: false,
  });
  return posthog.emails.send({
    templateKey: TEMPLATE_KEY,
    from: FROM,
    replyTo: SUPPORT,
    to: sale.to,
    distinctId: sale.userId,
    subject: `Your AI Pass for ${APP_NAME} is active`,
    html: emailHtml(parts),
    text: emailText(parts),
    idempotencyKey: `${TEMPLATE_KEY}:${sale.id}`,
    maxRetries: 1,
  });
}

/**
 * Tells the buyer that the pass is on the account. It never throws: the payment
 * counts already, and an error would make Stripe send the event again.
 */
export async function emailPassBuyer(redis: Redis, sale: PassSale): Promise<void> {
  try {
    const to = verifiedEmailOf(await redis.get(userProfileKey(sale.userId)));
    const until = (await supporterOf(redis, sale.userId))?.boughtUntil;
    // Less than the days that were bought when a refund of a part came first.
    const given = Number(await redis.hget(creditPaymentKey(sale.id), 'given'));
    const days = Math.round(given / DAY_MS);
    if (to === null || until === undefined || days < 1) return;
    const { id, userId } = sale;
    const { error } = await sendPassEmail({ id, userId, to, days, until });
    // Not the message: PostHog writes it, and the logs must hold no address.
    if (error) {
      logger.error('The AI Pass email was not sent', {
        code: error.code,
        status: error.statusCode,
        payment: sale.id,
      });
    }
  } catch (caught) {
    // Not the message: that of a JSON error quotes the profile, and the address with it.
    logger.error('The AI Pass email failed', {
      error: caught instanceof Error ? caught.name : typeof caught,
      payment: sale.id,
    });
  }
}
