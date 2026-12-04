import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/client';
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMcpServer } from './server.js';

async function connect(): Promise<{ client: Client; errors: Error[] }> {
  vi.resetModules();
  const { attachSkills } = await import('./skills.js');
  const errors: Error[] = [];
  const server = await attachSkills(createMcpServer('https://example.test', 'test'), (error) =>
    errors.push(error)
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return { client, errors };
}

describe('attachSkills', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('serves the repo skill, and its files match the repo', async () => {
    const { client, errors } = await connect();
    const skills = new SkillsClient(client);
    const { skills: entries } = await skills.list();
    expect(errors).toEqual([]);
    expect(entries.map((entry) => entry.frontmatter.name)).toEqual(['gridfinity-layout-tool']);

    const manifest = await skills.read(entries[0]);
    expect(manifest.verified).toBe(true);
    const { contents } = await client.readResource({
      uri: 'skill://gridfinity-layout-tool/references/tools.md',
    });
    await client.close();
    expect((contents[0] as { text: string }).text).toBe(
      readFileSync('skills/gridfinity-layout-tool/references/tools.md', 'utf8')
    );
  });

  it('keeps the docs and schema resources next to the skill', async () => {
    const { client } = await connect();
    const { resources } = await client.listResources();
    await client.close();
    const uris = resources.map((resource) => resource.uri);
    expect(uris).toContain('docs://index');
    expect(uris).toContain('https://example.test/schema/layout.schema.json');
  });

  it('serves the tools when the skills folder is missing', async () => {
    vi.stubEnv('MCP_SKILLS_DIR', '/nonexistent-skills');
    const { client, errors } = await connect();
    const { tools } = await client.listTools();
    await client.close();
    expect(errors).toHaveLength(1);
    expect(tools.length).toBeGreaterThan(0);
  });
});
