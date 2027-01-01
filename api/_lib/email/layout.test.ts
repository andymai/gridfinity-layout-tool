import { describe, expect, it } from 'vitest';
import { emailHtml, emailText } from './layout.js';
import type { EmailParts } from './layout.js';

const PARTS: EmailParts = {
  preview: 'The preview line',
  bin: '+7 days',
  title: 'The title',
  lead: 'The lead',
  rows: [
    ['First row', 'What the first is'],
    ['Second row', 'What the second is'],
  ],
  button: { label: 'The button', url: 'https://example.test/open' },
  notes: ['The note'],
  reason: 'The reason',
};

const READ = [
  'Gridfinity Layout Tool',
  'The title',
  'The lead',
  'First row',
  'What the first is',
  'Second row',
  'What the second is',
  'The button',
  'https://example.test/open',
  'The note',
  'The reason',
];

describe('the look of an email', () => {
  it('says the same in HTML and in plain text', () => {
    const html = emailHtml(PARTS);
    const text = emailText(PARTS);
    for (const part of READ) {
      expect(html).toContain(part);
      expect(text).toContain(part);
    }
    expect(html).toContain('The preview line');
    expect(html).toContain('+7 days');
    expect(text).not.toMatch(/[<>]/);
  });

  it('has nothing that a mail client must load or removes', () => {
    expect(emailHtml(PARTS)).not.toMatch(
      /<img|<svg|<link|<script|url\(|var\(|margin[a-z-]*:[^;"]*-\d/
    );
  });

  it('fills each row of the drawer to the same width', () => {
    const drawer = /<table[^>]*table-layout:fixed.*?<\/table>/s.exec(emailHtml(PARTS))?.[0] ?? '';
    const widths = drawer
      .split('</tr>')
      .slice(0, -1)
      .map((row) =>
        [...row.matchAll(/<td([^>]*)>/g)].reduce(
          (sum, [, attributes]) => sum + Number(/colspan="(\d+)"/.exec(attributes ?? '')?.[1] ?? 1),
          0
        )
      );
    expect(widths).toHaveLength(3);
    expect(new Set(widths).size).toBe(1);
  });
});
