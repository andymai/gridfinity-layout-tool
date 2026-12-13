import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, render } from '@testing-library/react';
import { AskAiComposer } from '@/features/ask-ai/components/AskAiComposer';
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
