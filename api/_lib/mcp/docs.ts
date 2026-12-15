import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { pageAt } from '../docsAsk/corpus.js';
import type { DocsSource } from '../docsAsk/source.js';
import { searchFor } from '../docsAsk/tools.js';
import { toolFailure } from './toolFailure.js';

export type DocsLoader = () => Promise<DocsSource>;

const SEARCH_LIMIT = 6;
const READ = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;
const UNAVAILABLE = 'The docs are not available now. Read them at the docs site.';

// A label inside text that is bold already stays plain: a second pair of
// marks there would end the bold span.
function boldLabels(line: string): string {
  return line.replace(/\[\[ui:([^\]]+)\]\]/g, (_, label: string, at: number) => {
    const marksBefore = line.slice(0, at).split('**').length - 1;
    return marksBefore % 2 === 1 ? label : `**${label}**`;
  });
}

/**
 * The corpus carries the marks that the Ask AI panel draws: `[[ui:Label]]`
 * chips, `[[capture:id]]` pictures and `{#anchor}` heading ids. An MCP client
 * draws none of them, so a page leaves as plain Markdown.
 */
export function plainMarkdown(markdown: string): string {
  return markdown
    .split('\n')
    .map(boldLabels)
    .join('\n')
    .replace(/\[\[capture:[^\]]+\]\] ?/g, '')
    .replace(/^(#{1,6} .*?)\s+\{#[^}]+\}$/gm, '$1');
}

export const docsSearchInput = z
  .object({
    query: z.string().trim().min(1).max(200).describe('Words to find, in English.'),
  })
  .strict();

export const docsSearchData = z.object({
  hits: z.array(
    z.object({
      link: z.string().describe('The page link. Pass it to docs_read.'),
      page: z.string().describe('The page title.'),
      section: z.string().nullable().describe('The heading of the matched section.'),
      url: z.string().describe('The address of the section on the docs site.'),
      snippet: z.string(),
    })
  ),
});

export const docsReadInput = z
  .object({
    link: z.string().max(200).describe('A page link from docs_search or from the docs index.'),
  })
  .strict();

export const docsReadData = z.object({
  link: z.string(),
  group: z.string().describe('The part of the docs that holds the page.'),
  title: z.string(),
  url: z.string().describe('The address of the page on the docs site.'),
  markdown: z.string(),
});

const text = (value: string) => ({ type: 'text' as const, text: value });

const SCHEMAS = [
  {
    name: 'layout-schema',
    file: 'layout.schema.json',
    title: 'Layout file JSON Schema',
    description:
      'The JSON Schema of a layout file: the drawer, the grid, the layers and the bins. The app imports a file that fits it.',
  },
  {
    name: 'bin-design-schema',
    file: 'bin-design.schema.json',
    title: 'Bin design file JSON Schema',
    description:
      'The JSON Schema of a bin design file: the settings of one custom bin. The bin designer imports a file that fits it.',
  },
] as const;

// vercel.json's includeFiles puts these in the function at the same path.
const schemaPath = (file: string): string => path.join(process.cwd(), 'public', 'schema', file);

export function registerDocs(server: McpServer, origin: string, load: DocsLoader): void {
  server.registerTool(
    'docs_search',
    {
      title: 'Search the docs',
      description:
        "Search the Layout Tool's docs: how each part of the app works, step by step. Returns the best sections with a snippet, the link of the page and the address on the docs site. It covers the questions about the app that the calculators do not answer.",
      inputSchema: docsSearchInput,
      outputSchema: docsSearchData,
      annotations: { ...READ, title: 'Search the docs' },
    },
    async ({ query }) => {
      const source = await load().catch(() => null);
      if (source === null) return toolFailure('unavailable', UNAVAILABLE);
      const { corpus } = source;
      const hits = searchFor(corpus)(query, SEARCH_LIMIT).map((hit) => ({
        link: hit.link,
        page: hit.page,
        section: hit.heading || null,
        url: `${pageAt(corpus, hit.link)?.url ?? ''}${hit.anchor ? `#${hit.anchor}` : ''}`,
        snippet: plainMarkdown(hit.snippet),
      }));
      const lines = hits.map(
        (hit, i) =>
          `${i + 1}. ${hit.page}${hit.section ? ` › ${hit.section}` : ''} (${hit.link}, ${hit.url})\n   ${hit.snippet}`
      );
      return {
        content: [text(hits.length === 0 ? 'No section matches.' : lines.join('\n'))],
        structuredContent: { hits },
      };
    }
  );

  server.registerTool(
    'docs_read',
    {
      title: 'Read a docs page',
      description:
        "Read one page of the Layout Tool's docs as Markdown. Give the link of a page, as a docs search result or the docs index resource gives it. Control names are in bold, as the app shows them in English.",
      inputSchema: docsReadInput,
      outputSchema: docsReadData,
      annotations: { ...READ, title: 'Read a docs page' },
    },
    async ({ link }) => {
      const source = await load().catch(() => null);
      if (source === null) return toolFailure('unavailable', UNAVAILABLE);
      const page = pageAt(source.corpus, link);
      if (!page)
        return toolFailure('gone', 'Unknown page. Pass a link from docs_search or the docs index.');
      const markdown = plainMarkdown(page.markdown);
      return {
        content: [text(`${markdown}\n\nSource: ${page.url}`)],
        structuredContent: { link, group: page.group, title: page.title, url: page.url, markdown },
      };
    }
  );

  server.registerResource(
    'docs-index',
    'docs://index',
    {
      title: 'Docs index',
      description: 'Every page of the docs, by part, with the link that docs_read takes.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      const { corpus } = await load();
      return {
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text: plainMarkdown(corpus.map) }],
      };
    }
  );

  for (const schema of SCHEMAS) {
    const uri = `${origin}/schema/${schema.file}`;
    server.registerResource(
      schema.name,
      uri,
      {
        title: schema.title,
        description: schema.description,
        mimeType: 'application/schema+json',
      },
      async () => ({
        contents: [
          {
            uri,
            mimeType: 'application/schema+json',
            text: await fs.readFile(schemaPath(schema.file), 'utf8'),
          },
        ],
      })
    );
  }
}
