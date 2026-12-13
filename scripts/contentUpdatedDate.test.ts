import { describe, expect, it } from 'vitest';
import { insertAfterFirstH1, renderUpdatedDate } from './build-content';

describe('renderUpdatedDate', () => {
  it('returns an empty string without a date', () => {
    expect(renderUpdatedDate(undefined, 'en')).toBe('');
  });

  it('renders the English label and a machine-readable time', () => {
    const html = renderUpdatedDate('2026-10-15', 'en');
    expect(html).toContain('<time datetime="2026-10-15">');
    expect(html).toContain('Updated');
    expect(html).toContain('Oct 15, 2026');
    expect(html).toMatch(
      /^<p class="content-updated">Updated <time datetime="2026-10-15">.+<\/time><\/p>$/
    );
  });

  it('uses the German label and German date format', () => {
    const html = renderUpdatedDate('2026-10-15', 'de');
    expect(html).toContain('Aktualisiert');
    expect(html).not.toContain('Updated');
    expect(html).toContain('15.10.2026');
  });

  it('formats in UTC so the day does not shift', () => {
    expect(renderUpdatedDate('2026-01-01', 'en')).toContain('Jan 1, 2026');
  });
});

describe('insertAfterFirstH1', () => {
  const snippet = '<p class="content-updated">X</p>';

  it('inserts right after the first h1', () => {
    const html = '<h1 class="content-h1">Title</h1>\n<p>Body</p><h1>Second</h1>';
    expect(insertAfterFirstH1(html, snippet)).toBe(
      `<h1 class="content-h1">Title</h1>${snippet}\n<p>Body</p><h1>Second</h1>`
    );
  });

  it('prepends when there is no h1', () => {
    expect(insertAfterFirstH1('<p>Body</p>', snippet)).toBe(`${snippet}<p>Body</p>`);
  });

  it('leaves the html unchanged for an empty snippet', () => {
    expect(insertAfterFirstH1('<h1>T</h1>', '')).toBe('<h1>T</h1>');
  });
});
