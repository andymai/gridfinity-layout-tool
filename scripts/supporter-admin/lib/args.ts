import { ALLOWANCE, MICRO_USD_PER_USD } from '../../../api/_lib/credits/economy.js';
import type { HandGrant } from '../../../api/_lib/credits/handGrant.js';

export interface Args {
  readonly help: boolean;
  readonly command: string;
  readonly grant?: HandGrant;
}

const MAX_DAYS = 366;

function daysOf(value: string): number {
  const days = /^\d+$/.test(value) ? Number(value) : 0;
  if (days < 1 || days > MAX_DAYS)
    throw new Error(`--days expects 1 to ${MAX_DAYS}, got "${value}"`);
  return days;
}

function allowanceOf(value: string): number {
  const microUsd = /^\d+(?:\.\d{1,2})?$/.test(value)
    ? Math.round(Number(value) * MICRO_USD_PER_USD)
    : 0;
  if (microUsd < 1 || microUsd > ALLOWANCE.mostMicroUsd) {
    const most = ALLOWANCE.mostMicroUsd / MICRO_USD_PER_USD;
    throw new Error(`--allowance expects dollars from 0.01 to ${most}, got "${value}"`);
  }
  return microUsd;
}

function nameOf(flag: string, value: string): string {
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(value)) {
    throw new Error(`${flag} expects 1 to 64 letters, digits, dots, dashes or underscores`);
  }
  return value;
}

export function parseArgs(argv: readonly string[]): Args {
  const positional: string[] = [];
  let help = false;
  let key: string | undefined;
  let kofi: string | undefined;
  let days = 0;
  let allowanceMicroUsd = 0;
  let monthly = false;
  let dryRun = false;
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') help = true;
    else if (arg === '--monthly') monthly = true;
    else if (arg === '--dry-run') dryRun = true;
    else if (arg.startsWith('--key=')) key = nameOf('--key', arg.slice('--key='.length));
    else if (arg.startsWith('--kofi=')) kofi = nameOf('--kofi', arg.slice('--kofi='.length));
    else if (arg.startsWith('--days=')) days = daysOf(arg.slice('--days='.length));
    else if (arg.startsWith('--allowance=')) {
      allowanceMicroUsd = allowanceOf(arg.slice('--allowance='.length));
    } else if (arg.startsWith('-')) throw new Error(`Unknown flag: ${arg}`);
    else positional.push(arg);
  }
  const [command = '', userId = '', ...more] = positional;
  if (help || command === '') return { help: true, command };
  if (command !== 'grant') throw new Error(`Unknown command: ${command}`);
  if (userId === '') throw new Error('grant expects an account id');
  if (more.length > 0) throw new Error('grant expects one account id');
  if (key === undefined && kofi === undefined) {
    throw new Error('grant expects --key=<a name for this grant> or --kofi=<transaction id>');
  }
  if (key !== undefined && kofi !== undefined) {
    throw new Error('grant expects --key or --kofi, not both');
  }
  if (kofi !== undefined && days > 0 && allowanceMicroUsd > 0) {
    throw new Error('a grant with --kofi gives one of --days and --allowance');
  }
  if (days === 0 && allowanceMicroUsd === 0) throw new Error('grant expects --days or --allowance');
  if (monthly && allowanceMicroUsd === 0) throw new Error('--monthly goes with --allowance');
  return {
    help: false,
    command,
    grant: {
      userId,
      ...(kofi === undefined ? { key } : { kofi }),
      days,
      allowanceMicroUsd,
      monthly,
      dryRun,
    },
  };
}
