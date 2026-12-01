import { render, screen } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { LabsTab } from './LabsTab';

const mockToggleFeature = vi.hoisted(() => vi.fn());
const mockEnabledFeatures = vi.hoisted((): Record<string, boolean> => ({ binDesigner: true }));
const mockFeatures = vi.hoisted(() => ({
  toggleable: [
    {
      id: 'binDesigner',
      titleKey: 'labs.binDesigner.title',
      descriptionKey: 'labs.binDesigner.desc',
    },
  ] as Array<{ id: string; titleKey: string; descriptionKey: string }>,
}));

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const askAi = vi.hoisted(() => ({ door: false, checks: 0 }));
vi.mock('@/features/ask-ai/store/askAiStore', () => ({
  useAskAiStore: (selector: (state: { door: boolean }) => unknown) =>
    selector({ door: askAi.door }),
  checkAskAiAvailability: () => {
    askAi.checks += 1;
    return Promise.resolve();
  },
}));

const trace = vi.hoisted(() => ({ door: false, checks: 0, forgets: 0 }));
vi.mock('@/shared/scanReview/serverTraceConsent', () => ({
  useServerTrace: (selector: (state: { door: boolean | null }) => unknown) =>
    selector({ door: trace.door }),
  checkServerTraceDoor: () => {
    trace.checks += 1;
    return Promise.resolve(trace.door);
  },
  forgetServerTraceAnswer: () => {
    trace.forgets += 1;
  },
}));

vi.mock('zustand/shallow', () => ({
  useShallow: (fn: unknown) => fn,
}));

vi.mock('@/core/store', () => ({
  useLabsStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      toggleFeature: mockToggleFeature,
      preferences: { enabledFeatures: mockEnabledFeatures },
    }),
}));

vi.mock('@/core/labs', () => ({
  get FEATURE_FLAGS() {
    return mockFeatures.toggleable;
  },
}));

vi.mock('@/features/labs/components', () => ({
  FeatureCard: ({
    feature,
    isEnabled,
    onToggle,
  }: {
    feature: { titleKey: string };
    isEnabled: boolean;
    onToggle: () => void;
  }) => (
    <div
      data-testid="feature-card"
      data-enabled={isEnabled}
      role="button"
      tabIndex={0}
      onClick={onToggle}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggle();
        }
      }}
    >
      {feature.titleKey}
    </div>
  ),
  SparklesIcon: ({ className }: { className?: string }) => (
    <svg className={className} data-testid="sparkles-icon" />
  ),
  EngineSelector: () => <div data-testid="engine-selector">Engine Selector</div>,
  KERNEL_FEATURE_IDS: ['brepkit_kernel'] as const,
}));

const BIN_DESIGNER_CARD = {
  id: 'binDesigner',
  titleKey: 'labs.binDesigner.title',
  descriptionKey: 'labs.binDesigner.desc',
};

afterEach(() => {
  mockFeatures.toggleable = [BIN_DESIGNER_CARD];
  askAi.door = false;
  trace.door = false;
  trace.forgets = 0;
  delete mockEnabledFeatures.server_trace;
  mockToggleFeature.mockClear();
});

describe('LabsTab', () => {
  it('renders labs heading', () => {
    render(<LabsTab />);
    expect(screen.getByText('settings.labs')).toBeInTheDocument();
  });

  it('renders feature cards', () => {
    render(<LabsTab />);
    expect(screen.getByTestId('feature-card')).toBeInTheDocument();
  });

  it('FeatureCard receives correct isEnabled and onToggle props', () => {
    mockEnabledFeatures.binDesigner = true;
    render(<LabsTab />);
    const card = screen.getByTestId('feature-card');
    expect(card).toHaveAttribute('data-enabled', 'true');
  });

  it('renders empty state when no toggleable features', () => {
    mockFeatures.toggleable = [];
    render(<LabsTab />);
    expect(screen.getByText('settings.labsEmpty')).toBeInTheDocument();
  });

  it('lists the Ask AI card only while the app door is open for this reader', () => {
    mockFeatures.toggleable = [
      BIN_DESIGNER_CARD,
      { id: 'ask_ai', titleKey: 'labs.askAi.name', descriptionKey: 'labs.askAi.description' },
    ];
    const checksBefore = askAi.checks;
    const { rerender } = render(<LabsTab />);
    expect(askAi.checks).toBe(checksBefore + 1);
    expect(screen.queryByText('labs.askAi.name')).not.toBeInTheDocument();
    expect(screen.getByText('labs.binDesigner.title')).toBeInTheDocument();
    askAi.door = true;
    rerender(<LabsTab />);
    expect(screen.getByText('labs.askAi.name')).toBeInTheDocument();
  });

  it('lists the server trace card only while the trace server is on', () => {
    mockFeatures.toggleable = [
      BIN_DESIGNER_CARD,
      {
        id: 'server_trace',
        titleKey: 'labs.serverTrace.name',
        descriptionKey: 'labs.serverTrace.description',
      },
    ];
    const checksBefore = trace.checks;
    const { rerender } = render(<LabsTab />);
    expect(trace.checks).toBe(checksBefore + 1);
    expect(screen.queryByText('labs.serverTrace.name')).not.toBeInTheDocument();
    trace.door = true;
    rerender(<LabsTab />);
    expect(screen.getByText('labs.serverTrace.name')).toBeInTheDocument();
  });

  it('keeps the server trace card while its switch is on, so it can be turned off', () => {
    trace.door = false;
    mockFeatures.toggleable = [
      {
        id: 'server_trace',
        titleKey: 'labs.serverTrace.name',
        descriptionKey: 'labs.serverTrace.description',
      },
    ];
    mockEnabledFeatures.server_trace = true;
    render(<LabsTab />);
    expect(screen.getByText('labs.serverTrace.name')).toHaveAttribute('data-enabled', 'true');
  });

  it('forgets the upload answer when the server trace switch goes off, not on', () => {
    trace.door = true;
    mockFeatures.toggleable = [
      {
        id: 'server_trace',
        titleKey: 'labs.serverTrace.name',
        descriptionKey: 'labs.serverTrace.description',
      },
    ];
    mockEnabledFeatures.server_trace = false;
    const { rerender } = render(<LabsTab />);
    screen.getByText('labs.serverTrace.name').click();
    expect(trace.forgets).toBe(0);
    expect(mockToggleFeature).toHaveBeenLastCalledWith('server_trace');

    mockEnabledFeatures.server_trace = true;
    rerender(<LabsTab />);
    screen.getByText('labs.serverTrace.name').click();
    expect(trace.forgets).toBe(1);
  });

  it('renders the EngineSelector', () => {
    render(<LabsTab />);
    expect(screen.getByTestId('engine-selector')).toBeInTheDocument();
  });
});
