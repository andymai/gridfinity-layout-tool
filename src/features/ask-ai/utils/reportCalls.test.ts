// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreparedCall } from '@/agent/client/session';
import { SEND_REPORT, sendReportData } from '@/agent/contract';
import type { Report } from '@/agent/contract';
import { useSettingsStore } from '@/core/store/settings';
import { resetAllStores } from '@/test/testUtils';
import { applyReportCall, isReportCall, prepareReportCall, reportData } from './reportCalls';
import type { ReportDelivery } from './askAiChat';

const t = (key: string): string => key;
const report: Report = { kind: 'request', text: 'Mark a bin as printed.' };
const send = vi.fn<(callId: string, sent: Report) => Promise<ReportDelivery>>();
const prepare = (input: unknown = report): PreparedCall =>
  prepareReportCall({ id: 'toolu_r', name: SEND_REPORT, input }, t);
const apply = async (card: PreparedCall): Promise<unknown> => {
  const data = await applyReportCall(card, send);
  expect(sendReportData.safeParse(data).success).toBe(true);
  return data;
};
const share = (analyticsEnabled: boolean): void =>
  useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, analyticsEnabled } }));

beforeEach(() => {
  resetAllStores();
  send.mockReset().mockResolvedValue('sent');
  share(true);
});

describe('a report to the developers', () => {
  it('waits on a card with the exact text, and sends that text once', async () => {
    const card = prepare();
    expect(card).toMatchObject({ kind: 'change', unavailable: false });
    expect(card.title).toBe('askAi.report.request');
    expect(card.settled).toBeUndefined();
    expect(isReportCall(card)).toBe(true);
    expect(reportData(card)).toMatchObject(report);
    expect(send).not.toHaveBeenCalled();
    expect(await apply(card)).toEqual({ outcome: 'sent' });
    expect(send.mock.calls).toEqual([['toolu_r', report]]);
  });

  it('names a problem as one', () => {
    expect(prepare({ kind: 'problem', text: 'It froze.' }).title).toBe('askAi.report.problem');
  });

  it('refuses at once an input that the app cannot send', () => {
    expect(prepare({ kind: 'problem', text: '' }).settled).toMatchObject({ outcome: 'refused' });
  });

  // The privacy page says that Ask AI sends PostHog nothing with the setting off.
  it('shows no card while the reader shares nothing, and names the setting', () => {
    share(false);
    expect(prepare().settled).toEqual({
      outcome: 'refused',
      reason: expect.stringContaining('Help improve suggestions') as unknown,
    });
  });

  // An answer after a refusal links only to this site, so a link to the forum would show as text.
  it('names the button of the app that takes a report by hand', async () => {
    const byHand = expect.stringContaining('Feedback in the header') as unknown;
    send.mockResolvedValue('refused');
    expect(await apply(prepare())).toMatchObject({ reason: byHand });
    share(false);
    expect(prepare().settled).toMatchObject({ reason: byHand });
  });

  it('sends nothing when the reader stopped sharing after the card showed', async () => {
    const card = prepare();
    share(false);
    expect(await apply(card)).toMatchObject({ outcome: 'refused', tried: true });
    expect(send).not.toHaveBeenCalled();
  });

  it('claims nothing about a report that got no clear answer', async () => {
    send.mockResolvedValue('unconfirmed');
    expect(await apply(prepare())).toEqual({ outcome: 'unconfirmed' });
  });

  it('never says sent for a report that did not arrive', async () => {
    send.mockResolvedValue('refused');
    expect(await apply(prepare())).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('did not arrive') as unknown,
      tried: true,
    });
  });
});
