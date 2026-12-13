import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type * as DesignSystem from '@/design-system';
import { LAYOUT_DEFAULT_BOUNDS } from '@/shared/schema/layoutDefaultBounds';
import { DefaultsTab } from './DefaultsTab';

const mockUpdateSetting = vi.hoisted(() => vi.fn());
const mockAddToast = vi.hoisted(() => vi.fn());
const mockSetShowSaveCategoriesConfirm = vi.hoisted(() => vi.fn());
const mockHandleSaveCategoriesAsDefaults = vi.hoisted(() => vi.fn());
const mockDrawerState = vi.hoisted(() => ({
  hasCustomCategoryDefaults: false,
}));

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

vi.mock('zustand/shallow', () => ({
  useShallow: (fn: unknown) => fn,
}));

vi.mock('@/core/store', () => ({
  useSettingsStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      settings: {
        defaultDrawerWidth: 4,
        defaultDrawerDepth: 4,
        defaultDrawerHeight: 6,
        defaultLayerHeight: 3,
        defaultPrintBedSize: 256,
        defaultGridUnitMm: 42,
        defaultCategories: null,
        printSettings: {
          filamentCostPerKg: 20,
          layerHeightMm: 0.2,
          infillPercent: 15,
        },
      },
      updateSetting: mockUpdateSetting,
    }),
}));

vi.mock('@/core/store/toast', () => ({
  useToastStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ addToast: mockAddToast }),
  INITIAL_TOAST_STATE: {},
}));

vi.mock('@/shared/hooks/useDrawerSettings', () => ({
  useDrawerSettings: () => ({
    drawer: { width: 4, depth: 4, height: 6 },
    gridUnitMm: 42,
    printBedSize: 256,
    activeLayerHeight: 3,
    currentCategories: [
      { id: 'coral', name: 'Coral', color: '#f87171' },
      { id: 'sky', name: 'Sky', color: '#38bdf8' },
    ],
    showSaveCategoriesConfirm: false,
    setShowSaveCategoriesConfirm: mockSetShowSaveCategoriesConfirm,
    handleSaveCategoriesAsDefaults: mockHandleSaveCategoriesAsDefaults,
    hasCustomCategoryDefaults: mockDrawerState.hasCustomCategoryDefaults,
  }),
}));

vi.mock('@/design-system', async (importActual) => {
  const actual = await importActual<typeof DesignSystem>();
  return {
    ...actual,
    Stepper: ({
      'aria-label': ariaLabel,
      min,
      max,
      step,
      onChange,
      onStep,
    }: {
      'aria-label': string;
      min: number;
      max: number;
      step?: number;
      onChange: (value: number) => void;
      onStep: (delta: number) => void;
    }) => (
      <div data-testid={`stepper-${ariaLabel}`} data-min={min} data-max={max} data-step={step ?? 1}>
        {ariaLabel}
        <button data-testid={`low-${ariaLabel}`} onClick={() => onChange(-1000)} />
        <button data-testid={`high-${ariaLabel}`} onClick={() => onChange(10_000)} />
        <button data-testid={`typed-${ariaLabel}`} onClick={() => onChange(41.8)} />
        <button data-testid={`up-${ariaLabel}`} onClick={() => onStep(1)} />
      </div>
    ),
  };
});

vi.mock('@/shared/components/PrintBedInput', () => ({
  PrintBedInput: ({ onChange }: { onChange: (w: number, d?: number) => void }) => (
    <>
      <button data-testid="bed-unlinked" onClick={() => onChange(10, 9000)} />
      <button data-testid="bed-square" onClick={() => onChange(300)} />
    </>
  ),
}));

vi.mock('@/shared/components/PrinterPresetSelect', () => ({
  PrinterPresetSelect: () => null,
}));

vi.mock('@/shared/components/DeferredNumberInput', () => ({
  DeferredNumberInput: ({ id }: { id: string }) => <input data-testid={`input-${id}`} />,
}));

vi.mock('@/shared/components/SettingsRow', () => ({
  SettingsRow: ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div data-testid={`settings-row-${label}`}>{children}</div>
  ),
}));

