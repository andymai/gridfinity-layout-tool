import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useSettingsStore } from '@/core/store/settings';
import { usePreviewAnswer } from '@/shared/askAi/previewAnswer';
import { DEFAULT_BIN_PARAMS } from '../../constants';
import { useDesignerStore } from '../../store/designer';
import { useDesignPreviewStore, type DesignPreviewSession } from '../../store/designPreview';
import { useDisplayedDesigner } from '../../store/displayedDesign';
import type { GenerationResult } from '../../types';

const { finishDesignPreviewLeave } = vi.hoisted(() => ({ finishDesignPreviewLeave: vi.fn() }));
vi.mock('../../utils/designPreview', () => ({
  DESIGN_PREVIEW_LEAVE_MS: 220,
  finishDesignPreviewLeave,
}));

// The canvas has its own tests; this one stands in to show what it is handed.
vi.mock('../PreviewCanvas', () => ({
  PreviewCanvas: ({ canvasRole, answerBar }: { canvasRole?: string; answerBar?: ReactNode }) => {
    const width = useDisplayedDesigner((s) => s.params.width);
    return (
      <div data-testid="canvas" data-role={canvasRole} data-width={width}>
        {answerBar}
      </div>
    );
  },
}));

vi.mock('@/shared/hooks/usePrefersReducedMotion', () => ({
  usePrefersReducedMotion: () => false,
}));

import { DesignPreviewLayer } from './DesignPreviewLayer';

const MESH: GenerationResult = {
  vertices: new Float32Array(9),
  normals: new Float32Array(9),
  indices: new Uint32Array([0, 1, 2]),
  edgeVertices: new Float32Array(0),
  error: null,
  timingMs: 1,
};

function session(patch: Partial<DesignPreviewSession> = {}): DesignPreviewSession {
  return {
    id: 1,
    phase: 'open',
    error: null,
    params: { ...DEFAULT_BIN_PARAMS, width: 5 },
    proposal: { ...DEFAULT_BIN_PARAMS, width: 5 },
    generation: { status: 'complete', mesh: MESH, isDraft: false },
    splitPieceMeshes: [],
    ...patch,
  };
}

describe('DesignPreviewLayer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useDesignPreviewStore.setState({ session: null });
    usePreviewAnswer.setState({ answer: null });
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 2 } });
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, reduceMotion: false } }));
  });

  it('shows nothing without a proposal, or before its first mesh', () => {
    render(<DesignPreviewLayer />);
    expect(screen.queryByTestId('design-preview-layer')).not.toBeInTheDocument();

    act(() =>
      useDesignPreviewStore.setState({
        session: session({ generation: { status: 'generating', mesh: null, isDraft: false } }),
      })
    );
    expect(screen.queryByTestId('design-preview-layer')).not.toBeInTheDocument();
  });

  it('draws the proposal in a preview canvas with a badge', () => {
    useDesignPreviewStore.setState({ session: session() });
    render(<DesignPreviewLayer />);

    const canvas = screen.getByTestId('canvas');
    expect(canvas).toHaveAttribute('data-role', 'preview');
    expect(canvas, 'the proposal, not the live design').toHaveAttribute('data-width', '5');
    expect(screen.getByText('Preview, not applied yet')).toBeInTheDocument();
  });

  it('says it one time: in the bar of the card, or in the badge without one', () => {
    useDesignPreviewStore.setState({ session: session() });
    render(<DesignPreviewLayer />);
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    act(() =>
      usePreviewAnswer.setState({
        answer: { applyLabel: 'Apply', apply: vi.fn(), discard: null, focusChat: null },
      })
    );
    expect(screen.getAllByText('Preview, not applied yet')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
  });

  it.each(['applied', 'leaving'] as const)('says nothing once the change is %s', (phase) => {
    usePreviewAnswer.setState({
      answer: { applyLabel: 'Apply', apply: vi.fn(), discard: null, focusChat: null },
    });
    useDesignPreviewStore.setState({ session: session({ phase }) });
    render(<DesignPreviewLayer />);
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    act(() => usePreviewAnswer.setState({ answer: null }));
    expect(screen.queryByText('Preview, not applied yet')).toBeNull();
  });

  it('follows a revised proposal in the same canvas', () => {
    useDesignPreviewStore.setState({ session: session() });
    render(<DesignPreviewLayer />);
    const canvas = screen.getByTestId('canvas');

    act(() =>
      useDesignPreviewStore.setState({
        session: session({ id: 2, params: { ...DEFAULT_BIN_PARAMS, width: 6 } }),
      })
    );
    expect(screen.getByTestId('canvas')).toBe(canvas);
    expect(canvas).toHaveAttribute('data-width', '6');
  });

  it('fades out while leaving, and lets the timer end it', () => {
    useDesignPreviewStore.setState({ session: session() });
    render(<DesignPreviewLayer />);
    act(() => useDesignPreviewStore.setState({ session: session({ phase: 'leaving' }) }));

    const layer = screen.getByTestId('design-preview-layer');
    expect(layer).toHaveClass('opacity-0');
    expect(layer).toHaveClass('transition-opacity');
    expect(finishDesignPreviewLeave).not.toHaveBeenCalled();
  });

  it('ends at once with reduced motion', () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, reduceMotion: true } }));
    useDesignPreviewStore.setState({ session: session() });
    render(<DesignPreviewLayer />);
    expect(screen.getByTestId('design-preview-layer')).not.toHaveClass('transition-opacity');

    act(() => useDesignPreviewStore.setState({ session: session({ phase: 'leaving' }) }));
    expect(finishDesignPreviewLeave).toHaveBeenCalled();
  });
});
