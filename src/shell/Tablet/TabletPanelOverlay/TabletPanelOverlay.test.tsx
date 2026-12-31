import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, render } from '@testing-library/react';
import { AskAiComposer } from '@/features/ask-ai/components/AskAiComposer';
import { NO_ALLOWANCE } from '@/features/ask-ai/hooks/useAllowance';
import { AskAiEffortPicker } from '@/features/ask-ai/components/AskAiEffortPicker';
import type { AskAiEffortPickerProps } from '@/features/ask-ai/components/AskAiEffortPicker';
import { PrintedMark } from '@/features/print-export/components';
import { TabletPanelOverlay } from './TabletPanelOverlay';
import { resetAllStores } from '@/test/testUtils';

describe('TabletPanelOverlay', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  it('renders without crashing when closed', () => {
    const onClose = vi.fn();
    render(
      <TabletPanelOverlay isOpen={false} onClose={onClose} side="left">
        <div>Content</div>
      </TabletPanelOverlay>
    );
  });

  it('renders when open', () => {
    const onClose = vi.fn();
    const { getByText } = render(
      <TabletPanelOverlay isOpen={true} onClose={onClose} side="right">
        <div>Panel Content</div>
      </TabletPanelOverlay>
    );
    expect(getByText('Panel Content')).toBeInTheDocument();
  });

  it('stretches the panel to the screen height, so the sidebar keeps its dock on screen', () => {
    const { getByText } = render(
      <TabletPanelOverlay isOpen={true} onClose={vi.fn()} side="left">
        <aside>Sidebar</aside>
      </TabletPanelOverlay>
    );
    const container = getByText('Sidebar').parentElement;
    expect(container).toHaveClass('fixed', 'top-0', 'bottom-0', 'flex');
  });

  it('leaves Escape to an open command menu inside, and closes on the next one', () => {
    const onClose = vi.fn();
    function Composer() {
      const [value, setValue] = useState('/');
      return (
        <AskAiComposer
          value={value}
          onChange={setValue}
          onSubmit={vi.fn()}
          working={false}
          onStop={vi.fn()}
          placeholder="Ask"
          commands={value === '/' ? [{ name: 'help', description: 'Help' }] : []}
        />
      );
    }
    const { getByRole, queryByRole } = render(
      <TabletPanelOverlay isOpen onClose={onClose} side="right">
        <Composer />
      </TabletPanelOverlay>
    );
    fireEvent.keyDown(getByRole('textbox', { name: 'Your question' }), { key: 'Escape' });
    expect(queryByRole('listbox')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(getByRole('textbox', { name: 'Your question' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('leaves the keys to an open popover, from inside it and from its button', () => {
    const onClose = vi.fn();
    function Effort() {
      const [at, setAt] = useState<AskAiEffortPickerProps['openAt']>(null);
      const [on, setOn] = useState<AskAiEffortPickerProps['on']>('quick');
      return (
        <AskAiEffortPicker
          on={on}
          wanted={on}
          price={0}
          usedUp={{ quick: false, standard: false, deep: true }}
          standardFree
          standardRest={null}
          quickForFree={false}
          standardADay={15}
          quickADay={50}
          left={null}
          credits={null}
          allowance={NO_ALLOWANCE}
          tool="layout"
          openAt={at}
          onOpenAt={setAt}
          onPick={setOn}
        />
      );
    }
    const { getByRole, queryByRole } = render(
      <TabletPanelOverlay isOpen onClose={onClose} side="right">
        <Effort />
      </TabletPanelOverlay>
    );
    const button = getByRole('button', { name: 'Effort: Quick' });
    fireEvent.click(button);
    fireEvent.keyDown(getByRole('radio', { name: 'Quick' }), { key: 'ArrowRight' });
    expect(getByRole('radio', { name: 'Medium' })).toBeChecked();
    fireEvent.keyDown(getByRole('radio', { name: 'Medium' }), { key: 'Escape' });
    expect(queryByRole('dialog', { name: 'Effort' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(queryByRole('dialog', { name: 'Effort' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes on Escape from a button inside, also when a background shortcut takes the key', () => {
    const onClose = vi.fn();
    const shortcut = (event: KeyboardEvent) => event.preventDefault();
    window.addEventListener('keydown', shortcut);
    const { getByRole } = render(
      <TabletPanelOverlay isOpen onClose={onClose} side="left">
        <button type="button">Layers</button>
      </TabletPanelOverlay>
    );
    fireEvent.keyDown(getByRole('button', { name: 'Layers' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    window.removeEventListener('keydown', shortcut);
  });

  it('keeps the Escape that closes the panel from the app shortcuts behind it', () => {
    const shortcut = vi.fn();
    window.addEventListener('keydown', shortcut);
    function Panel() {
      const [isOpen, setIsOpen] = useState(true);
      return (
        <TabletPanelOverlay isOpen={isOpen} onClose={() => setIsOpen(false)} side="right">
          <PrintedMark printed={0} total={2} onToggle={vi.fn()} />
        </TabletPanelOverlay>
      );
    }
    try {
      const { getByRole } = render(<Panel />);
      const mark = getByRole('button', { name: 'Mark these bins printed' });
      fireEvent.keyDown(mark, { key: 'Escape' });
      expect(shortcut).not.toHaveBeenCalled();
      fireEvent.keyDown(mark, { key: 'Escape' });
      expect(shortcut).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener('keydown', shortcut);
    }
  });

  it('still gives the Escape that closes the panel to a field inside it', () => {
    const onKeyDown = vi.fn();
    const { getByRole } = render(
      <TabletPanelOverlay isOpen onClose={vi.fn()} side="left">
        <input aria-label="Layer name" onKeyDown={onKeyDown} />
      </TabletPanelOverlay>
    );
    fireEvent.keyDown(getByRole('textbox', { name: 'Layer name' }), { key: 'Escape' });
    expect(onKeyDown).toHaveBeenCalledOnce();
  });

  it('leaves Escape to a modal dialog outside the panel, and still closes from its own dialog', () => {
    const onClose = vi.fn();
    const { getByRole } = render(
      <>
        <TabletPanelOverlay isOpen onClose={onClose} side="right">
          <div role="dialog" aria-modal="true" aria-label="Ask AI">
            <button type="button">Send</button>
          </div>
        </TabletPanelOverlay>
        <div role="dialog" aria-modal="true" aria-label="Confirm">
          <button type="button">Keep</button>
        </div>
      </>
    );
    fireEvent.keyDown(getByRole('button', { name: 'Keep' }), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(getByRole('button', { name: 'Send' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
