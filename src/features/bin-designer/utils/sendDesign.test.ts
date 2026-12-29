// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams } from '@/features/bin-designer/types';
import { sendDesign } from '@/features/bin-designer/utils/sendDesign';
import { trackEvent } from '@/shared/analytics/posthog';
import type * as Posthog from '@/shared/analytics/posthog';
import { DESIGN_HASH_PREFIX, decodeDesignLink, designLinkFrom } from '@/shared/plan/designLink';
import { expectOk, resetAllStores } from '@/test/testUtils';

vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof Posthog>()),
  trackEvent: vi.fn(),
}));

const share = vi.fn<(data: ShareData) => Promise<void>>();
const writeText = vi.fn<(text: string) => Promise<void>>();
const t = (key: string): string => key;
const toasts = () =>
  useToastStore.getState().toasts.map(({ message, type }) => [type, message] as const);
const define = (name: string, value: unknown): void => {
  Object.defineProperty(navigator, name, { value, configurable: true });
};
const show = (params: Partial<BinParams>): void => {
  useDesignerStore.setState({
    designName: 'Screw tray',
    params: { ...DEFAULT_BIN_PARAMS, ...params },
  });
};

describe('sendDesign', () => {
  beforeEach(() => {
    resetAllStores();
    vi.mocked(trackEvent).mockClear();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useToastStore.setState({ toasts: [] });
    share.mockReset().mockResolvedValue();
    writeText.mockReset().mockResolvedValue();
    define('share', share);
    define('clipboard', { writeText });
    show({ width: 3 });
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('opens the share menu in the same task, with the settings on the screen', async () => {
    const sending = sendDesign(t);
    expect(share).toHaveBeenCalledTimes(1);
    await sending;
    const { title, url = '' } = share.mock.calls[0][0];
    expect(title).toBe('Screw tray');
    const link = new URL(url);
    expect(link.pathname).toBe('/designer');
    expect(designLinkFrom(link.search)).toBe('phone');
    const file = expectOk(await decodeDesignLink(link.hash.slice(DESIGN_HASH_PREFIX.length)));
    expect(JSON.parse(file)).toMatchObject({ name: 'Screw tray', params: { width: 3 } });
    expect(toasts()).toEqual([]);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['design_sent', { outcome: 'shared' }]]);
  });

  it.each([
    ['has no share menu', () => Reflect.deleteProperty(navigator, 'share')],
    ['refuses to share', () => share.mockRejectedValue(new DOMException('no', 'NotAllowedError'))],
  ])('copies the link when the browser %s', async (_name, arrange) => {
    arrange();
    await sendDesign(t);
    expect(writeText.mock.calls[0][0]).toContain('/designer?from=phone#design=');
    expect(toasts()).toEqual([['success', 'toast.linkCopied']]);
    expect(trackEvent).toHaveBeenCalledWith('design_sent', { outcome: 'copied' });
  });

  it('says so when the copy fails too', async () => {
    Reflect.deleteProperty(navigator, 'share');
    writeText.mockRejectedValue(new Error('denied'));
    await sendDesign(t);
    expect(toasts()).toEqual([['error', 'binDesigner.sendToComputer.failed']]);
    expect(trackEvent).toHaveBeenCalledWith('design_sent', { outcome: 'failed' });
  });

  it('shows no message when the person closes the share menu', async () => {
    share.mockRejectedValue(new DOMException('closed', 'AbortError'));
    await sendDesign(t);
    expect(writeText).not.toHaveBeenCalled();
    expect(toasts()).toEqual([]);
    expect(trackEvent).toHaveBeenCalledWith('design_sent', { outcome: 'cancelled' });
  });

  const model = {
    name: 'Tool',
    hash: 'abc',
    triangleCount: 12,
    sizeMm: { x: 30, y: 30, z: 10 },
    bytes: 684,
  };
  const noise = Array.from({ length: 4000 }, (_, i) => String((i * 2654435761) % 4294967296));
  it.each<[string, Partial<BinParams>]>([
    ['imported_model', { meshAssets: { tool: model } }],
    [
      'too_large',
      { compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: noise } },
    ],
  ])('opens no share menu for %s', async (outcome, params) => {
    show(params);
    await sendDesign(t);
    expect(share).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    expect(toasts()).toEqual([['error', 'binDesigner.sendToComputer.noLink']]);
    expect(trackEvent).toHaveBeenCalledWith('design_sent', { outcome });
  });
});
