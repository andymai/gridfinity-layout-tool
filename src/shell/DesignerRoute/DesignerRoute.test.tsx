import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { AskAiSlots } from '@/shared/types/askAiSlots';
import { DesignerRoute } from './DesignerRoute';

const received = vi.hoisted((): { slots?: AskAiSlots } => ({}));

vi.mock('@/features/bin-designer/components/DesignerPage', () => ({
  DesignerPage: (slots: AskAiSlots) => {
    received.slots = slots;
    return <div data-testid="designer-page" />;
  },
}));

describe('DesignerRoute', () => {
  it('hands the bin designer the Ask AI slots', () => {
    const AskAiButton = () => null;
    const askAiDock = <div />;
    render(<DesignerRoute AskAiButton={AskAiButton} askAiDock={askAiDock} />);
    expect(screen.getByTestId('designer-page')).toBeInTheDocument();
    expect(received.slots).toEqual({ AskAiButton, askAiDock });
  });
});
