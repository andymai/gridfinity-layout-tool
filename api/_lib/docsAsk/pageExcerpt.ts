import { HEADING } from './search.js';

// About 1,500 tokens: under this, a second call costs more than the full page.
export const SHORT_PAGE_CHARS = 4_200;

interface PagePart {
  readonly anchors: string[];
  readonly lines: string[];
}

/** The page cut at each H2: an H3 stays with its H2, and the title with the introduction. */
function pageParts(markdown: string): { intro: PagePart; sections: PagePart[] } {
  const intro: PagePart = { anchors: [], lines: [] };
  const sections: PagePart[] = [];
  let part = intro;
  for (const line of markdown.split('\n')) {
    const heading = HEADING.exec(line);
    if (heading?.[1] === '##') {
      part = { anchors: [], lines: [] };
      sections.push(part);
    }
    if (heading) part.anchors.push(heading[3]);
    part.lines.push(line);
  }
  return { intro, sections };
}

/**
 * The introduction and the asked sections of a page, in page order, with the
 * anchors of the rest. Without sections it is the page as it stands, because
 * stored chats run their old calls again and need the same bytes.
 */
export function pageExcerpt(markdown: string, asked: readonly string[] = []): string {
  if (asked.length === 0 || markdown.length <= SHORT_PAGE_CHARS) return markdown;
  const anchors = new Set(asked.map((anchor) => anchor.slice(anchor.lastIndexOf('#') + 1).trim()));
  const { intro, sections } = pageParts(markdown);
  const opened = sections.filter((part) => part.anchors.some((anchor) => anchors.has(anchor)));
  if (opened.length === sections.length) return markdown;
  const leftOut = sections
    .filter((part) => !opened.includes(part))
    .map((part) => `#${part.anchors[0]}`);
  const known = new Set([intro, ...sections].flatMap((part) => part.anchors));
  const unknown = [...anchors].some((anchor) => !known.has(anchor));
  return [
    [intro, ...opened]
      .flatMap((part) => part.lines)
      .join('\n')
      .trimEnd(),
    '',
    '---',
    ...(unknown ? ['This page does not have each anchor that you gave.'] : []),
    `Sections left out: ${leftOut.join('; ')}. Open the ones that can hold the fact before you say that the docs do not have it.`,
  ].join('\n');
}
