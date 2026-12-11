/**
 * Bundles scripts/trace-finish.ts into one file that plain Node runs with no
 * node_modules, for the GPU trace service's image. The output is gitignored;
 * build it before `modal deploy services/trace/modal_app.py`.
 *
 *   tsx scripts/build-trace-finish.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { rolldown } from 'rolldown';
import type { OutputChunk } from 'rolldown';

const ROOT = path.resolve(import.meta.dirname, '..');
export const TRACE_FINISH_OUT = path.join(ROOT, 'services/trace/trace_service/finish.mjs');

const FORBIDDEN = [
  /\/src\/core\/store\//,
  /\/src\/i18n\//,
  /\/node_modules\/(react|react-dom|zustand|three|posthog-js|idb|onnxruntime-web|@huggingface)\//,
];

export function forbiddenModules(chunk: Pick<OutputChunk, 'moduleIds'>): string[] {
  return chunk.moduleIds.filter((id) => FORBIDDEN.some((re) => re.test(id)));
}

export async function buildTraceFinish(outFile: string = TRACE_FINISH_OUT): Promise<void> {
  const bundle = await rolldown({
    input: path.join(ROOT, 'scripts/trace-finish.ts'),
    platform: 'node',
    resolve: { alias: { '@': path.join(ROOT, 'src') } },
    external: (id) => id.startsWith('node:'),
  });
  const { output } = await bundle.generate({ format: 'es', codeSplitting: false });
  await bundle.close();
  const chunks = output.filter((item): item is OutputChunk => item.type === 'chunk');
  const problems = chunks.flatMap(forbiddenModules);
  if (problems.length > 0) {
    throw new Error(`The trace finish bundle pulls in browser app code:\n${problems.join('\n')}`);
  }
  if (chunks.length !== 1) throw new Error(`Expected one file, got ${chunks.length}.`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, chunks[0].code);
}

if (process.argv[1]?.endsWith('build-trace-finish.ts')) {
  await buildTraceFinish();
  process.stdout.write(`✓ Wrote ${path.relative(ROOT, TRACE_FINISH_OUT)}\n`);
}