vi.mock('@/shared/components/ConfirmDialog', () => ({
  ConfirmDialog: ({
    isOpen,
    onConfirm,
    onCancel,
    title,
  }: {
    isOpen: boolean;
    onConfirm: () => void;
    onCancel: () => void;
    title: string;
  }) =>
    isOpen ? (
      <div data-testid="confirm-dialog">
        <span>{title}</span>
        <button data-testid="confirm-btn" onClick={onConfirm}>
          Confirm
        </button>
        <button data-testid="cancel-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    ) : null,
}));

describe('DefaultsTab', () => {
  beforeEach(() => {
    mockUpdateSetting.mockClear();
    mockAddToast.mockClear();
    mockDrawerState.hasCustomCategoryDefaults = false;
  });

  it('renders default preferences heading', () => {
    render(<DefaultsTab />);
    expect(screen.getByText('settings.defaultPreferences')).toBeInTheDocument();
  });

  it('renders stepper controls for dimensions', () => {
    render(<DefaultsTab />);
    expect(screen.getByTestId('stepper-common.width')).toBeInTheDocument();
    expect(screen.getByTestId('stepper-common.depth')).toBeInTheDocument();
  });

  it('renders copy from layout button', () => {
    render(<DefaultsTab />);
    expect(screen.getByText('settings.copyFromCurrentLayout')).toBeInTheDocument();
  });

  it('clicking copy-from-layout button shows confirm dialog', () => {
    render(<DefaultsTab />);
    const copyBtn = screen.getByText('settings.copyFromCurrentLayout');
    fireEvent.click(copyBtn);
    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument();
  });

  it.each([
    ['common.width', 'defaultDrawerWidth'],
    ['common.depth', 'defaultDrawerDepth'],
    ['common.height', 'defaultDrawerHeight'],
    ['settings.defaultLayerHeight', 'defaultLayerHeight'],
    ['settings.defaultGridUnit', 'defaultGridUnitMm'],
  ] as const)('bounds the %s stepper by the shared bounds of %s', (label, key) => {
    render(<DefaultsTab />);
    const { min, max } = LAYOUT_DEFAULT_BOUNDS[key];
    const stepper = screen.getByTestId(`stepper-${label}`);
    expect(stepper).toHaveAttribute('data-min', String(min));
    expect(stepper).toHaveAttribute('data-max', String(max));
    fireEvent.click(screen.getByTestId(`low-${label}`));
    expect(mockUpdateSetting).toHaveBeenLastCalledWith(key, min);
    fireEvent.click(screen.getByTestId(`high-${label}`));
    expect(mockUpdateSetting).toHaveBeenLastCalledWith(key, max);
  });

  it.each([
    ['common.width', 'defaultDrawerWidth', 0.5, 4.5],
    ['common.depth', 'defaultDrawerDepth', 0.5, 4.5],
    ['common.height', 'defaultDrawerHeight', 1, 7],
    ['settings.defaultLayerHeight', 'defaultLayerHeight', 1, 4],
    ['settings.defaultGridUnit', 'defaultGridUnitMm', 1, 43],
  ] as const)('steps %s by its own step', (label, key, step, next) => {
    render(<DefaultsTab />);
    expect(screen.getByTestId(`stepper-${label}`)).toHaveAttribute('data-step', String(step));
    fireEvent.click(screen.getByTestId(`up-${label}`));
    expect(mockUpdateSetting).toHaveBeenLastCalledWith(key, next);
  });

  it('keeps a typed grid unit inside the bounds as it is', () => {
    render(<DefaultsTab />);
    fireEvent.click(screen.getByTestId('typed-settings.defaultGridUnit'));
    expect(mockUpdateSetting).toHaveBeenLastCalledWith('defaultGridUnitMm', 41.8);
  });

  it('clamps the print bed to the shared bounds, and keeps a square bed unset', () => {
    render(<DefaultsTab />);
    fireEvent.click(screen.getByTestId('bed-unlinked'));
    expect(mockUpdateSetting).toHaveBeenCalledWith('defaultPrintBedSize', 42);
    expect(mockUpdateSetting).toHaveBeenLastCalledWith('defaultPrintBedDepth', 3000);
    fireEvent.click(screen.getByTestId('bed-square'));
    expect(mockUpdateSetting).toHaveBeenCalledWith('defaultPrintBedSize', 300);
    expect(mockUpdateSetting).toHaveBeenLastCalledWith('defaultPrintBedDepth', undefined);
  });

  it('does not render category sections (moved to Categories tab)', () => {
    render(<DefaultsTab />);
    expect(screen.queryByText('settings.defaultCategories')).not.toBeInTheDocument();
  });
});
