const unhosted = new Set<() => void>();
let hosts = 0;

/**
 * Marks a mounted designer that builds the store's design, until the returned
 * function runs. No build lands while none is mounted, so a wait for one ends
 * when the last one unmounts.
 */
export function hostBuilds(): () => void {
  hosts += 1;
  let hosting = true;
  return () => {
    if (!hosting) return;
    hosting = false;
    hosts -= 1;
    if (hosts === 0) for (const listener of [...unhosted]) listener();
  };
}

export const buildsHosted = (): boolean => hosts > 0;

export function onBuildsUnhosted(listener: () => void): () => void {
  unhosted.add(listener);
  return () => unhosted.delete(listener);
}
