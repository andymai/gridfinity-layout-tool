/**
 * The hosted MCP server's planning, design, print-file and docs tools over
 * stdio, for a local agent. Nothing goes through gridfinitylayouttool.com, so
 * the daily call cap and rate limit do not apply. App links still open the
 * hosted app. Print files are made here and written to disk, so a tool that
 * takes a file format returns a local path.
 *
 * Account tools (saved layouts and designs) need the hosted server's sign-in,
 * and photo scans need its trace service; neither is served here.
 *
 *   tsx scripts/mcp-stdio.ts
 *
 * Env: GRIDFINITY_MCP_ORIGIN (default https://gridfinitylayouttool.com),
 * GRIDFINITY_MCP_OUT (default ~/Downloads/gridfinity).
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import pkg from '../package.json' with { type: 'json' };
import {
  designForFiles,
  layoutExportForFiles,
  layoutForFiles,
  makeBaseplateFile,
  makeBinFile,
  makeLayoutFile,
} from '../api/_lib/binFiles/index.js';
import type { BinFile, BinFileFormat } from '../api/_lib/binFiles/index.js';
import type { BinFilesKind } from '../api/_lib/binFilesLink.js';

const ROOT = path.resolve(import.meta.dirname, '..');
// The docs, fonts and skills load from paths relative to the working directory.
process.chdir(ROOT);
process.env.DOCS_ASK_CORPUS_DIR ??= path.join(ROOT, 'apps', 'docs', '.vitepress', 'dist');

const ORIGIN = process.env.GRIDFINITY_MCP_ORIGIN ?? 'https://gridfinitylayouttool.com';
const OUT_DIR =
  process.env.GRIDFINITY_MCP_OUT ?? path.join(os.homedir(), 'Downloads', 'gridfinity');

function makerFor(file: string, format: BinFileFormat, kind: BinFilesKind): () => Promise<BinFile> {
  if (kind === 'layout') {
    const source = layoutExportForFiles(file);
    if (!source.ok) throw new Error(source.error.reason);
    return () => makeLayoutFile(source.value, format);
  }
  if (kind === 'baseplate') {
    const layout = layoutForFiles(file);
    if (!layout.ok) throw new Error(layout.error.reason);
    return () => makeBaseplateFile(layout.value, format);
  }
  const design = designForFiles(file);
  if (!design.ok) throw new Error(design.error.reason);
  return () => makeBinFile(design.value, format);
}

async function localPrintFile(
  file: string,
  format: BinFileFormat,
  kind: BinFilesKind
): Promise<string | null> {
  try {
    const made = await makerFor(file, format, kind)();
    await fs.mkdir(OUT_DIR, { recursive: true });
    const target = path.join(OUT_DIR, made.fileName);
    await fs.writeFile(target, made.data);
    return target;
  } catch (error) {
    process.stderr.write(
      `gridfinity-mcp: print file not made: ${error instanceof Error ? error.message : String(error)}\n`
    );
    return null;
  }
}

// Imported after chdir, since the docs and skills modules read the working directory.
const { createMcpServer } = await import('../api/_lib/mcp/server.js');
const { attachSkills } = await import('../api/_lib/mcp/skills.js');

const server = createMcpServer(
  ORIGIN,
  `${pkg.version}-local`,
  undefined,
  false,
  '',
  localPrintFile
);
await attachSkills(server, (error) => {
  process.stderr.write(`gridfinity-mcp: skills not attached: ${error.message}\n`);
});
await server.connect(new StdioServerTransport());
