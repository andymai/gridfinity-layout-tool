import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { Cutout } from '@/features/bin-designer/types';
import { FitCueOverlay3D } from './FitCueOverlay3D';

const cutout = (overrides: Partial<Cutout> = {}): Cutout => ({
  id: 'c',
  shape: 'rectangle',
  x: 10,
  y: 10,
  width: 20,
  depth: 30,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...overrides,
});

describe('FitCueOverlay3D', () => {
  it('draws the outline of the field that the cue names', () => {
    const { container } = render(
      <FitCueOverlay3D cutout={cutout({ clearance: 0.5 })} cue="clearance" />
    );
    expect(container.querySelector('primitive')).not.toBeNull();
  });

  it('draws nothing while that field is 0', () => {
    const { container } = render(
      <FitCueOverlay3D cutout={cutout({ clearance: 0.5 })} cue="chamfer" />
    );
    expect(container.firstChild).toBeNull();
  });
});
