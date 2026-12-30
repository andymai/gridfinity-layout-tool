import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { answerReplies, answerSegments, docsPath, plainAnswer, replyQuestion } from './render';
import type { ShowMe } from './render';
import { cpuTimeMs, timeBudget } from '@/test/timeBudget';

const isCapture = (id: string): boolean => id.startsWith('shot');
const html = (text: string, streaming = false): string =>
  answerSegments(text, { streaming, isCapture, isPlan: (handle) => handle === '0a1b2c3d' })
    .map((s) =>
      s.kind === 'html' ? s.html : s.kind === 'capture' ? `[capture ${s.id}]` : `[plan ${s.handle}]`
    )
    .join('');

describe('answerSegments', () => {
  it('draws labels as chips and keeps <kbd>', () => {
    expect(html('Click [[ui:Fit grid]], then press <kbd>Enter</kbd>.')).toBe(
      '<p>Click <span class="ui-label">Fit grid</span>, then press <kbd>Enter</kbd>.</p>\n'
    );
  });

  it('leaves a marker inside a link target alone', () => {
    const out = html(
      '[Fit](https://gridfinitylayouttool.com/docs/x?q=[[ui:Fit]]) and [[ui:Grid <b>]]'
    );
    expect(out).toContain('data-docs-link');
    expect(out).not.toMatch(/href="[^"]*<span/);
    expect(out).toContain('<span class="ui-label">Grid &lt;b&gt;</span>');
  });

  it('puts a copy button on a code block, and escapes the code', () => {
    const out = html('```\ndocker run <image>\n```');
    expect(out).toContain('data-copy-code');
    expect(out).toContain('<pre><code>docker run &lt;image&gt;</code></pre>');
  });

  it('escapes every other tag in the answer', () => {
    const out = html('Hi <script>alert(1)</script> <img src=x onerror=alert(1)> <b>bold</b>');
    expect(out).not.toMatch(/<script|<img|<b>/);
    expect(out).toContain('&lt;script&gt;');
  });

  it.each([
    ['in a key', 'Press <kbd><b/x></kbd>.', '<p>Press <kbd>&lt;b/x&gt;</kbd>.</p>\n'],
    ['after a word', 'Press <kbd>a <c/d></kbd>.', '<p>Press <kbd>a &lt;c/d&gt;</kbd>.</p>\n'],
    ['in a key with no end', 'Press <kbd>a <b/x>', '<p>Press <kbd>a &lt;b/x&gt;</p>\n'],
    ['in a list', '- <kbd><b/x>', '<ul>\n<li><kbd>&lt;b/x&gt;</li>\n</ul>\n'],
    ['in bold text', '**<kbd><b/x>**', '<p><strong><kbd>&lt;b/x&gt;</strong></p>\n'],
    [
      'in a link label',
      '[<kbd><b/x>](/docs/a)',
      '<p><a href="/docs/a" data-docs-link><kbd>&lt;b/x&gt;</a></p>\n',
    ],
    ['after a code tag', 'Use <code><b/x>', '<p>Use &lt;code&gt;&lt;b/x&gt;</p>\n'],
    ['after a pre tag', 'Use <pre><b/x>', '<p>Use &lt;pre&gt;&lt;b/x&gt;</p>\n'],
  ])('shows special characters as text %s', (_place, text, expected) => {
    expect(html(text)).toBe(expected);
    expect(html(text, true)).toBe(expected);
  });

  it('shows special characters as text in a table', () => {
    const out = html('| <kbd><b/x> |\n|---|\n| <kbd><c/d> |');
    expect(out).toContain('<th><kbd>&lt;b/x&gt;</th>');
    expect(out).toContain('<td><kbd>&lt;c/d&gt;</td>');
  });

  it('keeps an entity as it is, in a key and out of one', () => {
    expect(html('Use &lt;b&gt; &amp; <kbd>&lt; &amp; &#62;</kbd>')).toBe(
      '<p>Use &lt;b&gt; &amp; <kbd>&lt; &amp; &#62;</kbd></p>\n'
    );
    expect(html('Press <kbd>a & b</kbd>')).toBe('<p>Press <kbd>a &amp; b</kbd></p>\n');
  });

  it('opens docs links in the site and other links in a new tab, and drops other schemes', () => {
    const out = html(
      '[Split](https://gridfinitylayouttool.com/docs/baseplates/splitting#lock) [Forum](https://github.com/x) [Bad](javascript:alert(1)) ![pic](https://x/y.png)'
    );
    expect(out).toContain('<a href="/docs/baseplates/splitting#lock" data-docs-link>Split</a>');
    expect(out).toContain(
      '<a href="https://github.com/x" target="_blank" rel="noopener noreferrer">Forum</a>'
    );
    expect(out).not.toContain('javascript:');
    expect(out).toContain('Bad');
    expect(out).not.toContain('<img');
  });

  it('links a docs page that the answer names by its page map path', () => {
    expect(html('See [Print bed](/baseplates/splitting#set-your-print-bed-size).')).toContain(
      '<a href="/docs/baseplates/splitting#set-your-print-bed-size" data-docs-link>Print bed</a>'
    );
    expect(html('Open [Bins](/designer).')).not.toContain('<a');
  });

  it('cuts the answer at each known capture, and keeps at most two', () => {
    const text =
      'One.\n\n[[capture:shot-a]]\n\nTwo.\n[[capture:other]]\n[[capture:shot-b]]\n[[capture:shot-c]]';
    expect(
      answerSegments(text, { streaming: false, isCapture, isPlan: () => false }).map((s) => s.kind)
    ).toEqual(['html', 'capture', 'html', 'capture']);
  });

  it('hides a marker that is still streaming in', () => {
    expect(html('Click [[ui:Fit', true)).toBe('<p>Click </p>\n');
    expect(html('Done.\n[[capt', true)).toBe('<p>Done.</p>\n');
  });
});

