import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { minifySync, type Plugin } from 'vite';

interface SharedFile {
  readonly name: string;
  readonly code: string;
}

type Target = string | string[] | undefined;

const files = new Map<string, SharedFile>();

function sharedFile(target: Target): SharedFile {
  const key = JSON.stringify(target ?? null);
  const cached = files.get(key);
  if (cached) return cached;
  const require = createRequire(import.meta.url);
  const path = join(
    dirname(require.resolve('opentype.js/package.json')),
    'dist/opentype.module.js'
  );
  const { code, errors } = minifySync(path, readFileSync(path, 'utf-8'), {
    compress: target === undefined ? true : { target },
    codegen: { legalComments: 'inline' },
  });
  if (errors.length > 0) throw new Error(`opentype.js did not minify: ${errors[0]?.message}`);
  const hash = createHash('sha256').update(code).digest('base64url').slice(0, 8);
  const file = { name: `opentype-${hash}.js`, code };
  files.set(key, file);
  return file;
}

export function sharedOpentype(): Plugin {
  let target: Target;
  return {
    name: 'shared-opentype',
    apply: 'build',
    enforce: 'pre',
    configResolved(config) {
      const built = config.build.target;
      target = built === false ? undefined : built;
    },
    resolveId(id) {
      if (id !== 'opentype.js') return null;
      return { id: `./${sharedFile(target).name}`, external: true };
    },
    generateBundle() {
      const { name, code } = sharedFile(target);
      this.emitFile({ type: 'asset', fileName: `assets/${name}`, source: code });
    },
  };
}
