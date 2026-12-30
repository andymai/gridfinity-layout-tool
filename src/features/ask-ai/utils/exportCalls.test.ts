import { describe, expect, it } from 'vitest';
import { getStaticTranslation } from '@/i18n';
import { exportTitle, exportUnavailable } from '@/features/ask-ai/utils/exportCalls';

const titleOf = (input: unknown): string =>
  exportTitle(exportUnavailable({ id: 'e', name: 'open_export', input }), getStaticTranslation);

describe('the title of an export that could not be prepared', () => {
  it.each([
    ['a layout', { kind: 'layout' }, 'Export layout'],
    ['a baseplate', { kind: 'baseplate' }, 'Export the baseplate'],
    ['the open design', { kind: 'design' }, 'Export the open design'],
    ['saved designs', { kind: 'designs', designIds: ['a', 'b'] }, 'Export 2 designs'],
    ['no known kind', null, 'Export the open design'],
  ])('names %s', (_kind, input, title) => {
    expect(titleOf(input)).toBe(title);
  });
});
