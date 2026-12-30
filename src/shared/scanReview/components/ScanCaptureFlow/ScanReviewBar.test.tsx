import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { setMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { resetAllStores } from '@/test/testUtils';
import type { SceneShape, SceneTrace } from '@/shared/scanTrace';
import { reviewedScan } from '../../reviewedScan';
import { ScanReviewBar } from './ScanReviewBar';

vi.mock(import('../../reviewedScan'), () => ({ reviewedScan: vi.fn() }));

const tool = (x: number): SceneShape => {
  const points = [
    { x, y: 10 },
    { x: x + 60, y: 10 },
    { x: x + 60, y: 30 },
    { x, y: 30 },
  ];
  return { imagePoints: points, outputPoints: points };
};

const scene = (units: 'mm' | 'px'): SceneTrace => ({
  shapes: [],
  units,
  card: null,
  grid: null,
  reference: null,
});

const bar = (units: 'mm' | 'px', shown: SceneShape[], over: { open?: boolean } = {}) => {
  const onToggle = vi.fn();
  const onSetLength = vi.fn();
  const onAskedTool = vi.fn();
  const onUndo = vi.fn();
  render(
    <ScanReviewBar
      scene={scene(units)}
      shown={shown}
      open={over.open ?? false}
      detailsId="details"
      onToggle={onToggle}
      onSetLength={onSetLength}
      onAskedTool={onAskedTool}
      onUndo={onUndo}
    />
  );
  return { onToggle, onSetLength, onAskedTool, onUndo };
};

describe('ScanReviewBar', () => {
  beforeEach(() => resetAllStores());

  it('gives the size of a lone tool that the photo measured', () => {
    bar('mm', [tool(10)]);
    expect(screen.getByText('≈ 60 × 20 mm')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('counts the tools when the photo holds several', () => {
    bar('mm', [tool(10), tool(100)]);
    expect(screen.getByText('2 tools found')).toBeInTheDocument();
  });

  it('asks for the length of the one tool of a photo with no size, and sets it', () => {
    const { onSetLength, onAskedTool } = bar('px', [tool(10)]);
    const field = screen.getByLabelText('How long is your tool (mm)?');
    expect(field).not.toHaveFocus();

    fireEvent.focus(field);
    expect(onAskedTool).toHaveBeenLastCalledWith(true);
    fireEvent.change(field, { target: { value: '120,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set' }));
    expect(onSetLength).toHaveBeenCalledWith(120.5);
    // The field goes away with the answer, so the Set itself lets the tool go.
    expect(onAskedTool).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();

    fireEvent.focus(field);
    fireEvent.blur(field);
    expect(onAskedTool).toHaveBeenLastCalledWith(false);
  });

  it('asks for the length in the unit of the app', () => {
    setMeasureUnit('in');
    bar('px', [tool(10)]);
    expect(screen.getByLabelText('How long is your tool (in)?')).toBeInTheDocument();
  });

  it('asks for the length of tool 1 when the photo holds several', () => {
    bar('px', [tool(10), tool(100)]);
    expect(screen.getByLabelText('How long is tool 1 (mm)?')).toBeInTheDocument();
    expect(screen.getByText('2 tools found')).toBeInTheDocument();
  });

  it('drops a typed length when another trace puts another tool first', () => {
    const [long, short] = [tool(10), tool(100)];
    const at = (shown: SceneShape[]) => (
      <ScanReviewBar
        scene={scene('px')}
        shown={shown}
        open={false}
        detailsId="details"
        onToggle={vi.fn()}
        onSetLength={vi.fn()}
      />
    );
    const { rerender } = render(at([long, short]));
    const field = () => screen.getByLabelText('How long is tool 1 (mm)?');
    fireEvent.change(field(), { target: { value: '90' } });

    // The same tool stays first: what the reader typed stays.
    rerender(at([long, short]));
    expect(field()).toHaveValue('90');

    rerender(at([short, long]));
    expect(field()).toHaveValue('');
  });

  it('opens the details, and leaves the size to them while they are open', () => {
    const { onToggle } = bar('mm', [tool(10)], { open: true });
    const details = screen.getByRole('button', { name: 'More details' });
    expect(details).toHaveAttribute('aria-expanded', 'true');
    expect(details).toHaveAttribute('aria-controls', 'details');
    expect(screen.queryByText('≈ 60 × 20 mm')).toBeNull();

    fireEvent.click(details);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  describe('with a way to Ask AI', () => {
    const canvas = document.createElement('canvas');
    const askAi = () => screen.queryByRole('button', { name: 'Ask AI about this scan' });
    const withAskAi = (shown: SceneShape[], disabled = false, units: 'mm' | 'px' = 'mm') => {
      const onAsked = vi.fn();
      const view = scene(units);
      render(
        <ScanReviewBar
          scene={view}
          shown={shown}
          open={false}
          detailsId="details"
          onToggle={vi.fn()}
          onSetLength={vi.fn()}
          askAi={{ canvas, onAsked }}
          disabled={disabled}
        />
      );
      return { onAsked, view };
    };
    afterEach(() => useAskAiEntry.setState({ ask: null }));

    it('takes the photo and the tools on screen to Ask AI, then tells the host', () => {
      const ask = vi.fn();
      useAskAiEntry.setState({ ask });
      const scan = { file: new Blob(['photo']), scene: scene('mm'), width: 1280, height: 960 };
      vi.mocked(reviewedScan).mockReturnValue(scan);
      const shown = [tool(10), tool(100)];
      const { onAsked, view } = withAskAi(shown);

      fireEvent.click(askAi() as HTMLElement);

      expect(reviewedScan).toHaveBeenCalledWith(canvas, view, shown);
      expect(ask).toHaveBeenCalledWith(expect.objectContaining({ way: 'scan', scan }));
      expect(onAsked).toHaveBeenCalledTimes(1);
    });

    it('shows no Ask AI with no tool on screen, in a host with no Ask AI, or with no way given', () => {
      useAskAiEntry.setState({ ask: vi.fn() });
      const empty = withAskAi([]);
      expect(askAi()).toBeNull();
      expect(empty.onAsked).not.toHaveBeenCalled();

      bar('mm', [tool(10)]);
      expect(askAi()).toBeNull();

      useAskAiEntry.setState({ ask: null });
      withAskAi([tool(10)]);
      expect(askAi()).toBeNull();
    });

    it('holds Ask AI back while the scan is busy', () => {
      useAskAiEntry.setState({ ask: vi.fn() });
      withAskAi([tool(10)], true);
      expect(askAi()).toBeDisabled();
    });

    it('waits for a scale, while the bar asks for the length that sets it', () => {
      const ask = vi.fn();
      useAskAiEntry.setState({ ask });
      withAskAi([tool(10)], false, 'px');
      expect(screen.getByLabelText('How long is your tool (mm)?')).toBeInTheDocument();
      expect(askAi()).toBeDisabled();
      fireEvent.click(askAi() as HTMLElement);
      expect(ask).not.toHaveBeenCalled();
    });
  });

  it('undoes the last change', () => {
    const { onUndo } = bar('mm', [tool(10)]);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});
