import { describe, expect, it } from 'vitest';
import { createTestLayout } from '@/test/testUtils';
import { summarizeLayout } from '@/agent/changes/layoutSummary';
import { CHECK_LIMITS, formatCheckFinding } from './checks';
import type { CheckFinding } from './checks';
import { formatLayoutScreen, layoutScreen } from './layoutScreen';
import { appReadMyLayoutData, formatReadMyLayout, readMyLayoutData } from './reader';

const deleted: CheckFinding = {
  code: 'binDesignDeleted',
  severity: 'warning',
  count: 1,
  names: ['Pliers'],
};

describe('formatLayoutScreen', () => {
  it('says that the editor warns of nothing', () => {
    expect(formatLayoutScreen({ findings: [] })).toEqual([
      'What the layout editor shows now:',
      '- The grid, the bin panel, the layers panel and the drawer settings show no warnings for this layout.',
    ]);
  });

  it('words each finding as /check does', () => {
    expect(formatLayoutScreen({ findings: [deleted] })).toEqual([
      'What the layout editor shows now:',
      formatCheckFinding(deleted),
    ]);
  });

  it('refuses more findings than /check gives', () => {
    const many = Array.from({ length: CHECK_LIMITS.FINDINGS + 1 }, () => deleted);
    expect(layoutScreen.safeParse({ findings: many }).success).toBe(false);
  });
});

describe('the layout read with a screen', () => {
  const layout = summarizeLayout(createTestLayout({ name: 'Desk' }));

  it('adds what the editor shows after the layout, only when the read has it', () => {
    const shown = { layout, screen: { findings: [deleted] } };
    expect(appReadMyLayoutData.safeParse(shown).success).toBe(true);
    const text = formatReadMyLayout(shown);
    expect(text.indexOf('"Desk"')).toBeLessThan(text.indexOf('What the layout editor shows now:'));
    expect(text).toContain(formatCheckFinding(deleted));
    expect(formatReadMyLayout({ layout })).not.toContain('What the layout editor shows now:');
  });

  it('keeps the screen out of the read that the MCP server gives', () => {
    expect(readMyLayoutData.safeParse({ layout, screen: { findings: [] } }).success).toBe(false);
  });
});
