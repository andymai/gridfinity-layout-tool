import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sidebar } from '../apps/docs/.vitepress/navigation';
import { resolveUiLabel } from '../apps/docs/.vitepress/uiLabels';
import { corpusSchema } from '../api/_lib/docsAsk/corpus';
import { pageExcerpt } from '../api/_lib/docsAsk/pageExcerpt';
import { createSearch, pageSections } from '../api/_lib/docsAsk/search';
import { toolDefinitions } from '../api/_lib/docsAsk/tools';
import { docsContext, pageMarkdown, sidebarLinks } from './build-docs-llms';
import { readDocPages, readManifest } from './check-user-docs';
import type { DocPage, MediaEntry } from './check-user-docs';
import { askCorpus, askLabels } from './docsAskCorpus';

const KEY = 'drawerDims.suggestionUse';
const media: Record<string, MediaEntry> = { shot: { kind: 'still', width: 10, height: 10 } };

function label(key: string): string {
  const result = resolveUiLabel(key);
  if (!result.ok) throw new Error(result.reason);
  return result.text;
}

function convert(body: string): string {
  const page: DocPage = { file: 'apps/docs/layouts/fill.md', data: { title: 'Fill' }, body };
  return pageMarkdown(page, docsContext([page], media, 'ask'));
}

describe('the ask flavor', () => {
  it('writes labels and captures as panel markers', () => {
    expect(
      convert(
        `# A\n\nClick **<Ui k="${KEY}" />.**\n\n<Screenshot id="shot" alt="A grid." spec="s" />`
      )
    ).toBe(`# A {#a}\n\nClick **[[ui:${label(KEY)}]].**\n\n[[capture:shot]] *Picture: A grid.*\n`);
  });

  it('puts the anchor on each heading, with a number on a repeat', () => {
    expect(convert('# A\n\n## Next steps\n\n## Next steps')).toBe(
      '# A {#a}\n\n## Next steps {#next-steps}\n\n## Next steps {#next-steps-1}\n'
    );
  });
});

describe('pageSections', () => {
  it('cuts at H2 and H3, and keeps the lead as a section of the page', () => {
    const markdown = [
      '# Fill {#fill}',
      'Lead with [[ui:Fit grid]].',
      '## One {#one}',
      '[[capture:shot]] *Picture: x*',
      'Text one.',
      '### Two {#two}',
      'Text two.',
      '## Empty {#empty}',
    ].join('\n');
    expect(pageSections('/l', 'Fill', markdown)).toEqual([
      { link: '/l', page: 'Fill', heading: '', anchor: '', text: 'Lead with Fit grid.' },
      { link: '/l', page: 'Fill', heading: 'One', anchor: 'one', text: '*Picture: x*\nText one.' },
      { link: '/l', page: 'Fill', heading: 'Two', anchor: 'two', text: 'Text two.' },
    ]);
  });
});

