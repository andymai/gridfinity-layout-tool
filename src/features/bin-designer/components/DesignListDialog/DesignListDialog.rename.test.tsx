// Real storage (fake-indexeddb), with no mock between the dialog and the stored
// design: a mocked save cannot show which of its fields a rename writes back.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { designId } from '@/core/types';
import { DesignListDialog } from '@/features/bin-designer/components/DesignListDialog';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import {
  closeDesignerDb,
  loadDesign,
  saveDesign,
  updateDesignParams,
} from '@/features/bin-designer/storage/DesignerStorage';
import type { SavedDesign } from '@/features/bin-designer/types';
import {
  DEFAULT_ASSEMBLY_STRUCTURE,
  DEFAULT_PART_PARAMS,
} from '@/shared/items/assembly/descriptor';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';
import { expectOk, resetAllStores } from '@/test/testUtils';

const ID = designId('design-1');
const ENVELOPE = { ...createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors), width: 3 };
const LISTED = {
  id: ID,
  name: 'Tool Holder',
  thumbnail: 'data:image/png;base64,abc',
  exportFileNameConfig: null,
};

function deleteDb(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(new Error(`could not delete ${name}`));
  });
}

async function openLibrary(): Promise<void> {
  render(<DesignListDialog open={true} onClose={vi.fn()} />);
  await screen.findByText('Tool Holder');
}

async function renameFromMenu(name: string): Promise<SavedDesign> {
  fireEvent.click(screen.getByRole('button', { name: /more actions/i }));
  fireEvent.click(await screen.findByRole('menuitem', { name: /rename/i }));
  const input = screen.getByRole('textbox', { name: 'Design name' });
  fireEvent.change(input, { target: { value: name } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await screen.findByText(name);
  return expectOk(await loadDesign(ID));
}

describe('renaming a design that was saved again after the library listed it', () => {
  beforeEach(async () => {
    resetAllStores();
    localStorage.clear();
    closeDesignerDb();
    await deleteDb('gridfinity-designer-v1');
  });

  it('keeps the newer params of a bin', async () => {
    const params = { ...DEFAULT_BIN_PARAMS, width: 3 };
    expectOk(await saveDesign({ ...LISTED, params }));
    await openLibrary();
    const edited = expectOk(await updateDesignParams(ID, { ...params, width: 5 }));

    const stored = await renameFromMenu('Pliers');

    expect(stored.params?.width).toBe(5);
    expect(stored).toEqual({ ...edited, name: 'Pliers', updatedAt: stored.updatedAt });
  });

  it('keeps the newer parts of a Workshop design', async () => {
    const listed = expectOk(
      await saveDesign({
        ...LISTED,
        kind: 'assembly',
        envelope: ENVELOPE,
        structure: DEFAULT_ASSEMBLY_STRUCTURE,
      })
    );
    await openLibrary();
    const structure = {
      ...DEFAULT_ASSEMBLY_STRUCTURE,
      parts: [
        {
          id: 'post-1',
          type: 'post' as const,
          transform: { x: 0, y: 0, seatZ: 0, rotZDeg: 0 },
          params: DEFAULT_PART_PARAMS.post,
          children: [],
        },
      ],
    };
    const edited = expectOk(await saveDesign({ ...listed, structure }));

    const stored = await renameFromMenu('Pliers');

    expect(stored.structure).toEqual(structure);
    expect(stored).toEqual({ ...edited, name: 'Pliers', updatedAt: stored.updatedAt });
  });

  it('keeps the newer footprint of an imported mesh', async () => {
    const listed = expectOk(
      await saveDesign({
        ...LISTED,
        kind: 'importedMesh',
        envelope: ENVELOPE,
        structure: {
          kind: 'importedMesh',
          heightUnits: 3,
          asset: {
            name: 'caddy',
            hash: 'a'.repeat(64),
            triangleCount: 12,
            sizeMm: { x: 125, y: 83, z: 21 },
            bytes: 512,
          },
        },
      })
    );
    await openLibrary();
    const edited = expectOk(await saveDesign({ ...listed, envelope: { ...ENVELOPE, width: 5 } }));

    const stored = await renameFromMenu('Pliers');

    expect(stored.envelope?.width).toBe(5);
    expect(stored).toEqual({ ...edited, name: 'Pliers', updatedAt: stored.updatedAt });
  });
});
