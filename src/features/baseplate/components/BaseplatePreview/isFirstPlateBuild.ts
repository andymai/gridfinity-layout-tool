interface PlateBuildState {
  /** The plate itself, whole or in pieces, without the stack towers. */
  readonly hasPlateMesh: boolean;
  readonly isGenerating: boolean;
  readonly hasError: boolean;
}

/**
 * The first build of a plate with no draft, such as a shaped one. The scene shows
 * with only the plate's outline, because the exact mesh can be a long wait.
 */
export function isFirstPlateBuild({
  hasPlateMesh,
  isGenerating,
  hasError,
}: PlateBuildState): boolean {
  return isGenerating && !hasError && !hasPlateMesh;
}