describe('the Ask AI corpus of the real docs', () => {
  const ctx = docsContext(readDocPages(), readManifest(), 'ask');
  const corpus = askCorpus(ctx);

  it('parses with the schema that the endpoint loads it with', () => {
    expect(corpusSchema.parse(corpus)).toEqual(corpus);
  });

  it('holds every sidebar page, and the map names each one', () => {
    const links = sidebarLinks(sidebar);
    expect(Object.keys(corpus.pages)).toEqual(links);
    for (const link of links) expect(corpus.map).toContain(`- ${link} | `);
    expect(corpus.map).not.toContain('#next-steps');
  });

  // The map heads every request, and a section's anchor reads as its heading.
  it('lists each section in the map as its anchor alone, and each anchor is on its page', () => {
    const sections = [...corpus.map.matchAll(/^- (\S+) \|.*\n {2}Sections: (.+)$/gm)];
    expect(sections.length).toBeGreaterThan(0);
    for (const [, link, list] of sections) {
      for (const section of list.split('; ')) {
        expect(section, link).toMatch(/^#\S+$/);
        expect(corpus.pages[link]?.markdown, `${link} ${section}`).toContain(`{${section}}`);
      }
    }
  });

  it('opens each section of the map by its anchor, and loses no line of a page', () => {
    for (const [, link, list] of corpus.map.matchAll(/^- (\S+) \|.*\n {2}Sections: (.+)$/gm)) {
      const page = corpus.pages[link]?.markdown ?? '';
      const seen = new Set<string>();
      const headings = [...page.matchAll(/^## .*\{(#[^}]+)\}$/gm)];
      for (const [heading, anchor] of headings) {
        const part = pageExcerpt(page, [anchor]);
        expect(part, `${link} ${anchor}`).toContain(heading);
        for (const line of part.split('\n')) seen.add(line);
      }
      const anchors = headings.map(([, anchor]) => anchor);
      for (const section of list.split('; ')) expect(anchors, link).toContain(section);
      expect(page.split('\n').filter((line) => !seen.has(line))).toEqual([]);
    }
  });

  it('names a page and sections that exist in the description of read_page', () => {
    const [tool] = toolDefinitions(corpus, true, 'app');
    const text = (tool as { description: string }).description;
    const link = /(\/concepts\/\S+) with/.exec(text)?.[1] ?? '';
    const anchors = [...text.matchAll(/#[a-z-]+/g)].map(([anchor]) => anchor);
    expect(anchors).toHaveLength(2);
    for (const anchor of anchors) expect(corpus.pages[link]?.markdown).toContain(`{${anchor}}`);
  });

  it.each([
    [
      'notch through the wall of a solid bin',
      '/cutouts/basics',
      'Open a cutout through a wall',
      '#make-a-cradle-for-a-can-or-a-bottle',
    ],
    [
      'turn dividers the other way',
      '/designer/compartments',
      'Set up the compartment grid',
      '1 column and 3 rows',
    ],
    [
      'text on label slot plates',
      '/designer/label-plates',
      'Add label slots to the outer walls',
      'blank',
    ],
  ])('answers "%s" in the first five results', (query, link, heading, answer) => {
    const sections = Object.entries(corpus.pages).flatMap(([pageLink, page]) =>
      pageSections(pageLink, page.title, page.markdown)
    );
    const found = createSearch(sections)(query, 5).map((hit) => [hit.link, hit.heading]);
    expect(found).toContainEqual([link, heading]);
    const section = sections.find((s) => s.link === link && s.heading === heading);
    expect(section?.text).toContain(answer);
  });

  it('marks only captures that exist and labels that resolve', () => {
    const english = new Set(Object.values(askLabels(corpus, 'src/i18n/locales').en));
    for (const [link, page] of Object.entries(corpus.pages)) {
      for (const [, id] of page.markdown.matchAll(/\[\[capture:([^\]]+)\]\]/g))
        expect(readManifest()[id], `${link}: ${id}`).toBeDefined();
      for (const [, text] of page.markdown.matchAll(/\[\[ui:([^\]]+)\]\]/g))
        expect(english.has(text), `${link}: ${text}`).toBe(true);
    }
  });

  it('gives every locale a table of the labels the pages use', () => {
    const tables = askLabels(corpus, path.join('src', 'i18n', 'locales'));
    const keys = new Set(Object.values(corpus.pages).flatMap((page) => page.labels));
    expect(Object.keys(tables.en).sort()).toEqual([...keys].sort());
    expect(Object.keys(tables)).toContain('de');
    for (const table of Object.values(tables))
      for (const key of Object.keys(table)) expect(keys.has(key)).toBe(true);
  });

  it('puts the theme setting in the Appearance section', () => {
    const page = readDocPages().find((doc) => doc.file.endsWith('settings/settings.md'));
    if (!page) throw new Error('settings/settings.md not found');
    const sections = pageSections('/settings/settings', 'Settings', pageMarkdown(page, ctx));
    const theme = new RegExp(`^\\|\\s*${label('settings.theme')}\\s*\\|`, 'm');
    const holders = sections.filter((section) => theme.test(section.text));
    expect(holders).toHaveLength(1);
    expect(holders[0]?.heading).toContain(label('settings.tabs.appearance'));
  });

  it('is the same on a second build', () => {
    expect(askCorpus(ctx).version).toBe(corpus.version);
  });
});
