import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The MCP Registry entry. The publisher checks the whole schema; these are the
// values that can drift from the app.
const entry = JSON.parse(readFileSync('server.json', 'utf8')) as {
  name: string;
  title: string;
  description: string;
  version: string;
  remotes: { type: string; url: string }[];
};
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

describe('server.json', () => {
  it('carries the version of the app, which release-please bumps in both', () => {
    expect(entry.version).toBe(pkg.version);
    const config = JSON.parse(readFileSync('release-please-config.json', 'utf8')) as {
      packages: Record<string, { 'extra-files'?: { path: string; jsonpath: string }[] }>;
    };
    expect(config.packages['.']?.['extra-files']).toContainEqual(
      expect.objectContaining({ path: 'server.json', jsonpath: '$.version' })
    );
  });

  it('points at the public MCP endpoint over Streamable HTTP', () => {
    expect(entry.remotes).toEqual([
      { type: 'streamable-http', url: 'https://gridfinitylayouttool.com/api/mcp' },
    ]);
  });

  it('keeps the name on the app domain and the text within the registry limits', () => {
    expect(entry.name).toMatch(/^com\.gridfinitylayouttool\/[a-zA-Z0-9._-]+$/);
    expect(entry.title.length).toBeLessThanOrEqual(100);
    expect(entry.description.length).toBeLessThanOrEqual(100);
  });
});
