interface Steps {
  readonly past: readonly { readonly step?: number }[];
  readonly future: readonly { readonly step?: number }[];
}

export function stepUndone(step: number | undefined, { past, future }: Steps): boolean | null {
  if (step === undefined) return null;
  if (future.some((entry) => entry.step === step)) return true;
  return past.some((entry) => entry.step === step) ? false : null;
}
