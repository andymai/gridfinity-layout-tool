import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useBaseplateKeyboard } from './useBaseplateKeyboard';

function renderKeys() {
  const actions = {
    onCameraPreset: vi.fn(),
    onResetView: vi.fn(),
    onFitView: vi.fn(),
    onToggleWireframe: vi.fn(),
    onToggleXray: vi.fn(),
    onToggleCut: vi.fn(),
    onToggleProjection: vi.fn(),
  };
  renderHook(() => useBaseplateKeyboard(actions));
  return actions;
}

function press(key: string, target: HTMLElement | Window = window, init: KeyboardEventInit = {}) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  );
}

const calls = (actions: ReturnType<typeof renderKeys>): number =>
  Object.values(actions).reduce((sum, action) => sum + action.mock.calls.length, 0);

describe('useBaseplateKeyboard', () => {
  afterEach(() => document.body.replaceChildren());

  it.each([
    ['r', 'onResetView'],
    ['f', 'onFitView'],
    ['w', 'onToggleWireframe'],
    ['x', 'onToggleXray'],
    ['s', 'onToggleCut'],
    ['p', 'onToggleProjection'],
  ] as const)('%s and its capital run %s and nothing else', (key, action) => {
    const actions = renderKeys();
    press(key);
    press(key.toUpperCase());
    expect(actions[action]).toHaveBeenCalledTimes(2);
    expect(calls(actions)).toBe(2);
  });

  it('has the four camera views on the number keys', () => {
    const actions = renderKeys();
    for (const key of ['1', '2', '3', '4']) press(key);
    expect(actions.onCameraPreset.mock.calls.flat()).toEqual(['front', 'side', 'top', 'isometric']);
  });

  it.each(['input', 'select', 'textarea'])('leaves the keys alone in a focused %s', (tag) => {
    const actions = renderKeys();
    const field = document.body.appendChild(document.createElement(tag));
    for (const key of ['1', 'r', 's', 'x']) press(key, field);
    expect(calls(actions)).toBe(0);
  });

  it('leaves browser shortcuts such as Ctrl+S alone', () => {
    const actions = renderKeys();
    press('s', window, { ctrlKey: true });
    press('r', window, { metaKey: true });
    expect(calls(actions)).toBe(0);
  });
});
