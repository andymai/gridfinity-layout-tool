import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { usePreviewAnswer } from '@/shared/askAi/previewAnswer';
import { BAR_ROOM } from './useLabelsFit';
import { ProposalBar } from './ProposalBar';
import { ToolBar } from './ToolBar';

const offer = (answer: ReturnType<typeof usePreviewAnswer.getState>['answer']): void =>
  act(() => usePreviewAnswer.setState({ answer }));

describe('ProposalBar', () => {
  beforeEach(() => usePreviewAnswer.setState({ answer: null }));

  it('says that the change is not applied, and takes the answer', () => {
    const apply = vi.fn();
    const discard = vi.fn();
    render(<ProposalBar />);
    offer({ applyLabel: 'Make a new design', apply, discard, focusChat: null });
    const bar = screen.getByRole('group', { name: 'Preview, not applied yet' });
    expect(bar).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Make a new design' }));
    expect(apply).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: "Don't apply" }));
    expect(discard).toHaveBeenCalledOnce();
  });

  it('turns its buttons off while the card takes no answer', () => {
    render(<ProposalBar />);
    offer({ applyLabel: 'Apply', apply: null, discard: null, focusChat: null });
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Don't apply" })).toBeDisabled();
  });

  it('shows nothing without a card', () => {
    const { container } = render(<ProposalBar />);
    expect(container).toBeEmptyDOMElement();
  });

  describe('the keyboard after a press', () => {
    const tools = [
      { id: 'measure', label: 'Measure', icon: null, active: false, onPress: vi.fn() },
      { id: 'select', label: 'Select', icon: null, active: true, onPress: vi.fn() },
    ];
    const answered = (): void => act(() => usePreviewAnswer.setState({ answer: null }));
    /** As on a baseplate: the tools come in the place of the bar. */
    function View() {
      const waits = usePreviewAnswer((s) => s.answer !== null);
      return waits ? <ProposalBar /> : <ToolBar tools={tools} isMobile={false} givesWay={false} />;
    }
    const press = (name: string): void => {
      const button = screen.getByRole('button', { name });
      button.focus();
      fireEvent.click(button);
    };

    it.each(['Apply', "Don't apply"])('goes on in the tools after %s', (name) => {
      render(<View />);
      offer({ applyLabel: 'Apply', apply: answered, discard: answered, focusChat: null });
      press(name);
      expect(screen.getByRole('button', { name: 'Select' })).toHaveFocus();
    });

    it('goes to the chat while the chat is open', () => {
      render(
        <>
          <View />
          <input aria-label="Your question" />
        </>
      );
      const focusChat = (): void => screen.getByRole('textbox').focus();
      offer({ applyLabel: 'Apply', apply: answered, discard: answered, focusChat });
      press('Apply');
      expect(screen.getByRole('textbox')).toHaveFocus();
    });

    it('stays where the reader put it meanwhile, and does not move with no press', () => {
      render(
        <>
          <View />
          <input />
        </>
      );
      offer({ applyLabel: 'Apply', apply: vi.fn(), discard: vi.fn(), focusChat: null });
      press('Apply');
      screen.getByRole('textbox').focus();
      answered();
      expect(screen.getByRole('textbox')).toHaveFocus();
      screen.getByRole('textbox').blur();
      offer({ applyLabel: 'Apply', apply: vi.fn(), discard: vi.fn(), focusChat: null });
      answered();
      expect(document.body).toHaveFocus();
    });
  });

  it('puts its text over its buttons where one line has no room', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
      }
    );
    const wide = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(450);
    const room = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
    render(
      <div {...{ [BAR_ROOM]: '' }}>
        <ProposalBar />
      </div>
    );
    offer({ applyLabel: 'Apply', apply: vi.fn(), discard: vi.fn(), focusChat: null });
    expect(screen.getByRole('group')).toHaveClass('flex-col');
    wide.mockRestore();
    room.mockRestore();
    vi.unstubAllGlobals();
  });
});
