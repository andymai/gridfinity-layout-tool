/**
 * The first browsers that read CSS `@layer`, which holds most of the styles.
 * Do not use Vite's default target: it leaves class `static { }` blocks in the
 * output, and Safari 15 stops with a SyntaxError when it loads such a chunk.
 */
export const BROWSER_TARGET = ['safari15.4', 'chrome99', 'edge99', 'firefox97'];
