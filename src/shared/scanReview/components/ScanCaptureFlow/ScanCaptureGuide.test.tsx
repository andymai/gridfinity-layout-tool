import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useTranslation } from '@/i18n';
import { CaptureGuide, CardStatusIcon, ProgressSteps } from './ScanCaptureGuide';

function GuideHarness() {
  const t = useTranslation();
  return <CaptureGuide t={t} />;
}

describe('ScanPageGuide', () => {
  it('lists the three steps in order', () => {
    render(<ProgressSteps current="review" labels={['Capture', 'Review', 'Done']} />);
    const text = screen.getByText('Capture').closest('ol, ul, div')?.textContent ?? '';
    expect(text.indexOf('Capture')).toBeLessThan(text.indexOf('Review'));
    expect(text.indexOf('Review')).toBeLessThan(text.indexOf('Done'));
  });

  it('draws a status glyph for both outcomes', () => {
    const { container: okRoot } = render(<CardStatusIcon ok />);
    const { container: badRoot } = render(<CardStatusIcon ok={false} />);
    expect(okRoot.querySelector('svg')).not.toBeNull();
    expect(badRoot.querySelector('svg')).not.toBeNull();
    expect(okRoot.innerHTML).not.toBe(badRoot.innerHTML);
  });

  it('gives three short steps in order, with the long tips folded', () => {
    render(<GuideHarness />);
    const steps = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(steps).toEqual([
      '1Lay the tool flat on a plain surface',
      '2Put paper under it, or a card beside it',
      '3Shoot straight down, from high up',
    ]);
    // The photo carries the same three numbers, at the tool, the card and the camera's line.
    const photo = screen.getByRole('img').parentElement;
    expect(
      [...(photo?.querySelectorAll('span[aria-hidden="true"]') ?? [])].map((m) => m.textContent)
    ).toEqual(['1', '2', '3']);
    expect(screen.getByRole('button', { name: 'More tips' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.queryByText(/print the calibration sheet/)).toBeNull();
  });

  it('opens the five long tips from More tips, and folds them again', () => {
    render(<GuideHarness />);
    const more = screen.getByRole('button', { name: 'More tips' });
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    const tips = document.getElementById(more.getAttribute('aria-controls') ?? '');
    expect(tips?.querySelectorAll('li')).toHaveLength(5);
    expect(screen.getByText(/print the calibration sheet/)).toBeInTheDocument();
    expect(screen.getByText(/Leave a gap between each one/)).toBeInTheDocument();

    fireEvent.click(more);
    expect(screen.queryByText(/print the calibration sheet/)).toBeNull();
  });

  it('keeps the privacy line in view with the tips folded', () => {
    render(<GuideHarness />);
    expect(screen.getByText(/Your photo stays on your phone/)).toBeInTheDocument();
  });

  it('shows the example photo inside the capture guide', () => {
    const { container } = render(<GuideHarness />);
    expect(container.querySelector('img[src="/images/scan/scan-example.webp"]')).not.toBeNull();
  });
});
