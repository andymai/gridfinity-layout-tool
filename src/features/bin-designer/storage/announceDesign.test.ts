// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { designId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { loadRegistry } from '@/features/bin-designer/store/customBinRegistry';
import type { SavedDesign } from '@/features/bin-designer/types';
import { onSyncEvent } from '@/shared/events/syncEventBus';
import type { DesignSavedEvent } from '@/shared/events/syncEventBus';
import { announceSavedDesign } from './announceDesign';

const design = (over: Partial<SavedDesign>): SavedDesign => ({
  id: designId('pegs'),
  name: 'Pegs',
  params: { ...DEFAULT_BIN_PARAMS, width: 3, depth: 2, height: 4 },
  thumbnail: null,
  createdAt: '',
  updatedAt: '',
  exportFileNameConfig: null,
  ...over,
});

describe('announceSavedDesign', () => {
  beforeEach(() => localStorage.clear());

  it('registers a bin design and sends its size to the linked bins', () => {
    const seen: DesignSavedEvent[] = [];
    const stop = onSyncEvent<DesignSavedEvent>('design-saved', (event) => seen.push(event));
    announceSavedDesign(design({}));
    stop();
    expect(loadRegistry()).toMatchObject([{ id: 'pegs', width: 3, depth: 2, height: 4 }]);
    expect(seen).toEqual([
      { type: 'design-saved', designId: 'pegs', dimensions: { width: 3, depth: 2, height: 4 } },
    ]);
  });

  it('leaves out a design that is not a bin', () => {
    const seen: DesignSavedEvent[] = [];
    const stop = onSyncEvent<DesignSavedEvent>('design-saved', (event) => seen.push(event));
    announceSavedDesign(design({ kind: 'toolRack', params: undefined }));
    stop();
    expect(loadRegistry()).toEqual([]);
    expect(seen).toEqual([]);
  });
});
