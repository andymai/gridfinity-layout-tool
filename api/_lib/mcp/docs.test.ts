import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import type { DocsSource } from '../docsAsk/source.js';
import { plainMarkdown } from './docs.js';
import { createMcpServer } from './server.js';

const source: DocsSource = {
  corpus: {
    version: 'test',
    map: '## Baseplates\n\n- [[ui:Split]] for your print bed (/baseplates/splitting)',
    pages: {
      '/baseplates/splitting': {
        group: 'Baseplates',
        title: 'Split for your print bed',
        url: 'https://example.test/docs/baseplates/splitting',
        markdown:
          '# Split for your print bed {#split}\n\n[[capture:split-plate]] The split panel.\n\nClick [[ui:Split plate]].\n\n## Lock the pieces {#lock-the-pieces}\n\nConnector keys hold the pieces.',
        labels: ['baseplate.split'],
      },
    },
  },
  english: {},
  labels: () => Promise.resolve({}),
  locale: () => 'en',
};

async function connect(load = () => Promise.resolve(source)): Promise<Client> {
  const server = createMcpServer('https://example.test', 'test', load);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

describe('plainMarkdown', () => {
  it('turns the panel marks into plain Markdown', () => {
    expect(plainMarkdown(source.corpus.pages['/baseplates/splitting'].markdown)).toBe(
      '# Split for your print bed\n\nThe split panel.\n\nClick **Split plate**.\n\n## Lock the pieces\n\nConnector keys hold the pieces.'
    );
  });

  it('keeps a label plain inside text that is bold already', () => {
    expect(plainMarkdown('**[[ui:Font]]:** pick one, then click [[ui:Apply]].')).toBe(
      '**Font:** pick one, then click **Apply**.'
    );
  });
});

describe('docs tools', () => {
  it('finds a section and gives the link that docs_read takes', async () => {
    const client = await connect();
    const found = await client.callTool({
      name: 'docs_search',
      arguments: { query: 'connector keys' },
    });
    const { hits } = found.structuredContent as {
      hits: { link: string; section: string | null; url: string }[];
    };
    expect(hits[0]).toMatchObject({
      link: '/baseplates/splitting',
      section: 'Lock the pieces',
      url: 'https://example.test/docs/baseplates/splitting#lock-the-pieces',
    });

    const page = await client.callTool({ name: 'docs_read', arguments: { link: hits[0].link } });
    await client.close();
    expect(page.structuredContent).toMatchObject({
      title: 'Split for your print bed',
      url: 'https://example.test/docs/baseplates/splitting',
    });
    const body = JSON.stringify(page.content);
    expect(body).toContain('Click **Split plate**.');
    expect(body).not.toContain('[[');
    expect(body).toContain('Source: https://example.test/docs/baseplates/splitting');
  });

  it('answers a search with no match as a result, not as an error', async () => {
    const client = await connect();
    const found = await client.callTool({ name: 'docs_search', arguments: { query: 'zzqx' } });
    await client.close();
    expect(found.isError).toBeFalsy();
    expect(found.structuredContent).toEqual({ hits: [] });
  });

  it('refuses a page that the docs do not have', async () => {
    const client = await connect();
    const page = await client.callTool({ name: 'docs_read', arguments: { link: '/nope' } });
    await client.close();
    expect(page.isError).toBe(true);
    expect(page.structuredContent).toBeUndefined();
  });

  it('refuses both tools when the docs files are missing', async () => {
    const client = await connect(() => Promise.reject(new Error('ENOENT')));
    const found = await client.callTool({ name: 'docs_search', arguments: { query: 'split' } });
    const page = await client.callTool({ name: 'docs_read', arguments: { link: '/a' } });
    await client.close();
    expect(found.isError).toBe(true);
    expect(page.isError).toBe(true);
  });
});

describe('resources', () => {
  it('lists the two views, the docs index and the two file schemas', async () => {
    const client = await connect();
    const { resources } = await client.listResources();
    await client.close();
    expect(resources.map((resource) => resource.uri)).toEqual([
      'ui://gridfinity-layout-tool/plan-map',
      'ui://gridfinity-layout-tool/bin-drawing',
      'docs://index',
      'https://example.test/schema/layout.schema.json',
      'https://example.test/schema/bin-design.schema.json',
    ]);
  });

  it('reads the docs index as plain Markdown', async () => {
    const client = await connect();
    const { contents } = await client.readResource({ uri: 'docs://index' });
    await client.close();
    expect(contents[0]).toMatchObject({ mimeType: 'text/markdown' });
    expect(JSON.stringify(contents)).toContain('**Split** for your print bed');
  });

  it('reads each schema as the file that the app serves', async () => {
    const client = await connect();
    for (const file of ['layout', 'bin-design']) {
      const { contents } = await client.readResource({
        uri: `https://example.test/schema/${file}.schema.json`,
      });
      const schema = JSON.parse((contents[0] as { text: string }).text) as {
        $schema?: string;
        $id?: string;
      };
      expect(schema.$schema, file).toContain('json-schema.org');
      expect(schema.$id, file).toMatch(new RegExp(`/schema/${file}\\.schema\\.json$`));
    }
    await client.close();
  });
});

describe('prompts', () => {
  it('lists the prompts, each with a title', async () => {
    const client = await connect();
    const { prompts } = await client.listPrompts();
    await client.close();
    expect(prompts.map((prompt) => prompt.name)).toEqual([
      'plan_drawer',
      'split_baseplate',
      'design_a_bin',
    ]);
    for (const prompt of prompts) expect(prompt.title, prompt.name).toBeTruthy();
  });

  it('refuses a prompt with an empty argument', async () => {
    const client = await connect();
    await expect(
      client.getPrompt({ name: 'plan_drawer', arguments: { drawer: '   ' } })
    ).rejects.toThrow();
    const blank = await client.getPrompt({
      name: 'plan_drawer',
      arguments: { drawer: '400 x 300 mm', contents: '   ' },
    });
    await client.close();
    expect(JSON.stringify(blank.messages)).toContain('Ask me what the drawer holds');
  });

  it('names only tools that the server has', async () => {
    const client = await connect();
    const names = new Set((await client.listTools()).tools.map((tool) => tool.name));
    const plan = await client.getPrompt({
      name: 'plan_drawer',
      arguments: { drawer: '400 x 300 mm' },
    });
    const split = await client.getPrompt({
      name: 'split_baseplate',
      arguments: { grid: '9 x 7', bed: '256 mm' },
    });
    await client.close();
    const planSaid = JSON.stringify(plan.messages);
    const splitSaid = JSON.stringify(split.messages);
    for (const part of ['400 x 300 mm', 'Ask me what the drawer holds', 'plan_layout']) {
      expect(planSaid, part).toContain(part);
    }
    for (const part of ['9 x 7', '256 mm', 'split_plan', 'docs_search']) {
      expect(splitSaid, part).toContain(part);
    }
    const design = await connect().then(async (other) => {
      const prompt = await other.getPrompt({
        name: 'design_a_bin',
        arguments: { holds: 'M3 screws, 5 lengths' },
      });
      await other.close();
      return JSON.stringify(prompt.messages);
    });
    for (const part of ['M3 screws, 5 lengths', 'Ask me for the size', 'design_bin']) {
      expect(design, part).toContain(part);
    }
    const said = planSaid + splitSaid + design;
    for (const word of said.match(/\b[a-z]+_[a-z_]+\b/g) ?? []) expect(names, word).toContain(word);
  });
});
