import { beforeEach, describe, expect, it } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { resetAllStores } from '@/test/testUtils';
import { namesLeftOut, sayDesignsLeftOut } from './designsLeftOut';

describe('namesLeftOut', () => {
  it('gives one name for each design that was not stored', () => {
    const designs = [
      { id: 'a', name: 'Pens' },
      { id: 'b', name: 'Tray' },
      { id: 'b', name: 'Tray' },
      { id: 'c', name: 'Tray' },
      { id: 'd', name: ' ' },
      { name: 'No id' },
      null,
      null,
      { id: 7, name: 'Clips' },
      { id: 7, name: 'Bits' },
    ];
    const names = ['Tray', 'Tray', '?', 'No id', '?', '?', 'Clips', 'Bits'];
    expect(namesLeftOut(designs, new Set(['a']))).toEqual(names);
    expect(namesLeftOut(undefined, new Set())).toEqual([]);
  });
});

describe('sayDesignsLeftOut', () => {
  const t = useTranslation();
  beforeEach(resetAllStores);
  const messages = () => useToastStore.getState().toasts.map((toast) => toast.message);

  it('says nothing when each design is there', () => {
    sayDesignsLeftOut([], t);
    sayDesignsLeftOut(undefined, t);
    expect(messages()).toEqual([]);
  });

  it('names five designs at most and shortens a long name', () => {
    sayDesignsLeftOut(['Tray'], t);
    expect(messages()).toEqual(['1 design could not be imported: Tray']);

    sayDesignsLeftOut(['x'.repeat(50), 'B', 'C', 'D', 'E', 'F', 'G'], t);
    const long = `${'x'.repeat(40)}…`;
    expect(messages()).toEqual([`7 designs could not be imported: ${long}, B, C, D, E, +2 more`]);
    expect(useToastStore.getState().toasts[0].duration).toBe(0);
  });

  it.each([[[]], [undefined]])(
    'takes the message away after an import with %j left out',
    (none) => {
      sayDesignsLeftOut(['Tray'], t);
      useToastStore.getState().addToast('Saved', 'success');
      sayDesignsLeftOut(none, t);
      expect(messages()).toEqual(['Saved']);
    }
  );
});
