import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Cutout } from '@/features/bin-designer/types';
import { CutoutSpacingChoice } from './CutoutSpacingChoice';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const cut = (extra: Partial<Cutout> = {}): Cutout => ({
  id: 'c',
  shape: 'rectangle',
  x: 0,
  y: 0,
  width: 10,
  depth: 10,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...extra,
});

describe('CutoutSpacingChoice', () => {
  it.each([
    [undefined, 'binDesigner.cutouts.spacingBinDefault'],
    [true, 'binDesigner.cutouts.spacingKeepApart'],
    [false, 'binDesigner.cutouts.spacingCanOverlap'],
  ])('shows keepApart %s as its choice', (keepApart, name) => {
    render(<CutoutSpacingChoice cutout={cut({ keepApart })} onUpdate={vi.fn()} />);
    expect(screen.getByRole('radio', { name })).toBeChecked();
  });

  it.each([
    ['binDesigner.cutouts.spacingKeepApart', true, {}],
    ['binDesigner.cutouts.spacingCanOverlap', false, {}],
    ['binDesigner.cutouts.spacingBinDefault', undefined, { keepApart: true }],
  ])('writes %s as keepApart %s', (name, keepApart, start) => {
    const onUpdate = vi.fn();
    render(<CutoutSpacingChoice cutout={cut(start)} onUpdate={onUpdate} />);
    fireEvent.click(screen.getByRole('radio', { name }));
    expect(onUpdate).toHaveBeenCalledWith({ keepApart });
  });
});
