import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { LayoutsModal } from './LayoutsModal';

type ShareProps = { isOpen: boolean; onClose: () => void; layoutId?: string };
const closeShare = vi.hoisted(() => vi.fn());

vi.mock('@/features/layout-library/components/LayoutManagerModal', () => ({
  LayoutManagerModal: (props: {
    isOpen: boolean;
    onClose: () => void;
    renderShareModal?: (share: ShareProps) => ReactNode;
  }) => (
    <div role="dialog" aria-label="layouts">
      <button onClick={props.onClose}>close layouts</button>
      {props.renderShareModal?.({ isOpen: true, onClose: closeShare, layoutId: 'drawer-2' })}
    </div>
  ),
}));

vi.mock('@/features/cloud-share/components/ShareModal', () => ({
  ShareModal: ({ isOpen, onClose, layoutId }: ShareProps) =>
    isOpen ? <button onClick={onClose}>share {layoutId}</button> : null,
}));

describe('LayoutsModal', () => {
  it('gives the layouts window the share dialog for the layout it asks about', () => {
    const onClose = vi.fn();
    render(<LayoutsModal onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'share drawer-2' }));
    expect(closeShare).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'close layouts' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
