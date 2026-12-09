import { sendLogToPostHog } from './posthogLogSink.js';
import type { LogEntry, LogLevel } from './posthogLogSink.js';

function log(level: LogLevel, message: string, context?: Record<string, unknown>): void {
  const entry: LogEntry = {
    level,
    message,
    timestamp: new Date().toISOString(),
    ...(context !== undefined ? { context } : {}),
  };
  let output: string;
  try {
    output = JSON.stringify(entry);
  } catch {
    // Fallback if context contains non-serializable values (circular refs, BigInt, etc.)
    output = JSON.stringify({ level, message, timestamp: entry.timestamp });
  }
  if (level === 'error') {
    console.error(output);
  } else if (level === 'warn') {
    console.warn(output);
  } else {
    // oxlint-disable-next-line no-console -- the logger writes info lines to stdout; the lint allow-list has only warn and error
    console.log(output);
  }
  try {
    sendLogToPostHog(entry);
  } catch {
    // A log call must never fail the request that made it.
  }
}

export const logger = {
  info: (msg: string, ctx?: Record<string, unknown>) => log('info', msg, ctx),
  warn: (msg: string, ctx?: Record<string, unknown>) => log('warn', msg, ctx),
  error: (msg: string, ctx?: Record<string, unknown>) => log('error', msg, ctx),
};
