// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { err, ok } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { designId } from '@/core/types';
import * as DesignerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store';
import { _resetDesignSaveGate } from '@/features/bin-designer/hooks/designSaveGate';
import { trackEvent } from '@/shared/analytics/posthog';
import { encodeDesignLink } from '@/shared/plan/designLink';
import { compactToolSets } from '@/shared/toolSets/linkedSets';
import type { ToolSetSpec } from '@/shared/types/toolSet';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { openDesignLink } from './openDesignLink';
import { toolSetStep } from './toolSetStep';

vi.mock('@/features/bin-designer/storage/DesignerStorage');
vi.mock('@/shared/analytics/posthog', { spy: true });

const t = (key: string): string => key;
const link = (params: object = { ...DEFAULT_BIN_PARAMS, width: 3 }): string =>
  expectOk(encodeDesignLink({ name: 'Screw tray', params }));
const toasts = (): string[] => useToastStore.getState().toasts.map((toast) => toast.message);

describe('openDesignLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
    _resetDesignSaveGate();
    useToastStore.setState({ toasts: [] });
    useDesignerStore.setState({ currentDesignId: 'open' });
    useDesignerStore.getState().setExportDialogOpen(false);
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

  it('opens a link from a phone as any other link, and counts it', async () => {
    window.history.replaceState({}, '', '/designer?from=phone#design=x');
    await openDesignLink(link(), t, () => true, null, 'phone');
    expect(useDesignerStore.getState().params.width).toBe(3);
    expect(window.location.search).toBe('?id=made');
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['design_link_opened', { from: 'phone' }]]);
    await openDesignLink(link(), t);
    expect(trackEvent).toHaveBeenLastCalledWith('design_link_opened', { from: 'other' });
    await openDesignLink('v1.bad', t, () => true, null, 'phone');
    expect(trackEvent).toHaveBeenCalledTimes(2);
  });

  it('opens the export dialog on the format of the link, after the design opens', async () => {
    await openDesignLink(link(), t, () => true, '3mf');
    const designer = useDesignerStore.getState();
    expect(designer.currentDesignId).toBe('made');
    expect(designer.ui.exportDialogOpen).toBe(true);
    expect(designer.exportFileNameConfig.format).toBe('3mf');
    expect(window.location.search).toBe('?id=made');
  });

  it('leaves the export dialog closed for a plain link, a bad link and a failed save', async () => {
    await openDesignLink(link(), t);
    expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
    await openDesignLink('v1.bad', t, () => true, 'stl');
    expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
    vi.mocked(DesignerStorage.saveDesign).mockResolvedValue(
      err({ code: 'QUOTA_EXCEEDED', message: 'full' } as never)
    );
    await openDesignLink(link(), t, () => true, 'stl');
    expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
  });

  it('keeps the open design when a setting of the link has the wrong type', async () => {
    await openDesignLink(link({ ...DEFAULT_BIN_PARAMS, label: { edges: 'x' } }), t);
    expect(DesignerStorage.saveDesign).not.toHaveBeenCalled();
    expect(DesignerStorage.setActiveDesignId).not.toHaveBeenCalled();
    expect(useDesignerStore.getState().currentDesignId).toBe('open');
    expect(window.location.hash).toBe('');
    expect(toasts()).toEqual(['binDesigner.invalidDesignFile']);
  });

  const sockets = {
    family: 'driveSocket',
    drive: '3/8',
    length: 'standard',
    sizes: ['8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19'],
  };

  it.each([
    [{}, [2.25, 3.39, 4.53]],
    [sockets, Array.from({ length: 12 }, () => 15)],
    [{ ...sockets, diametersMm: { '15': 20.2 } }, Array.from({ length: 12 }, () => 15)],
  ])('builds the pockets of a tool set that the link holds as a recipe', async (over, depths) => {
    const spec = {
      family: 'hexKey',
      units: 'metric',
      sizes: ['2', '3', '4'],
      style: 'flat',
      clearanceMm: 0.4,
      labelSizeMm: 5,
      fingerChannel: true,
      ...over,
    } as ToolSetSpec;
    let part = 0;
    const step = toolSetStep(
      {
        ...DEFAULT_BIN_PARAMS,
        width: 4,
        depth: 4,
        height: 6,
        style: 'solid',
        base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      },
      spec,
      {
        setId: 'S',
        partId: () => `S-${(part += 1)}`,
        names: { pocket: (size) => `${size} mm hex key`, channel: 'Finger channel' },
        printBedSize: 256,
        printBedDepth: undefined,
        halfGridMode: false,
      }
    );
    if (step.kind !== 'placed') throw new Error(`expected a placed step, got ${step.kind}`);
    const compact = compactToolSets(step.params);
    if (compact === null) throw new Error('expected a compact form');
    expect(compact.params.cutouts).toEqual([]);
    const short = expectOk(
      encodeDesignLink({ name: 'Hex tray', params: compact.params, toolSets: compact.sets })
    );

    await openDesignLink(short, t);

    const { params } = useDesignerStore.getState();
    expect(params.cutouts).toEqual(step.params.cutouts);
    expect(params.cutoutToolSets).toEqual({ S: spec });
    const pockets = params.cutouts.filter((c) => c.toolSetPart?.startsWith('pocket:'));
    expect(pockets.map((c) => c.cutDepth)).toEqual(depths);
    expect(params.cutouts.filter((c) => c.label !== '').map((c) => c.label)).toEqual(spec.sizes);
    const [saved] = vi.mocked(DesignerStorage.saveDesign).mock.calls[0];
    expect(saved.params?.cutouts).toEqual(step.params.cutouts);
    expect(saved.params?.cutoutToolSets).toEqual({ S: spec });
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
    // Past the decode, so the opener stands at its wait.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(DesignerStorage.saveDesign).not.toHaveBeenCalled();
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
    ['settings that the migration throws on', link({ ...DEFAULT_BIN_PARAMS, cutouts: {} })],
    [
      'a mesh that only another device holds',
      link({
        ...DEFAULT_BIN_PARAMS,
        cutouts: [
          {
            id: 'c1',
            shape: 'mesh',
            meshId: 'tool',
            x: 5,
            y: 5,
            width: 30,
            depth: 30,
            cutDepth: 10,
          },
        ],
        meshAssets: {
          tool: {
            name: 'Tool',
            hash: 'abc',
            triangleCount: 12,
            sizeMm: { x: 30, y: 30, z: 10 },
            bytes: 684,
          },
        },
      }),
    ],
    ['a grid unit past what the app takes', link({ ...DEFAULT_BIN_PARAMS, gridUnitMm: 5000 })],
  ])('keeps the open design for %s', async (_name, value) => {
    await openDesignLink(value, t);
    expect(DesignerStorage.saveDesign).not.toHaveBeenCalled();
    expect(useDesignerStore.getState().currentDesignId).toBe('open');
    expect(window.location.search).toBe('?id=open');
    expect(window.location.hash).toBe('');
    expect(toasts()).toEqual(['binDesigner.invalidDesignFile']);
  });

  it('opens a low-profile design with standard feet, as a design file does', async () => {
    const base = { ...DEFAULT_BIN_PARAMS.base, lowProfile: true };
    await openDesignLink(link({ ...DEFAULT_BIN_PARAMS, base }), t);
    const [saved] = vi.mocked(DesignerStorage.saveDesign).mock.calls[0];
    expect(saved.params?.base).not.toHaveProperty('lowProfile');
  });

  it('changes nothing when the designer closed before the save', async () => {
    await openDesignLink(link(), t, () => false);
    expect(DesignerStorage.saveDesign).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#design=x');
    expect(toasts()).toEqual([]);
  });

  it('keeps the editor and the address when the designer closes during the save', async () => {
    let current = true;
    vi.mocked(DesignerStorage.saveDesign).mockImplementation((design) => {
      current = false;
      return Promise.resolve(ok({ ...design, id: designId('made'), createdAt: '', updatedAt: '' }));
    });
    await openDesignLink(link(), t, () => current);
    expect(DesignerStorage.saveDesign).toHaveBeenCalledTimes(1);
    expect(useDesignerStore.getState().currentDesignId).toBe('open');
    expect(DesignerStorage.setActiveDesignId).not.toHaveBeenCalled();
    // The link left before the save, so a visit to this address saves no copy.
    expect(window.location.search).toBe('?id=open');
    expect(window.location.hash).toBe('');
    expect(toasts()).toEqual([]);
  });

  it('keeps the open design when the save fails', async () => {
    vi.mocked(DesignerStorage.saveDesign).mockResolvedValue(
      err({ code: 'QUOTA_EXCEEDED', message: 'full' } as never)
    );
    await openDesignLink(link(), t);
    expect(useDesignerStore.getState().currentDesignId).toBe('open');
    expect(window.location.search).toBe('?id=open');
    expect(window.location.hash).toBe('');
    expect(toasts()).toEqual(['header.saveFailed']);
  });
});
