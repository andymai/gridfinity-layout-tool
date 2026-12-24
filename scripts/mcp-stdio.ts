/**
 * The public MCP server's tools over stdio, for an assistant on the same
 * computer. Print files are made here and written to disk, so a tool given a
 * file format returns a local path. Account tools and photo scans need the
 * hosted service and are not served.
 *
 *   pnpm run mcp:setup   builds the docs corpus and the generated bundles it reads
 *   pnpm run mcp:stdio
 *
 * Env: GRIDFINITY_MCP_ORIGIN (default https://gridfinitylayouttool.com),
 * GRIDFINITY_MCP_OUT (default ~/Downloads/gridfinity).
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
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

type PrintFileLink = (
  file: string,
  format: BinFileFormat,
  kind: BinFilesKind
) => Promise<string | null>;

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

async function writeNew(dir: string, fileName: string, data: Uint8Array): Promise<string> {
  const { name, ext } = path.parse(fileName);
  for (let copy = 1; ; copy++) {
    const target = path.join(dir, copy === 1 ? fileName : `${name} (${copy})${ext}`);
    try {
      await fs.writeFile(target, data, { flag: 'wx' });
      return target;
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
      if ((await fs.readFile(target)).equals(data)) return target;
    }
  }
}

/** Null, as from the hosted maker, tells the tool to give its app link only. */
export function printFilesTo(dir: string): PrintFileLink {
  return async (file, format, kind) => {
    try {
      const made = await makerFor(file, format, kind)();
      await fs.mkdir(dir, { recursive: true });
      return await writeNew(dir, path.basename(made.fileName), made.data);
    } catch (error) {
      process.stderr.write(
        `gridfinity-mcp: print file not made: ${error instanceof Error ? error.message : String(error)}\n`
      );
      return null;
    }
  };
}

/** The kernel prints a banner for each STEP file, and stdout may carry the protocol only. */
export function takeStdout(): Writable {
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = process.stderr.write.bind(process.stderr);
  return new Writable({
    write: (chunk: Uint8Array, _encoding, done) => {
      write(chunk, done);
    },
  });
}

async function main(): Promise<void> {
  const protocolOut = takeStdout();
  const outDir = path.resolve(
    process.env.GRIDFINITY_MCP_OUT ?? path.join(os.homedir(), 'Downloads', 'gridfinity')
  );
  // The docs, fonts and skills load from the working directory.
  process.chdir(ROOT);
  process.env.DOCS_ASK_CORPUS_DIR ??= path.join(ROOT, 'apps', 'docs', '.vitepress', 'dist');
  const origin = process.env.GRIDFINITY_MCP_ORIGIN ?? 'https://gridfinitylayouttool.com';

  const [{ createMcpServer }, { attachSkills }, { StdioServerTransport }, pkg] = await Promise.all([
    import('../api/_lib/mcp/server.js'),
    import('../api/_lib/mcp/skills.js'),
    import('@modelcontextprotocol/server/stdio'),
    import('../package.json', { with: { type: 'json' } }),
  ]);
  const server = createMcpServer(
    origin,
    `${pkg.default.version}-local`,
    undefined,
    false,
    '',
    printFilesTo(outDir)
  );
  await attachSkills(server, (error) => {
    process.stderr.write(`gridfinity-mcp: skills not attached: ${error.message}\n`);
  });
  await server.connect(new StdioServerTransport(process.stdin, protocolOut));
}

if (process.argv[1]?.endsWith('mcp-stdio.ts')) await main();
