const COLOR_CLASS =
  /^text-(?:content|accent|error|warning|success|info|white|black|inherit|current)\b/;
// An arbitrary value is a colour only in these forms: text-[11px] sets a font size.
const ARBITRARY_COLOR =
  /^text-\[(?:color:|#|rgba?\(|hsla?\(|okl(?:ch|ab)\(|color\(|var\(--(?:text|color)-)/;
const isColorClass = (name: string): boolean =>
  COLOR_CLASS.test(name) || ARBITRARY_COLOR.test(name);

function toneOf(element: Element): string | null {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const inline = node instanceof HTMLElement ? node.style.color : '';
    if (inline) return inline;
    const color = Array.from(node.classList).find(isColorClass);
    if (color) return color;
  }
  return null;
}

// The disabled tone is for controls that are off: it is under WCAG AA for text.
export function liveTextInDisabledTone(container: ParentNode): Element[] {
  return Array.from(container.querySelectorAll('*')).filter((element) => {
    const ownText = Array.from(element.childNodes).some(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== ''
    );
    if (!ownText) return false;
    if (element.closest(':disabled, [aria-disabled="true"], [aria-hidden="true"]')) return false;
    const tone = toneOf(element) ?? '';
    return /^text-content-disabled(?:\/|$)/.test(tone) || tone.includes('--text-disabled');
  });
}
