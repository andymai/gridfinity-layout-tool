type MediaQueryChangeHandler = (event: MediaQueryListEvent) => void;

interface LooseMediaQueryList {
  addEventListener?: unknown;
  removeEventListener?: unknown;
  addListener?: unknown;
  removeListener?: unknown;
}

interface ModernMediaQueryList {
  addEventListener: (type: 'change', handler: MediaQueryChangeHandler) => void;
  removeEventListener: (type: 'change', handler: MediaQueryChangeHandler) => void;
}

interface LegacyMediaQueryList {
  addListener: (handler: MediaQueryChangeHandler) => void;
  removeListener: (handler: MediaQueryChangeHandler) => void;
}

function isModern(query: LooseMediaQueryList): query is ModernMediaQueryList {
  return (
    typeof query.addEventListener === 'function' && typeof query.removeEventListener === 'function'
  );
}

function isLegacy(query: LooseMediaQueryList): query is LegacyMediaQueryList {
  return typeof query.addListener === 'function' && typeof query.removeListener === 'function';
}

export function onMediaQueryChange(
  query: MediaQueryList,
  handler: MediaQueryChangeHandler
): () => void {
  const loose: LooseMediaQueryList = query;
  if (isModern(loose)) {
    loose.addEventListener('change', handler);
    return () => loose.removeEventListener('change', handler);
  }
  if (isLegacy(loose)) {
    loose.addListener(handler);
    return () => loose.removeListener(handler);
  }
  return () => undefined;
}
