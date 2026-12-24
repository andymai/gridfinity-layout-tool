/**
 * Keys that an open editor keeps from the 3D view beside it. Both listen on the
 * window and listen again as their state changes, so neither can rely on being
 * first to stop an event.
 */
type KeyClaim = (e: KeyboardEvent) => boolean;

const claims = new Set<{ readonly owns: KeyClaim }>();

export function claimKeys(owns: KeyClaim): () => void {
  const claim = { owns };
  claims.add(claim);
  return () => {
    claims.delete(claim);
  };
}

export function isKeyClaimed(e: KeyboardEvent): boolean {
  return [...claims].some((claim) => claim.owns(e));
}
