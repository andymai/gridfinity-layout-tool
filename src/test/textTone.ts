const COLOR_CLASS =
  /^text-(?:content|accent|error|warning|success|info|white|black|inherit|current|\[)/;

function toneOf(element: Element): string | null {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const inline = node instanceof HTMLElement ? node.style.color : '';
    if (inline) return inline;
    const color = Array.from(node.classList).find((name) => COLOR_CLASS.test(name));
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
    const tone = toneOf(element);
    return tone === 'text-content-disabled' || tone === 'var(--text-disabled)';
  });
}
