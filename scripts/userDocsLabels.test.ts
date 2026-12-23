import { describe, expect, it } from 'vitest';
import {
  addedToBacklog,
  checkControlLabels,
  controlLabelKeys,
  undocumentedLabels,
} from './userDocsLabels';

const FLIP = 'binDesigner.cutouts.flipHorizontal';

describe('controlLabelKeys', () => {
  it.each([
    ['a label attribute', `<Stepper label={t('a.b')} />`],
    ['an HTML control', `<button aria-label={t('a.b')} />`],
    ['the text of a button', `<Button><span>{t('a.b')}</span></Button>`],
    ['a menu item', `<Menu.Item onClick={open}>{t('a.b')}</Menu.Item>`],
    ['a menu entry', `items.push({ label: t('a.b'), onClick: () => run() })`],
    ['a local button helper', `btn(() => flip(), t('a.b'), <svg />)`],
    ['a field label', `<FieldLabel tooltip={t('a.tip')}>{t('a.b')}</FieldLabel>`],
    ['a choice', `<SegmentedControl options={[{ value: 1, label: t('a.b') }]} />`],
    ['a choice of a list', `const options = [{ id: 1, name: t('a.b') }];`],
    [
      'a control drawn from a local table',
      `const F = [{ labelKey: 'a.b' }]; F.map((f) => <Stepper label={t(f.labelKey)} />)`,
    ],
    [
      'a table entry taken apart',
      `const F = [{ labelKey: 'a.b' }]; F.map(({ labelKey }) => <button>{t(labelKey)}</button>)`,
    ],
  ])('finds %s', (_name, source) => {
    expect(controlLabelKeys('x.tsx', source)).toEqual(['a.b']);
  });

  it('finds both names of a control that toggles', () => {
    expect(
      controlLabelKeys('x.tsx', `<Button aria-label={t(open ? 'a.hide' : 'a.show')} />`)
    ).toEqual(['a.hide', 'a.show']);
  });

  it.each([
    ['a text', `<p>{t('a.b')}</p>`],
    ['a toast', `addToast(t('a.b'), 'error')`],
    ['the spoken name of a field', `<Stepper aria-label={t('a.b')} />`],
    ['a region name', `<section aria-label={t('a.b')} />`],
    ['a progress bar', `<ProgressBar label={t('a.b')} />`],
    ['a data row with no action', `rows.push({ label: t('a.b'), value: 3 })`],
  ])('skips %s', (_name, source) => {
    expect(controlLabelKeys('x.tsx', source)).toEqual([]);
  });
});

describe('undocumentedLabels', () => {
  it('counts a tag and the plain name as documented', () => {
    expect(undocumentedLabels([FLIP], [`<Ui k="${FLIP}" />`])).toEqual([]);
    expect(undocumentedLabels([FLIP], ['Click flip horizontal.'])).toEqual([]);
  });

  it('does not count the instructions of a screenshot', () => {
    const page = '<Screenshot id="x" alt="A bin." spec="Click Flip horizontal." />';
    expect(undocumentedLabels([FLIP], [page])).toEqual([FLIP]);
  });

  it('does not take a part of another word for the name', () => {
    expect(undocumentedLabels(['common.undo'], ['It is undoable.'])).toEqual(['common.undo']);
  });

  it('skips a whole sentence, such as a question that a button sends', () => {
    expect(undocumentedLabels(['askAi.starter.check'], [])).toEqual([]);
  });

  it('skips a key that has no fixed text, and a busy state', () => {
    expect(undocumentedLabels(['no.such.key', 'common.exporting'], [])).toEqual([]);
  });
});

describe('checkControlLabels', () => {
  it('names a new undocumented control and both ways to fix it', () => {
    const [problem] = checkControlLabels([FLIP], { backlog: [], exempt: {} });
    expect(problem).toContain('"Flip horizontal"');
    expect(problem).toContain(`<Ui k="${FLIP}" />`);
    expect(problem).toContain('"exempt"');
  });

  it('accepts a listed control', () => {
    expect(checkControlLabels([FLIP], { backlog: [FLIP], exempt: {} })).toEqual([]);
    expect(checkControlLabels([FLIP], { backlog: [], exempt: { [FLIP]: 'Because.' } })).toEqual([]);
  });

  it('rejects an entry that is documented now, one with no reason, and one in both lists', () => {
    expect(checkControlLabels([], { backlog: [FLIP], exempt: {} })).toHaveLength(1);
    expect(checkControlLabels([FLIP], { backlog: [], exempt: { [FLIP]: ' ' } })).toHaveLength(1);
    expect(checkControlLabels([FLIP], { backlog: [FLIP], exempt: { [FLIP]: 'x' } })).toHaveLength(
      1
    );
  });
});

it('finds what a branch added to the backlog, but not what it moved or removed', () => {
  const before = { backlog: ['a', 'b'], exempt: {} };
  expect(addedToBacklog(before, { backlog: ['b', 'c'], exempt: { a: 'x' } })).toEqual(['c']);
});
