import { GIFT_SUPPORTER_DAYS } from '../../api/_lib/credits/economy.js';
import { handGrant, handGrantLines } from '../../api/_lib/credits/handGrant.js';
import { handLink, handLinkDone, handLinkLines } from '../../api/_lib/credits/handLink.js';
import { loadEnv, requireEnv } from '../sync-admin/lib/env.js';
import { connect } from '../sync-admin/lib/redis.js';
import { parseArgs, type Args } from './lib/args.js';

const HELP = `supporter-admin: gives Supporter time or AI allowance to one account by hand,
and links a Ko-fi address to one

Usage:
  pnpm supporter-admin grant <account id> --kofi=<transaction id> [--days=<n> | --allowance=<dollars>] [flags]
  pnpm supporter-admin grant <account id> --key=<name> [--days=<n>] [--allowance=<dollars>] [flags]
  pnpm supporter-admin link <account id> --kofi=<transaction id> [--dry-run]
  pnpm supporter-admin unlink <account id> [--dry-run]

grant:
  --kofi=<transaction id>  The Ko-fi transaction that the grant is for, exactly as Ko-fi
                        shows it. The grant and the automatic reward of that payment
                        then give one time together, whichever comes first. One
                        transaction gives days or an allowance, not both.
  --key=<name>          Names a grant with no Ko-fi payment. The same key gives the
                        same thing one time only, however often it runs.
  --days=<n>            Supporter days, added after the ones that still run.
  --allowance=<dollars> AI allowance, as a gift gives it. With no days it makes a
                        Supporter with no end date until it is used up.
  --monthly             The allowance counts as a membership payment: ${GIFT_SUPPORTER_DAYS} days from now.

link, for a supporter who pays on Ko-fi from an address that the app account does not have:
  --kofi=<transaction id>  Any payment from that address that did not reach an account.
                        The account gets what waits under the address, and each later
                        payment from it. A payment that a grant with --kofi gave
                        before adds nothing.

unlink ends every link of the account for later payments. What landed stays.

All:
  --dry-run             Reads the account and prints what a run would do. Writes nothing.
  --help                Show this message

Examples:
  pnpm supporter-admin grant 589314dfbe7f... --kofi=00000000-1111-... --days=30 --dry-run
  pnpm supporter-admin grant 589314dfbe7f... --kofi=00000000-1111-... --days=30
  pnpm supporter-admin grant 589314dfbe7f... --key=thanks-1 --allowance=2.50
  pnpm supporter-admin link 589314dfbe7f... --kofi=00000000-1111-... --dry-run
`;

async function main(): Promise<number> {
  let args: Args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 2;
  }
  if (args.help || !(args.grant ?? args.link)) {
    process.stdout.write(HELP);
    return 0;
  }

  loadEnv();
  const host = requireEnv('REDIS_URL').match(/@([^:/]+)/)?.[1] ?? '<unknown>';
  process.stderr.write(`supporter-admin, Redis: ${host}\n`);

  const redis = connect();
  try {
    if (args.link) {
      const report = await handLink(redis, args.link);
      process.stdout.write(handLinkLines(args.link, report).join('\n') + '\n');
      return handLinkDone(report) ? 0 : 1;
    }
    if (!args.grant) return 2;
    const report = await handGrant(redis, args.grant);
    process.stdout.write(handGrantLines(args.grant, report).join('\n') + '\n');
    return report.account ? 0 : 1;
  } finally {
    redis.disconnect();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err: unknown) => {
    console.error(err);
    process.exit(2);
  });
