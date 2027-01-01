// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { readExportCount } from './exportCount';
import { recordExport } from './exportSupportGate';

const KEY = 'gridfinity-export-support-v1';

describe('readExportCount', () => {
  beforeEach(() => localStorage.clear());

  it('reads what recordExport counted', () => {
    expect(readExportCount()).toBe(0);
    recordExport();
    recordExport();
    expect(readExportCount()).toBe(2);
  });

  it.each(['{}', '{"exportCount":"3"}', 'not json'])('reads %s as no exports', (raw) => {
    localStorage.setItem(KEY, raw);
    expect(readExportCount()).toBe(0);
  });
});
