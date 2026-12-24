let pending = false;

export function requestTraySearchFocus(): void {
  pending = true;
}

export function takeTraySearchFocus(): boolean {
  const requested = pending;
  pending = false;
  return requested;
}
