import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { findAssemblyPart } from '@/features/bin-designer/utils/assemblyTree';
import { WorkshopContextMenu } from './WorkshopContextMenu';

const store = () => useDesignerStore.getState();

function addPost(x: number, y: number): string {
  const id = store().addAssemblyPart('post', null, { x, y });
  if (!id) throw new Error('unreachable');
  return id;
}

function parts() {
  const { structure } = store();
  if (structure?.kind !== 'assembly') throw new Error('unreachable');
  return structure.parts;
}

function openMenu(partId: string) {
  const onClose = vi.fn();
  const view = render(<WorkshopContextMenu menu={{ partId, x: 40, y: 60 }} onClose={onClose} />);
  return { onClose, ...view };
}

const choose = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }));

describe('WorkshopContextMenu', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
    store().newDesign('assembly');
  });

  it('rotates one part and keeps its angle in (-180, 180]', () => {
    const id = addPost(10, 10);
    store().moveAssemblyPart(id, { rotZDeg: 135 });
    const { onClose } = openMenu(id);
    choose('Rotate 90°');
    expect(findAssemblyPart(parts(), id)?.transform.rotZDeg).toBe(-135);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('mirrors a part, and back again', () => {
    const id = addPost(10, 10);
    openMenu(id);
    choose('Mirror');
    expect(findAssemblyPart(parts(), id)?.mirror).toBe(true);
    choose('Mirror');
    expect(findAssemblyPart(parts(), id)?.mirror).not.toBe(true);
  });

  it('deletes only the part under the pointer when it is outside the selection', () => {
    const [a, b, c] = [addPost(10, 10), addPost(30, 20), addPost(100, 40)];
    store().setSelectedAssemblyPartIds([a, b], a);
    openMenu(c);
    choose('Delete');
    expect(parts().map((part) => part.id)).toEqual([a, b]);
  });

  it('acts on the whole selection when the part is in it', () => {
    const [a, b, c] = [addPost(10, 10), addPost(30, 20), addPost(100, 40)];
    store().setSelectedAssemblyPartIds([a, b], a);
    const { onClose } = openMenu(b);
    choose('Delete 2 parts');
    expect(parts().map((part) => part.id)).toEqual([c]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('offers Distribute from three parts on', () => {
    const [a, b, c] = [addPost(10, 10), addPost(30, 20), addPost(100, 40)];
    store().setSelectedAssemblyPartIds([a, b], a);
    openMenu(a);
    expect(screen.getByRole('menuitem', { name: 'Distribute X' })).toBeDisabled();
    act(() => store().setSelectedAssemblyPartIds([a, b, c], a));
    choose('Distribute X');
    expect(findAssemblyPart(parts(), b)?.transform.x).toBe(55);
  });

  it('goes away when the part is removed while the menu is open', () => {
    const id = addPost(10, 10);
    openMenu(id);
    act(() => store().removeAssemblyPart(id));
    expect(screen.queryByRole('menuitem')).toBeNull();
  });
});