describe('docsPath', () => {
  it('turns a docs URL into a site path and leaves the rest', () => {
    expect(docsPath('https://gridfinitylayouttool.com/docs')).toBe('/docs');
    expect(docsPath('/docs/a#b')).toBe('/docs/a#b');
    expect(docsPath('https://gridfinitylayouttool.com/designer')).toBeNull();
    expect(docsPath('/docsx')).toBeNull();
  });

  it('links a docs page path that has no /docs, as the page map names it', () => {
    expect(docsPath('/baseplates/splitting#set-your-print-bed-size')).toBe(
      '/docs/baseplates/splitting#set-your-print-bed-size'
    );
    expect(docsPath('https://gridfinitylayouttool.com/cutouts/basics')).toBe(
      '/docs/cutouts/basics'
    );
    expect(docsPath('/designer/lids')).toBe('/docs/designer/lids');
  });

  it('leaves the app routes and other site pages alone', () => {
    expect(docsPath('/designer')).toBeNull();
    expect(docsPath('/designer?id=abc')).toBeNull();
    expect(docsPath('/baseplate')).toBeNull();
    expect(docsPath('/gridfinity-sizes')).toBeNull();
    expect(docsPath('/concepts')).toBeNull();
    expect(docsPath('/l/abc/def')).toBeNull();
  });

  it('knows every docs folder that holds a page', () => {
    const docs = fileURLToPath(new URL('../../../apps/docs', import.meta.url));
    const folders = readdirSync(docs, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .filter((name) => readdirSync(join(docs, name)).some((file) => file.endsWith('.md')));
    expect(folders.length).toBeGreaterThan(5);
    for (const folder of folders) {
      expect(docsPath(`/${folder}/page`), folder).toBe(`/docs/${folder}/page`);
    }
  });
});

it('copies an answer as plain text', () => {
  expect(plainAnswer('Click [[ui:Fit grid]].\n\n[[capture:shot-a]]\n\n\nDone.')).toBe(
    'Click Fit grid.\n\nDone.'
  );
});

describe('quick replies', () => {
  const text = [
    'Which pens go in it?',
    '',
    '[[reply:Pencils, laid flat]]',
    '[[reply:Markers, standing up]]',
    '[[reply: Markers, standing up ]]',
    '[[reply:/new]]',
  ].join('\n');

  it('takes the replies off their lines, trimmed, without duplicates or a command', () => {
    expect(answerReplies(text)).toEqual(['Pencils, laid flat', 'Markers, standing up', 'new']);
  });

  it('shows the reader no reply marker, on a line or inside one', () => {
    const out = html(`${text}\nOr [[reply:Both]] here.`);
    expect(out).not.toContain('[[reply');
    expect(out).toContain('Or here.');
    expect(plainAnswer(`${text}\nDone.`)).toBe('Which pens go in it?\n\nDone.');
  });

  it('offers a choice only with 2 to 4 short replies', () => {
    expect(answerReplies('Which?\n[[reply:Only one]]')).toEqual([]);
    const five = ['A', 'B', 'C', 'D', 'E'].map((r) => `[[reply:${r}]]`).join('\n');
    expect(answerReplies(`Which?\n${five}`)).toEqual(['A', 'B', 'C', 'D']);
    const long = `[[reply:${'x'.repeat(81)}]]`;
    expect(answerReplies(`Which?\n${long}\n[[reply:A]]\n[[reply:B]]`)).toEqual(['A', 'B']);
    expect(answerReplies('Which?\nPick [[reply:A]] or [[reply:B]].')).toEqual([]);
  });

  it('takes replies from a list, and keeps a bracket inside one', () => {
    const listed = 'Which pens go in it?\n- [[reply:Pencils]]\n- [[reply:Markers]]';
    expect(answerReplies(listed)).toEqual(['Pencils', 'Markers']);
    expect(html(listed)).toBe('<p>Which pens go in it?</p>\n');
    expect(answerReplies('Size?\n1. [[reply:Small [S]]]\n2) [[reply:Large [L]]]')).toEqual([
      'Small [S]',
      'Large [L]',
    ]);
    expect(answerReplies('Size?\n[[reply:A]] or [[reply:B]]\n[[reply:C]]')).toEqual([]);
    expect(html('Or [[reply:Small [S]]] or [[reply:B]] here.')).toBe('<p>Or or here.</p>\n');
    expect(plainAnswer('Or [[reply:Small [S]]] here.')).toBe('Or here.');
  });

  it('reads a long run of spaces in a line at once', () => {
    const start = cpuTimeMs();
    expect(answerReplies(`${' '.repeat(100_000)}x`)).toEqual([]);
    expect(cpuTimeMs() - start).toBeLessThan(timeBudget(200));
  });

  it('hides a reply line while it streams, in a list or with a bracket', () => {
    const streamed = (text: string) => html(text, true);
    expect(streamed('Which pens go in it?\n- [[reply:Pencils]]\n- [[reply:Mark')).toBe(
      '<p>Which pens go in it?</p>\n'
    );
    expect(streamed('Which pens?\n\n1. [[reply:Pencils]]\n2. [[reply:Mark')).toBe(
      '<p>Which pens?</p>\n'
    );
    expect(streamed('Size?\n[[reply:Small [S] or')).toBe('<p>Size?</p>\n');
  });

  it('names the question that the replies answer', () => {
    expect(replyQuestion(text)).toBe('Which pens go in it?');
    expect(replyQuestion('A pen bin.\n\nDo you want it **tall** or flat?\n[[reply:Tall]]')).toBe(
      'Do you want it tall or flat?'
    );
    expect(replyQuestion('Pick one.\n[[reply:A]]\n[[reply:B]]')).toBeNull();
    expect(replyQuestion('どのサイズにしますか？\n[[reply:小]]\n[[reply:大]]')).toBe(
      'どのサイズにしますか？'
    );
    expect(
      replyQuestion('Tall or flat?\nSee [the docs](https://gridfinitylayouttool.com/docs?x=1).')
    ).toBe('Tall or flat?');
    expect(replyQuestion('Is it [a pen](/docs/pens) bin?')).toBe('Is it a pen bin?');
  });
});

describe('plans in an answer', () => {
  it('draws a known plan on its own line and drops an unknown one', () => {
    const text =
      'Here is your drawer.\n\n[[plan:0a1b2c3d]]\n\n[[plan:ffffffff]]\n\nOpen it to edit.';
    const segments = answerSegments(text, {
      streaming: false,
      isCapture: () => false,
      isPlan: (handle) => handle === '0a1b2c3d',
    });
    expect(segments.map((s) => s.kind)).toEqual(['html', 'plan', 'html']);
    expect(segments[1]).toEqual({ kind: 'plan', handle: '0a1b2c3d' });
  });

  it('leaves the plan marker out of copied text', () => {
    expect(plainAnswer('Your drawer:\n[[plan:0a1b2c3d]]\nDone.')).toBe('Your drawer:\nDone.');
  });

  it('shows the reader no marker for a plan that does not exist', () => {
    const text =
      'Use 11 × 8.5 units.\n\n[[plan:PLAN_HANDLE]]\n\nOr see [[plan:0a1b2c3d]] in the middle of a line.';
    const out = html(text);
    expect(out).not.toContain('[[plan:');
    expect(out).toContain('Use 11 × 8.5 units.');
    expect(out).toContain('Or see in the middle of a line.');
    expect(plainAnswer(text)).toBe('Use 11 × 8.5 units.\n\nOr see in the middle of a line.');
  });
});

describe("links after a read of the reader's data", () => {
  it('keeps links to this site and shows every other link as text', () => {
    const text =
      '[Plan](https://gridfinitylayouttool.com/#plan=v1.abc) [Docs](https://gridfinitylayouttool.com/docs/a) [Leak](https://evil.example/?d=Desk) https://evil.example/raw';
    const segment = answerSegments(text, {
      streaming: false,
      isCapture: () => false,
      isPlan: () => false,
      siteLinksOnly: true,
    })[0];
    const out = segment?.kind === 'html' ? segment.html : '';
    expect(out).toContain('href="https://gridfinitylayouttool.com/#plan=v1.abc"');
    expect(out).toContain('href="/docs/a"');
    expect(out).not.toContain('href="https://evil.example');
    expect(out).toContain('Leak');
  });
});

describe('show me', () => {
  const showMe: ShowMe = {
    showMe: (label: string) => label === 'Fit grid',
    title: 'Show it in the app',
  };
  const render = (text: string, chips = showMe): string =>
    answerSegments(text, {
      streaming: false,
      isCapture: () => false,
      isPlan: () => false,
      showMe: chips,
      copyLabel: 'Kopieren',
    })
      .map((s) => (s.kind === 'html' ? s.html : ''))
      .join('');

  it('turns a label with a target into a button that carries the label', () => {
    expect(render('Click [[ui:Fit grid]] or [[ui:Export]].')).toBe(
      '<p>Click <button type="button" class="ui-label ui-label-show" data-show-me="Fit grid" title="Show it in the app">Fit grid</button> or <span class="ui-label">Export</span>.</p>\n'
    );
  });

  it('puts the host icon after the label of a button', () => {
    const html = render('Click [[ui:Fit grid]].', { ...showMe, icon: '<svg class="arrow"></svg>' });
    expect(html).toContain('>Fit grid<svg class="arrow"></svg></button>');
  });

  it('escapes the label in the attribute, and words the copy button', () => {
    const html = render('[[ui:"><img src=x>]]', { showMe: () => true, title: 'x' });
    expect(html).not.toContain('<img');
    expect(html).toContain('data-show-me="&quot;&gt;&lt;img src=x&gt;"');
    expect(render('```\ncode\n```')).toContain('data-copy-code>Kopieren</button>');
  });
});
