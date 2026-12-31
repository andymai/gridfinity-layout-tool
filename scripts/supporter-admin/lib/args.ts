import { ALLOWANCE } from '../../../api/_lib/credits/economy.js';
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
  const microUsd = /^\d+(?:\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 1_000_000) : 0;
  if (microUsd < 1 || microUsd > ALLOWANCE.mostMicroUsd) {
    const most = ALLOWANCE.mostMicroUsd / 1_000_000;
    throw new Error(`--allowance expects dollars from 0.01 to ${most}, got "${value}"`);
  }
  return microUsd;
}

function keyOf(value: string): string {
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(value)) {
    throw new Error('--key expects 1 to 64 letters, digits, dots, dashes or underscores');
  }
  return value;
}

export function parseArgs(argv: readonly string[]): Args {
  const positional: string[] = [];
  let help = false;
  let key: string | null = null;
  let days = 0;
  let allowanceMicroUsd = 0;
  let monthly = false;
  let dryRun = false;
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') help = true;
    else if (arg === '--monthly') monthly = true;
    else if (arg === '--dry-run') dryRun = true;
    else if (arg.startsWith('--key=')) key = keyOf(arg.slice('--key='.length));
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
  if (key === null) throw new Error('grant expects --key=<a name for this grant>');
  if (days === 0 && allowanceMicroUsd === 0) throw new Error('grant expects --days or --allowance');
  if (monthly && allowanceMicroUsd === 0) throw new Error('--monthly goes with --allowance');
  return {
    help: false,
    command,
    grant: { userId, key, days, allowanceMicroUsd, monthly, dryRun },
  };
}
