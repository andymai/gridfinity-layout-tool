// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams } from '@/features/bin-designer/types';
import { sendDesign } from '@/features/bin-designer/utils/sendDesign';
import { trackEvent } from '@/shared/analytics/posthog';
import { DESIGN_HASH_PREFIX, decodeDesignLink, designLinkFrom } from '@/shared/plan/designLink';
import { expectOk, resetAllStores } from '@/test/testUtils';

vi.mock('@/shared/analytics/posthog', { spy: true });

const share = vi.fn<(data: ShareData) => Promise<void>>();
const writeText = vi.fn<(text: string) => Promise<void>>();
const t = (key: string): string => key;
const toasts = () => useToastStore.getState().toasts.map(({ message, type }) => [type, message]);
const show = (params: Partial<BinParams>): void => {
  const designName = 'Screw tray';
  useDesignerStore.setState({ designName, params: { ...DEFAULT_BIN_PARAMS, ...params } });
};

describe('sendDesign', () => {
  beforeEach(() => {
    resetAllStores();
    vi.mocked(trackEvent).mockClear();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    share.mockReset().mockResolvedValue();
    writeText.mockReset().mockResolvedValue();
    Object.assign(navigator, { share, clipboard: { writeText } });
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

  const noMenu = () => Reflect.deleteProperty(navigator, 'share');
  const refuse = (name: string) => () => share.mockRejectedValue(new DOMException('', name));
  const noCopy = () => noMenu() && writeText.mockRejectedValue(new Error('denied'));
  const copied = ['success', 'toast.linkCopied'];
  it.each([
    ['there is no share menu', noMenu, 'copied', 1, [copied]],
    ['the share menu fails', refuse('NotAllowedError'), 'copied', 1, [copied]],
    ['the copy fails too', noCopy, 'failed', 1, [['error', 'community.detail.shareFailed']]],
    ['the person closes the share menu', refuse('AbortError'), 'cancelled', 0, []],
  ])('gives the right outcome when %s', async (_name, arrange, outcome, copies, messages) => {
    arrange();
    await sendDesign(t);
    expect(writeText).toHaveBeenCalledTimes(copies);
    for (const [url] of writeText.mock.calls) expect(url).toContain('?from=phone#design=');
    expect(toasts()).toEqual(messages);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['design_sent', { outcome }]]);
  });

  const sizeMm = { x: 30, y: 30, z: 10 };
  const model = { name: 'Tool', hash: 'abc', triangleCount: 12, sizeMm, bytes: 684 };
  const compartmentTexts = Array.from({ length: 4000 }, (_, i) => String(Math.sin(i)));
  const { compartments } = DEFAULT_BIN_PARAMS;
  it.each<[string, Partial<BinParams>]>([
    ['imported_model', { meshAssets: { tool: model } }],
    ['too_large', { compartments: { ...compartments, compartmentTexts } }],
  ])('opens no share menu for %s', async (outcome, params) => {
    show(params);
    await sendDesign(t);
    expect(share).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    expect(toasts()).toEqual([['error', 'binDesigner.sendToComputer.noLink']]);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['design_sent', { outcome }]]);
  });
});
