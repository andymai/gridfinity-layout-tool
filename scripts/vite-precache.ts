interface BundleChunk {
  readonly type: 'chunk';
  readonly imports: readonly string[];
  readonly viteMetadata?: {
    readonly importedCss: ReadonlySet<string>;
    readonly importedAssets: ReadonlySet<string>;
  };
}

type Bundle = Readonly<Record<string, BundleChunk | { readonly type: 'asset' }>>;

/** Adds a chunk, its static imports, and the CSS, images and fonts of all of them. */
export function addLoadedFiles(files: Set<string>, bundle: Bundle, fileName: string): void {
  if (files.has(fileName) || !Object.hasOwn(bundle, fileName)) return;
  const chunk = bundle[fileName];
  if (chunk.type !== 'chunk') return;
  files.add(fileName);
  for (const css of chunk.viteMetadata?.importedCss ?? []) files.add(css);
  for (const asset of chunk.viteMetadata?.importedAssets ?? []) {
    // Vite lists a worker script here too. A worker is large and loads on first use.
    if (!asset.endsWith('.js')) files.add(asset);
  }
  for (const imported of chunk.imports) addLoadedFiles(files, bundle, imported);
}

/** Drops the built files that are not in `files`. Files from `public/` are not under `assets/`. */
export function precacheEntries<T extends { readonly url: string }>(
  entries: readonly T[],
  files: ReadonlySet<string>
): T[] {
  return entries.filter(({ url }) => !url.startsWith('assets/') || files.has(url));
}
