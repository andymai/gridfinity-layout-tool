import { readFileSync } from 'node:fs';
import path from 'node:path';
import { format, type FormatConfig, type Oxfmtrc } from 'oxfmt';

const CONFIG_PATH = path.resolve(import.meta.dirname, '../../.oxfmtrc.json');

let cachedOptions: FormatConfig | null = null;

// oxfmt's API does not discover config files, so a generator must read the
// repo's own config or its output would never match what the pre-commit
// formatter writes, and freshness checks would never pass.
function repoOptions(): FormatConfig {
  if (cachedOptions !== null) return cachedOptions;
  const {
    $schema: _schema,
    ignorePatterns: _ignore,
    ...options
  } = JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) as Oxfmtrc & { $schema?: string };
  cachedOptions = options;
  return options;
}

export async function formatWithRepoConfig(fileName: string, source: string): Promise<string> {
  const { code, errors } = await format(fileName, source, repoOptions());
  if (errors.length > 0) {
    throw new Error(
      `oxfmt could not format ${fileName}: ${errors.map((e) => e.message).join('; ')}`
    );
  }
  return code;
}
