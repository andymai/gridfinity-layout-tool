import { loadAnalyticsData, saveAnalyticsData } from './identity';
import { isAnalyticsActive } from './init';
import { trackEvent } from './trackEvent';

const MAX_PER_DAY = 10;

/** The body of a `csp-violation` report, which lib.dom doesn't type. */
interface CspViolationReportBody extends ReportBody {
  effectiveDirective: string;
  blockedURL: string | null;
  sourceFile: string | null;
}

/** A path on this site, an origin elsewhere, or a word such as `inline`: never a query. */
function withoutDetails(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (!/^(?:https?|wss?):$/.test(parsed.protocol)) return parsed.protocol.slice(0, -1);
  return parsed.origin === window.location.origin ? parsed.pathname : parsed.origin;
}

function send(directive: string, blockedUrl: string | null, sourceFile: string | null): void {
  if (!isAnalyticsActive()) return;
  const blocked = withoutDetails(blockedUrl ?? '');
  const source = withoutDetails(sourceFile ?? '');
  if (blocked.endsWith('-extension') || source.endsWith('-extension')) return;

  const today = new Date().toISOString().slice(0, 10);
  const data = loadAnalyticsData();
  const sent = data.cspViolationsDay === today ? data.cspViolations : [];
  const key = `${directive} ${blocked} ${source}`;
  if (sent.length >= MAX_PER_DAY || sent.includes(key)) return;
  saveAnalyticsData({ ...data, cspViolationsDay: today, cspViolations: [...sent, key] });
  trackEvent('csp_violation', { directive, blocked, source });
}

/**
 * Sends what the report-only Content-Security-Policy would block, once a day
 * per browser for each directive, address and source. Chrome hands the buffered
 * observer the violations from before this runs, such as an inline script, and
 * the event covers browsers that don't observe this report type.
 */
export function listenForCspViolations(): void {
  try {
    document.addEventListener('securitypolicyviolation', (event) => {
      send(event.effectiveDirective, event.blockedURI, event.sourceFile);
    });
    if (typeof ReportingObserver === 'undefined') return;
    new ReportingObserver(
      (reports) => {
        for (const { body } of reports) {
          const { effectiveDirective, blockedURL, sourceFile } = body as CspViolationReportBody;
          send(effectiveDirective, blockedURL, sourceFile);
        }
      },
      { types: ['csp-violation'], buffered: true }
    ).observe();
  } catch {
    // Fail silently
  }
}
