import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { binId, designId } from '@/core/types';
import { createTestBin } from '@/test/testUtils';
import { BinDesignButton } from './BinDesignButton';

const mocks = vi.hoisted(() => ({
  linked: { linkedDesign: null as { id: string } | null, isStale: false, hasLink: false },
  touch: false,
  editLinkedDesign: vi.fn(),
  createDesignFromBin: vi.fn(),
}));

vi.mock('../../hooks', () => ({
  useLinkedDesign: () => mocks.linked,
  useBinLinking: () => ({
    editLinkedDesign: mocks.editLinkedDesign,
    createDesignFromBin: mocks.createDesignFromBin,
  }),
}));

vi.mock('@/shared/hooks', () => ({
  useResponsive: () => ({ isTouchDevice: mocks.touch }),
}));

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string) => key,
}));

const bin = createTestBin({ id: binId('bin-1'), linkedDesignId: designId('d1') });

beforeEach(() => {
  mocks.linked = { linkedDesign: null, isStale: false, hasLink: false };
  mocks.touch = false;
  mocks.editLinkedDesign.mockClear();
  mocks.createDesignFromBin.mockClear();
});

describe('BinDesignButton', () => {
  it('designs a bin with no design', () => {
    render(<BinDesignButton bin={bin} />);
    fireEvent.click(screen.getByRole('button', { name: 'designLinking.inspector.designThisBin' }));
    expect(mocks.createDesignFromBin).toHaveBeenCalledWith('bin-1');
    expect(mocks.editLinkedDesign).not.toHaveBeenCalled();
  });

  it('edits the design of a linked bin', () => {
    mocks.linked = { linkedDesign: { id: 'd1' }, isStale: false, hasLink: true };
    render(<BinDesignButton bin={bin} />);
    fireEvent.click(screen.getByRole('button', { name: 'designLinking.inspector.editDesign' }));
    expect(mocks.editLinkedDesign).toHaveBeenCalledWith('d1', 'bin-1');
    expect(mocks.createDesignFromBin).not.toHaveBeenCalled();
  });

  it('designs the bin again when its design was deleted', () => {
    mocks.linked = { linkedDesign: null, isStale: true, hasLink: true };
    render(<BinDesignButton bin={bin} />);
    fireEvent.click(screen.getByRole('button', { name: 'designLinking.inspector.designThisBin' }));
    expect(mocks.createDesignFromBin).toHaveBeenCalledWith('bin-1');
  });

  it('keeps its press from reaching the grid', () => {
    const gridPress = vi.fn();
    render(
      <div onPointerDown={gridPress}>
        <BinDesignButton bin={bin} />
      </div>
    );
    fireEvent.pointerDown(screen.getByRole('button'));
    expect(gridPress).not.toHaveBeenCalled();
  });

  it('grows the press area on a touch device only', () => {
    const { rerender } = render(<BinDesignButton bin={bin} />);
    expect(screen.getByRole('button').className).not.toContain('before:-inset-2.5');
    mocks.touch = true;
    rerender(<BinDesignButton bin={bin} />);
    expect(screen.getByRole('button').className).toContain('before:-inset-2.5');
  });
});
