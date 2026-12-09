import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/server';
import { loadSkills } from '@modelcontextprotocol/server/ext/skills/node';

type Catalog = Awaited<ReturnType<typeof loadSkills>>;

// vercel.json's includeFiles puts the repo's skills folder in the function.
const skillsDir = (): string => process.env.MCP_SKILLS_DIR ?? path.join(process.cwd(), 'skills');

let loading: Promise<Catalog> | null = null;

function catalog(): Promise<Catalog> {
  if (!loading) {
    loading = loadSkills(skillsDir());
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

/**
 * Serves the repo's Agent Skill as `skill://` resources, so a client that
 * reads skills from a server gets the workflow with the tools. A server with
 * no skills folder still serves its tools.
 */
export async function attachSkills(
  server: McpServer,
  onError: (error: Error) => void
): Promise<McpServer> {
  try {
    (await catalog()).attach(server);
  } catch (error) {
    onError(error instanceof Error ? error : new Error(String(error)));
  }
  return server;
}
