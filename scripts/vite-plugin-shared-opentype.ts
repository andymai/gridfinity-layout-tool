import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { minifySync, type Plugin } from 'vite';

interface SharedFile {
  readonly name: string;
  readonly code: string;
}

let shared: SharedFile | null = null;

function sharedFile(): SharedFile {
  if (shared) return shared;
  const require = createRequire(import.meta.url);
  const path = join(
    dirname(require.resolve('opentype.js/package.json')),
    'dist/opentype.module.js'
  );
  const { code, errors } = minifySync(path, readFileSync(path, 'utf-8'), {
    codegen: { legalComments: 'inline' },
  });
  if (errors.length > 0) throw new Error(`opentype.js did not minify: ${errors[0]?.message}`);
  const hash = createHash('sha256').update(code).digest('base64url').slice(0, 8);
  shared = { name: `opentype-${hash}.js`, code };
  return shared;
}

export function sharedOpentype(): Plugin {
  return {
    name: 'shared-opentype',
    apply: 'build',
    enforce: 'pre',
    resolveId(id) {
      if (id !== 'opentype.js') return null;
      return { id: `./${sharedFile().name}`, external: true };
    },
    generateBundle() {
      const { name, code } = sharedFile();
      this.emitFile({ type: 'asset', fileName: `assets/${name}`, source: code });
    },
  };
}
