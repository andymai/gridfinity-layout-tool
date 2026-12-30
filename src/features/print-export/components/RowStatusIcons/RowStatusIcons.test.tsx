import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RowStatusIcons, RowWarnings, SplitIcon } from '@/features/print-export/components';

describe('RowStatusIcons', () => {
  it('marks a row with notes and custom properties', () => {
    render(
      <RowStatusIcons
        row={{ notes: 'M3', customProperties: { SKU: 'A1' } }}
        iconClassName="w-3 h-3"
      />
    );

    expect(screen.getByTitle('M3')).toContainElement(screen.getByLabelText('Has notes'));
    expect(screen.getByTitle('1 custom property')).toContainElement(
      screen.getByLabelText('Has custom properties')
    );
  });

  it('draws nothing for a row without notes or custom properties', () => {
    const { container } = render(
      <RowStatusIcons row={{ notes: '', customProperties: {} }} iconClassName="w-3 h-3" />
    );

    expect(container).toBeEmptyDOMElement();
  });
});

describe('RowWarnings', () => {
  it('warns about blank label tabs and about a bin larger than the bed', () => {
    render(
      <RowWarnings row={{ labelTabsWithoutText: true, keptWhole: true }} className="text-xs" />
    );

    expect(screen.getByText('Label tabs are blank')).toBeInTheDocument();
    expect(screen.getByText('Exceeds print size, prints in one piece')).toBeInTheDocument();
  });

  it('draws nothing for a row that has no problem', () => {
    const { container } = render(<RowWarnings row={{}} className="text-xs" />);

    expect(container).toBeEmptyDOMElement();
  });
});

describe('SplitIcon', () => {
  it('turns over while the preview is open', () => {
    const { rerender } = render(
      <SplitIcon expanded={false} className="w-3 h-3" label="Show the split" />
    );
    expect(screen.getByLabelText('Show the split')).not.toHaveClass('rotate-180');

    rerender(<SplitIcon expanded className="w-3 h-3" label="Show the split" />);

    expect(screen.getByLabelText('Show the split')).toHaveClass('rotate-180');
  });
});
