import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import type { ReviewedScan } from '../../reviewedScan';
import { AskAiScanButton } from './AskAiScanButton';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const reviewed: ReviewedScan = {
  file: new Blob(['photo']),
  scene: { shapes: [], units: 'mm', card: null, grid: null, reference: null },
  width: 1280,
  height: 960,
};
const button = () => screen.queryByRole('button', { name: 'scan.askAi.label' });

describe('AskAiScanButton', () => {
  const ask = vi.fn();
  beforeEach(() => {
    ask.mockReset();
    useAskAiEntry.setState({ ask });
  });

  it('hides while Ask AI does not show', () => {
    useAskAiEntry.setState({ ask: null });
    render(<AskAiScanButton scan={() => reviewed} onAsked={vi.fn()} />);
    expect(button()).toBeNull();
  });

  it('takes the scan on screen to Ask AI with a question, then closes the scan', () => {
    const onAsked = vi.fn(() => expect(ask).toHaveBeenCalledTimes(1));
    render(<AskAiScanButton scan={() => reviewed} onAsked={onAsked} />);

    expect(button()).toHaveTextContent('askAi.title');
    fireEvent.click(button() as HTMLElement);

    expect(ask).toHaveBeenCalledWith({
      way: 'scan',
      text: 'scan.askAi.question',
      scan: reviewed,
    });
    expect(onAsked).toHaveBeenCalledTimes(1);
  });

  it('says why it waits', () => {
    render(
      <AskAiScanButton scan={() => reviewed} onAsked={vi.fn()} disabled waitsFor="Set the scale." />
    );
    expect(button()).toHaveAccessibleDescription('Set the scale.');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Set the scale.');
  });

  it('keeps the scan open when it has nothing to take', () => {
    const onAsked = vi.fn();
    render(<AskAiScanButton scan={() => null} onAsked={onAsked} />);

    fireEvent.click(button() as HTMLElement);

    expect(ask).not.toHaveBeenCalled();
    expect(onAsked).not.toHaveBeenCalled();
  });

  it('reads the scan at the click, and waits while a redraw is under way', () => {
    const scan = vi.fn(() => reviewed);
    const { rerender } = render(<AskAiScanButton scan={scan} onAsked={vi.fn()} disabled />);
    expect(scan).not.toHaveBeenCalled();
    expect(button()).toBeDisabled();
    fireEvent.click(button() as HTMLElement);
    expect(ask).not.toHaveBeenCalled();

    rerender(<AskAiScanButton scan={scan} onAsked={vi.fn()} />);
    fireEvent.click(button() as HTMLElement);
    expect(scan).toHaveBeenCalledTimes(1);
  });
});
