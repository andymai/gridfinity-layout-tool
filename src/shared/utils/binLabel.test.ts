import { describe, it, expect } from 'vitest';
import { CONSTRAINTS } from '@/core/constants';
import { binAddSchema } from '@/core/cqrs/validation/schemas';
import { binLabelFor } from './binLabel';

describe('binLabelFor', () => {
  it('keeps a name that fits', () => {
    expect(binLabelFor('Pencil cradle base bin')).toBe('Pencil cradle base bin');
    const full = 'x'.repeat(CONSTRAINTS.LABEL_MAX_LENGTH);
    expect(binLabelFor(full)).toBe(full);
  });

  it('cuts a longer name and marks the cut', () => {
    expect(binLabelFor('1X6 for 2x large scissors')).toBe('1X6 for 2x large scisso…');
    expect(binLabelFor('3.5x1.5 Tape Dispenser Tray')).toBe('3.5x1.5 Tape Dispenser…');
  });

  it('never splits a character that takes two code units', () => {
    expect(binLabelFor(`${'a'.repeat(22)}🧰🧰`)).toBe(`${'a'.repeat(22)}…`);
  });

  it('gives a label that the bin schema takes', () => {
    for (const name of ['E-reader bakje Kobo schuin', `${'b'.repeat(21)}🧰🧰🧰`, 'z'.repeat(64)]) {
      expect(binAddSchema.shape.label.safeParse(binLabelFor(name)).success).toBe(true);
    }
  });
});
