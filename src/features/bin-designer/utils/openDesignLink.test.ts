// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { err, ok } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { designId } from '@/core/types';
import * as DesignerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store';
import { _resetDesignSaveGate } from '@/features/bin-designer/hooks/designSaveGate';
import { encodeDesignLink } from '@/shared/plan/designLink';
import { expectOk } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { openDesignLink } from './openDesignLink';

vi.mock('@/features/bin-designer/storage/DesignerStorage');

const t = (key: string): string => key;
const link = (params: object = { ...DEFAULT_BIN_PARAMS, width: 3 }): string =>
  expectOk(encodeDesignLink({ name: 'Screw tray', params }));
const toasts = (): string[] => useToastStore.getState().toasts.map((toast) => toast.message);

describe('openDesignLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _resetDesignSaveGate();
    useToastStore.setState({ toasts: [] });
    useDesignerStore.setState({ currentDesignId: 'open' });
    window.history.replaceState({}, '', '/designer#design=x');
    vi.mocked(DesignerStorage.saveDesign).mockImplementation((design) =>
      Promise.resolve(
        ok({
          ...design,
          id: designId('made'),
          createdAt: '2026-12-04T00:00:00.000Z',
          updatedAt: '2026-12-04T00:00:00.000Z',
        })
      )
    );
  });

  it('saves the design as a new one, opens it and leaves the link', async () => {
    await openDesignLink(link(), t);
    const [saved] = vi.mocked(DesignerStorage.saveDesign).mock.calls[0];
    expect(saved.name).toBe('Screw tray');
    expect(saved.params?.width).toBe(3);
    expect(saved).not.toHaveProperty('id');
    expect(useDesignerStore.getState().currentDesignId).toBe('made');
    expect(DesignerStorage.setActiveDesignId).toHaveBeenCalledWith('made');
    expect(window.location.search).toBe('?id=made');
    expect(window.location.hash).toBe('');
    expect(toasts()).toEqual(['binDesigner.importDesignSuccess']);
  });

  it('cuts a name that is too long', async () => {
    await openDesignLink(
      expectOk(encodeDesignLink({ name: 'x'.repeat(500), params: DEFAULT_BIN_PARAMS })),
      t
    );
    expect(vi.mocked(DesignerStorage.saveDesign).mock.calls[0][0].name).toHaveLength(64);
  });

  it('waits for the startup load before it opens the link', async () => {
    useDesignerStore.setState({ currentDesignId: null });
    const opening = openDesignLink(link(), t);
    await vi.waitFor(() => expect(DesignerStorage.saveDesign).not.toHaveBeenCalled());
    useDesignerStore.setState({ currentDesignId: 'remembered' });
    await opening;
    expect(DesignerStorage.saveDesign).toHaveBeenCalledTimes(1);
    expect(useDesignerStore.getState().currentDesignId).toBe('made');
  });

  it.each([
    ['a damaged link', 'v1.AAAA'],
    ['a link from a newer app', 'v2.AAAA'],
    ['settings that a file import refuses', link({ width: -1 })],
    ['a size past what the designer makes', link({ ...DEFAULT_BIN_PARAMS, width: 400 })],
    ['a grid unit past what the app takes', link({ ...DEFAULT_BIN_PARAMS, gridUnitMm: 5000 })],
  ])('keeps the open design for %s', async (_name, value) => {
    await openDesignLink(value, t);
    expect(DesignerStorage.saveDesign).not.toHaveBeenCalled();
    expect(useDesignerStore.getState().currentDesignId).toBe('open');
    expect(window.location.search).toBe('?id=open');
    expect(window.location.hash).toBe('');
    expect(toasts()).toEqual(['binDesigner.invalidDesignFile']);
  });

  it('keeps the open design when the save fails', async () => {
    vi.mocked(DesignerStorage.saveDesign).mockResolvedValue(
      err({ code: 'QUOTA_EXCEEDED', message: 'full' } as never)
    );
    await openDesignLink(link(), t);
    expect(useDesignerStore.getState().currentDesignId).toBe('open');
    expect(toasts()).toEqual(['header.saveFailed']);
  });
});
