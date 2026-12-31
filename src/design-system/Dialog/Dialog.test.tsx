import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { Dialog, ConfirmDialog } from './Dialog';
import { Popover } from '../Popover';

describe('Dialog', () => {
  beforeEach(() => {
    document.body.style.overflow = '';
  });

  describe('rendering', () => {
    it('returns null when closed', () => {
      const { container } = render(
        <Dialog.Root open={false} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(container.firstChild).toBeNull();
    });

    it('renders dialog when open', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('displays title', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Confirm Delete" />
          <Dialog.Body>Are you sure?</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.getByText('Confirm Delete')).toBeInTheDocument();
    });

    it('displays body content', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Body content here</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.getByText('Body content here')).toBeInTheDocument();
    });

    it('renders footer', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
          <Dialog.Footer>
            <button>Cancel</button>
          </Dialog.Footer>
        </Dialog.Root>
      );
      expect(screen.getByText('Cancel')).toBeInTheDocument();
    });
  });

  describe('sizes', () => {
    const renderWithSize = (size: 'full' | '2xl' | '3xl' | '4xl' | '5xl') => {
      const result = render(
        <Dialog.Root open={true} onClose={vi.fn()} size={size}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const className = screen.getByRole('dialog').className;
      result.unmount();
      return className;
    };

    it('applies 2xl size classes', () => {
      expect(renderWithSize('2xl')).toContain('max-w-2xl');
    });

    it('applies 3xl size classes', () => {
      expect(renderWithSize('3xl')).toContain('max-w-3xl');
    });

    it('applies 4xl size classes', () => {
      const className = renderWithSize('4xl');
      expect(className).toContain('w-[95vw]');
      expect(className).toContain('max-w-4xl');
    });

    it('applies 5xl size classes', () => {
      const className = renderWithSize('5xl');
      expect(className).toContain('w-[95vw]');
      expect(className).toContain('max-w-5xl');
    });

    it('renders deprecated full size identically to 4xl', () => {
      expect(renderWithSize('full')).toBe(renderWithSize('4xl'));
    });
  });

  describe('height', () => {
    it('defaults to auto height with max-h cap', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const className = screen.getByRole('dialog').className;
      expect(className).toContain('max-h-[90vh]');
      expect(className).not.toContain('h-[85vh]');
    });

    it('applies fixed height classes', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()} height="fixed">
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.getByRole('dialog').className).toContain('h-[85vh]');
    });
  });

  describe('mobile presentation', () => {
    it('applies sheet classes and renders the drag handle', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()} mobilePresentation="sheet">
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const className = screen.getByRole('dialog').className;
      expect(className).toContain('max-md:rounded-t-2xl');
      expect(className).toContain('max-md:animate-slide-up');
      expect(screen.getByTestId('dialog-drag-handle')).toBeInTheDocument();
    });

    it('does not render the drag handle for dialog presentation', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.queryByTestId('dialog-drag-handle')).not.toBeInTheDocument();
    });

    it('applies mobile full-screen classes', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()} fullScreen="mobile">
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const className = screen.getByRole('dialog').className;
      expect(className).toContain('max-md:h-dvh');
      expect(className).toContain('max-md:rounded-none');
    });

    // A full-viewport view: the centring and size classes give way to the edges.
    it('fills the viewport at every width', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()} size="5xl" fullScreen="always">
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const classes = screen.getByRole('dialog').className.split(/\s+/);
      expect(classes).toEqual(expect.arrayContaining(['left-0', 'top-0', 'w-full', 'h-dvh']));
      expect(classes).not.toContain('left-1/2');
      expect(classes).not.toContain('max-w-5xl');
      expect(classes).not.toContain('max-h-[90vh]');
    });
  });

  describe('overlay', () => {
    it('applies overlayClassName to the overlay', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()} overlayClassName="backdrop-blur-sm">
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.getByTestId('dialog-overlay').className).toContain('backdrop-blur-sm');
    });

    it('closes on overlay click by default', () => {
      const onClose = vi.fn();
      render(
        <Dialog.Root open={true} onClose={onClose}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      fireEvent.click(screen.getByTestId('dialog-overlay'));
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('close interactions', () => {
    it('calls onClose when close button clicked', () => {
      const onClose = vi.fn();
      render(
        <Dialog.Root open={true} onClose={onClose}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      fireEvent.click(screen.getByLabelText('Close dialog'));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose on Escape key', () => {
      const onClose = vi.fn();
      render(
        <Dialog.Root open={true} onClose={onClose}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose once when Escape is pressed inside the content', () => {
      const onClose = vi.fn();
      render(
        <Dialog.Root open={true} onClose={onClose}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>
            <input aria-label="Field" />
          </Dialog.Body>
        </Dialog.Root>
      );
      fireEvent.keyDown(screen.getByLabelText('Field'), { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('leaves an Escape that closes a popover inside it to the popover', () => {
      const onClose = vi.fn();
      const onPopoverClose = vi.fn();
      function WithMenu() {
        const anchor = useRef<HTMLButtonElement>(null);
        return (
          <Dialog.Root open={true} onClose={onClose}>
            <button ref={anchor} type="button">
              Menu
            </button>
            <Popover anchorRef={anchor} isOpen onClose={onPopoverClose}>
              <p>Options</p>
            </Popover>
          </Dialog.Root>
        );
      }
      render(<WithMenu />);
      fireEvent.keyDown(screen.getByRole('button', { name: 'Menu' }), { key: 'Escape' });
      expect(onPopoverClose).toHaveBeenCalledOnce();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('does not close on Escape when closeOnEscape is false', () => {
      const onClose = vi.fn();
      render(
        <Dialog.Root open={true} onClose={onClose} closeOnEscape={false}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).not.toHaveBeenCalled();
    });

    it('hides close button when showCloseButton is false', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header title="Test" showCloseButton={false} />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.queryByLabelText('Close dialog')).not.toBeInTheDocument();
    });
  });

  describe('dismissable', () => {
    it('blocks Escape when dismissable is false', () => {
      const onClose = vi.fn();
      render(
        <Dialog.Root open={true} onClose={onClose} dismissable={false}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>
            <input aria-label="Field" />
          </Dialog.Body>
        </Dialog.Root>
      );
      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.keyDown(screen.getByLabelText('Field'), { key: 'Escape' });
      expect(onClose).not.toHaveBeenCalled();
    });

    it('blocks overlay click when dismissable is false', () => {
      const onClose = vi.fn();
      render(
        <Dialog.Root open={true} onClose={onClose} dismissable={false}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      fireEvent.click(screen.getByTestId('dialog-overlay'));
      expect(onClose).not.toHaveBeenCalled();
    });

    it('makes the header close button inert when dismissable is false', () => {
      const onClose = vi.fn();
      render(
        <Dialog.Root open={true} onClose={onClose} dismissable={false}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const closeButton = screen.getByLabelText('Close dialog');
      expect(closeButton).toBeDisabled();
      fireEvent.click(closeButton);
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe('focus restore', () => {
    it('restores focus to the opener when the dialog unmounts while still open', () => {
      const opener = document.createElement('button');
      document.body.appendChild(opener);
      opener.focus();
      const { unmount } = render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(opener).not.toHaveFocus();
      unmount();
      expect(opener).toHaveFocus();
      opener.remove();
    });
  });

  describe('initial focus', () => {
    it('focuses the first focusable element by default', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.getByLabelText('Close dialog')).toHaveFocus();
    });

    it('focuses the container when initialFocus is container', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()} initialFocus="container">
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.getByRole('dialog')).toHaveFocus();
    });

    it('focuses the referenced element when initialFocus is a ref', () => {
      function Harness() {
        const targetRef = useRef<HTMLElement | null>(null);
        return (
          <Dialog.Root open={true} onClose={vi.fn()} initialFocus={targetRef}>
            <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
            <Dialog.Body>
              <button>First</button>
              <button
                ref={(node) => {
                  targetRef.current = node;
                }}
              >
                Target
              </button>
            </Dialog.Body>
          </Dialog.Root>
        );
      }
      render(<Harness />);
      expect(screen.getByText('Target')).toHaveFocus();
    });
  });

  describe('focus trap', () => {
    const tab = (shiftKey: boolean): boolean =>
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey });

    it('wraps backward from the container', () => {
      render(
        <Dialog.Root open onClose={vi.fn()} initialFocus="container" aria-label="Test">
          <button>First</button>
          <button>Last</button>
        </Dialog.Root>
      );
      expect(screen.getByRole('dialog')).toHaveFocus();
      tab(true);
      expect(screen.getByText('Last')).toHaveFocus();
    });

    it('holds Tab when the dialog has no control', () => {
      render(
        <Dialog.Root open onClose={vi.fn()} aria-label="Test">
          <button disabled>Busy</button>
        </Dialog.Root>
      );
      expect(tab(false)).toBe(false);
      expect(tab(true)).toBe(false);
    });

    it('wraps at the last control that Tab can reach', () => {
      render(
        <Dialog.Root open onClose={vi.fn()} aria-label="Test">
          <button>First</button>
          <button>Last</button>
          <button tabIndex={-1}>Skipped</button>
          <input type="file" hidden data-testid="file" />
        </Dialog.Root>
      );
      Object.assign(screen.getByTestId('file'), { checkVisibility: () => false });
      screen.getByText('Last').focus();
      tab(false);
      expect(screen.getByText('First')).toHaveFocus();
    });

    it('wraps before controls that are there but cannot take the focus', () => {
      render(
        <Dialog.Root open onClose={vi.fn()} aria-label="Test">
          <button>First</button>
          <button>Last</button>
          <div inert>
            <button>Hidden</button>
          </div>
        </Dialog.Root>
      );
      screen.getByText('Last').focus();
      tab(false);
      expect(screen.getByText('First')).toHaveFocus();
    });

    it('holds Tab at a text with the focus that has no control on that side', () => {
      render(
        <Dialog.Root open onClose={vi.fn()} aria-label="Test">
          <p tabIndex={-1}>Before</p>
          <button>First</button>
          <button>Last</button>
          <p tabIndex={-1}>After</p>
        </Dialog.Root>
      );
      screen.getByText('After').focus();
      tab(false);
      expect(screen.getByText('First')).toHaveFocus();
      screen.getByText('Before').focus();
      tab(true);
      expect(screen.getByText('Last')).toHaveFocus();
      // True: the browser moves the focus by itself.
      screen.getByText('Before').focus();
      expect(tab(false)).toBe(true);
    });

    describe('with messages outside the dialog', () => {
      interface PageProps {
        hasMessage?: boolean;
        hasLast?: boolean;
        onUndo?: () => void;
        onClose?: () => void;
        children?: ReactNode;
      }

      function Page({
        hasMessage = true,
        hasLast = true,
        onUndo,
        onClose = vi.fn(),
        children,
      }: PageProps): ReactNode {
        return (
          <>
            {hasMessage && (
              <div data-dialog-messages="">
                <button onClick={onUndo}>Undo</button>
                <button>Dismiss</button>
              </div>
            )}
            <Dialog.Root open onClose={onClose} aria-label="List">
              <button disabled={!hasLast}>First</button>
              {hasLast && <button>Last</button>}
            </Dialog.Root>
            {children}
          </>
        );
      }

      const button = (name: string): HTMLElement => screen.getByRole('button', { name });

      async function expectTabStops(names: string[], shift = false): Promise<void> {
        for (const name of names) {
          await userEvent.tab({ shift });
          expect(button(name)).toHaveFocus();
        }
      }

      it('goes through the messages forward and backward', async () => {
        render(<Page />);
        await expectTabStops(['Last', 'Undo', 'Dismiss', 'First']);
        await expectTabStops(['Dismiss', 'Undo', 'Last'], true);
      });

      it('stays in the dialog with no message', async () => {
        render(<Page hasMessage={false} />);
        await expectTabStops(['Last', 'First']);
        await expectTabStops(['Last'], true);
      });

      it('reaches the messages from a dialog that has no control', async () => {
        render(<Page hasLast={false} />);
        await expectTabStops(['Undo', 'Dismiss', 'Undo']);
      });

      it('joins them to the top dialog only', async () => {
        render(
          <Page>
            <Dialog.Root open onClose={vi.fn()} aria-label="Top">
              <button>Top</button>
            </Dialog.Root>
          </Page>
        );
        await expectTabStops(['Undo']);
        await expectTabStops(['Top'], true);
        button('Last').focus();
        await expectTabStops(['First']);
      });

      it.each([
        ['the control that had it before', true],
        ['the dialog when that control is gone', false],
      ])('gives the focus of a message that goes away to %s', async (_, hasLast) => {
        const { rerender } = render(<Page />);
        await expectTabStops(['Dismiss'], true);
        rerender(<Page hasLast={hasLast} />);
        expect(button('Dismiss')).toHaveFocus();
        rerender(<Page hasLast={hasLast} hasMessage={false} />);
        await waitFor(() =>
          expect(hasLast ? button('First') : screen.getByRole('dialog')).toHaveFocus()
        );
      });

      it('leaves the focus alone when a message without it goes away', async () => {
        const { rerender } = render(<Page />);
        button('Undo').focus();
        button('First').focus();
        rerender(<Page hasMessage={false} />);
        await Promise.resolve();
        expect(button('First')).toHaveFocus();
      });

      it('closes the dialog on Escape and keeps the keys of a message from the page', async () => {
        const onUndo = vi.fn();
        const onClose = vi.fn();
        const onPageKey = vi.fn();
        window.addEventListener('keydown', onPageKey);
        onTestFinished(() => window.removeEventListener('keydown', onPageKey));
        render(<Page onUndo={onUndo} onClose={onClose} />);
        button('Undo').focus();
        await userEvent.keyboard('d{Enter}');
        expect(onUndo).toHaveBeenCalledTimes(1);
        expect(button('Undo')).toHaveFocus();
        await userEvent.keyboard('{Escape}');
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(onPageKey).not.toHaveBeenCalled();
      });
    });
  });

  describe('keyboard containment', () => {
    it('stops keydown propagation past the dialog by default', () => {
      const documentSpy = vi.fn();
      document.addEventListener('keydown', documentSpy);
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>
            <input aria-label="Field" />
          </Dialog.Body>
        </Dialog.Root>
      );
      fireEvent.keyDown(screen.getByLabelText('Field'), { key: 'a' });
      expect(documentSpy).not.toHaveBeenCalled();
      document.removeEventListener('keydown', documentSpy);
    });

    describe('when the focused element goes away', () => {
      // The targets that each phase on the window sees, as the shortcuts of the page would.
      const captured: EventTarget[] = [];
      const bubbled = vi.fn();
      const onCapture = (e: KeyboardEvent): void => {
        if (e.target) captured.push(e.target);
      };

      beforeEach(() => {
        captured.length = 0;
        bubbled.mockClear();
        window.addEventListener('keydown', onCapture, true);
        window.addEventListener('keydown', bubbled);
      });

      afterEach(() => {
        window.removeEventListener('keydown', onCapture, true);
        window.removeEventListener('keydown', bubbled);
      });

      function loseFocus(props: { onClose?: () => void; dismissable?: boolean } = {}): void {
        const root = (row: ReactNode): ReactNode => (
          <Dialog.Root open onClose={vi.fn()} aria-label="List" {...props}>
            {row}
            <button>Done</button>
          </Dialog.Root>
        );
        const { rerender } = render(root(<button key="row">Row</button>));
        expect(screen.getByRole('button', { name: 'Row' })).toHaveFocus();
        rerender(root(null));
        expect(document.body).toHaveFocus();
      }

      it('gives the next key to the dialog, also before a capture listener on the window', async () => {
        loseFocus();
        await userEvent.keyboard('d');
        expect(captured).toEqual([screen.getByRole('dialog')]);
        expect(bubbled).not.toHaveBeenCalled();
        expect(screen.getByRole('dialog')).toHaveFocus();
      });

      it('closes once on Escape, and keeps the key from the page', async () => {
        const onClose = vi.fn();
        loseFocus({ onClose });
        await userEvent.keyboard('{Escape}');
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(captured).toEqual([screen.getByRole('dialog')]);
        expect(bubbled).not.toHaveBeenCalled();
      });

      it('keeps an Escape from the page also when it cannot close', async () => {
        const onClose = vi.fn();
        loseFocus({ onClose, dismissable: false });
        await userEvent.keyboard('{Escape}');
        expect(onClose).not.toHaveBeenCalled();
        expect(bubbled).not.toHaveBeenCalled();
      });

      it('moves Shift+Tab to the last control', async () => {
        loseFocus();
        await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
        expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus();
      });
    });
  });

  describe('stacking', () => {
    it('closes only the topmost dialog on Escape', () => {
      const onCloseOuter = vi.fn();
      const onCloseInner = vi.fn();
      render(
        <>
          <Dialog.Root open={true} onClose={onCloseOuter}>
            <Dialog.Header closeAriaLabel="Close dialog" title="Outer" />
            <Dialog.Body>Outer content</Dialog.Body>
          </Dialog.Root>
          <Dialog.Root open={true} onClose={onCloseInner}>
            <Dialog.Header closeAriaLabel="Close dialog" title="Inner" />
            <Dialog.Body>Inner content</Dialog.Body>
          </Dialog.Root>
        </>
      );
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onCloseInner).toHaveBeenCalledTimes(1);
      expect(onCloseOuter).not.toHaveBeenCalled();
    });

    it('layers stacked dialogs by depth', () => {
      render(
        <>
          <Dialog.Root open={true} onClose={vi.fn()}>
            <Dialog.Header closeAriaLabel="Close dialog" title="Outer" />
            <Dialog.Body>Outer content</Dialog.Body>
          </Dialog.Root>
          <Dialog.Root open={true} onClose={vi.fn()}>
            <Dialog.Header closeAriaLabel="Close dialog" title="Inner" />
            <Dialog.Body>Inner content</Dialog.Body>
          </Dialog.Root>
        </>
      );
      const overlays = screen.getAllByTestId('dialog-overlay');
      const dialogs = screen.getAllByRole('dialog');
      expect(overlays[0].style.zIndex).toBe('50');
      expect(dialogs[0].style.zIndex).toBe('51');
      expect(overlays[1].style.zIndex).toBe('52');
      expect(dialogs[1].style.zIndex).toBe('53');
    });
  });

  describe('header parts', () => {
    it('renders the leading slot', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" leading={<span>Back</span>} />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.getByText('Back')).toBeInTheDocument();
    });

    it('applies bordered header classes', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" bordered />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const header = screen.getByText('Test').parentElement?.parentElement;
      expect(header?.className).toContain('border-b');
    });

    it('accepts a ReactNode title', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title={<em>Fancy</em>} />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.getByText('Fancy')).toBeInTheDocument();
    });

    it('keeps the default density roomy', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" bordered />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const header = screen.getByText('Test').parentElement?.parentElement;
      expect(header?.className).toContain('pb-4');
      expect(screen.getByText('Test').className).toContain('text-page');
    });

    it('drops the bottom inset at compact density so a tab row sits on the border', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" bordered density="compact">
            <span>Tabs</span>
          </Dialog.Header>
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const header = screen.getByText('Test').parentElement?.parentElement;
      // A tab underline only reads as one when it meets the header's border.
      expect(header?.className).not.toContain('pb-4');
      expect(header?.className).not.toContain('pb-2');
      expect(header?.className).toContain('border-b');
      expect(screen.getByText('Test').className).toContain('text-title');
    });
  });

  describe('sub header', () => {
    it('renders children with the separator row classes', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.SubHeader>
            <span>Tabs go here</span>
          </Dialog.SubHeader>
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const subHeader = screen.getByText('Tabs go here').parentElement;
      expect(subHeader?.className).toContain('border-b');
      expect(subHeader?.className).toContain('flex-shrink-0');
    });
  });

  describe('body parts', () => {
    it('removes padding with padding none', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body padding="none">Content</Dialog.Body>
        </Dialog.Root>
      );
      const body = screen.getByText('Content');
      expect(body.className).toContain('p-0');
      expect(body.className).not.toContain('px-[var(--space-2xl)]');
    });

    it('becomes an overflow-hidden flex container when scroll is false', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body scroll={false}>Content</Dialog.Body>
        </Dialog.Root>
      );
      const body = screen.getByText('Content');
      expect(body.className).toContain('overflow-hidden');
      expect(body.className).not.toContain('overflow-y-auto');
    });

    it('supplies the bottom inset itself when the dialog has no footer', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.getByText('Content').className).toContain('pb-[var(--space-2xl)]');
    });

    it('leaves the bottom inset to the footer when one is mounted', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
          <Dialog.Footer>
            <button type="button">OK</button>
          </Dialog.Footer>
        </Dialog.Root>
      );
      expect(screen.getByText('Content').className).not.toContain('pb-[var(--space-2xl)]');
    });

    it('does not add a bottom inset to a padding-none body, which owns its own', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body padding="none">Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.getByText('Content').className).not.toContain('pb-[var(--space-2xl)]');
    });
  });

  describe('split layout', () => {
    it('renders Split, Sidebar, and Pane structure', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Split>
            <Dialog.Sidebar>Nav rail</Dialog.Sidebar>
            <Dialog.Pane>Main pane</Dialog.Pane>
          </Dialog.Split>
        </Dialog.Root>
      );
      const sidebar = screen.getByText('Nav rail');
      const pane = screen.getByText('Main pane');
      const split = sidebar.parentElement;
      expect(split?.className).toContain('flex');
      expect(split?.className).toContain('max-md:flex-col');
      expect(sidebar.className).toContain('w-64');
      expect(sidebar.className).toContain('border-r');
      expect(pane.className).toContain('flex-1');
      expect(pane.className).toContain('overflow-y-auto');
    });

    it('supports the small sidebar width', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Split>
            <Dialog.Sidebar width="sm">Nav rail</Dialog.Sidebar>
            <Dialog.Pane>Main pane</Dialog.Pane>
          </Dialog.Split>
        </Dialog.Root>
      );
      expect(screen.getByText('Nav rail').className).toContain('w-40');
    });
  });

  describe('footer parts', () => {
    it('defaults to end justification', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
          <Dialog.Footer>
            <button>Go</button>
          </Dialog.Footer>
        </Dialog.Root>
      );
      expect(screen.getByText('Go').parentElement?.className).toContain('justify-end');
    });

    it('supports between justification', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
          <Dialog.Footer justify="between">
            <button>Go</button>
          </Dialog.Footer>
        </Dialog.Root>
      );
      expect(screen.getByText('Go').parentElement?.className).toContain('justify-between');
    });

    it('applies bordered footer classes', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
          <Dialog.Footer bordered>
            <button>Go</button>
          </Dialog.Footer>
        </Dialog.Root>
      );
      expect(screen.getByText('Go').parentElement?.className).toContain('border-t');
    });

    it('renders the leading slot at the start', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
          <Dialog.Footer leading={<span>No layers selected</span>}>
            <button>Go</button>
          </Dialog.Footer>
        </Dialog.Root>
      );
      const leading = screen.getByText('No layers selected');
      expect(leading).toBeInTheDocument();
      expect(leading.parentElement?.className).toContain('mr-auto');
    });
  });

  describe('accessibility', () => {
    it('has aria-modal', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
    });

    it('has aria-labelledby pointing to title', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="My Title" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const dialog = screen.getByRole('dialog');
      const labelledBy = dialog.getAttribute('aria-labelledby');
      expect(labelledBy).toBeTruthy();
      const titleElement = document.getElementById(labelledBy!);
      expect(titleElement?.textContent).toBe('My Title');
    });

    it('omits aria-labelledby and uses aria-label when no Header title mounts', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()} aria-label="Welcome hero">
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const dialog = screen.getByRole('dialog', { name: 'Welcome hero' });
      expect(dialog).not.toHaveAttribute('aria-labelledby');
      expect(dialog).toHaveAttribute('aria-label', 'Welcome hero');
    });

    it('prefers the Header title over aria-label', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()} aria-label="Fallback">
          <Dialog.Header closeAriaLabel="Close dialog" title="Real Title" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveAttribute('aria-labelledby');
      expect(dialog).not.toHaveAttribute('aria-label');
    });

    it('omits aria-describedby when no Body mounts', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <div>Raw content</div>
        </Dialog.Root>
      );
      expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-describedby');
    });

    it('sets aria-describedby when a Body mounts', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      const dialog = screen.getByRole('dialog');
      const describedBy = dialog.getAttribute('aria-describedby');
      expect(describedBy).toBeTruthy();
      expect(document.getElementById(describedBy!)?.textContent).toBe('Content');
    });

    it('locks body scroll when open', () => {
      render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      expect(document.body.style.overflow).toBe('hidden');
    });

    it('restores body scroll on unmount', () => {
      const { unmount } = render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Test" />
          <Dialog.Body>Content</Dialog.Body>
        </Dialog.Root>
      );
      unmount();
      expect(document.body.style.overflow).toBe('');
    });

    it('keeps body locked when concurrent dialogs close in non-LIFO order', () => {
      const first = render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="First" />
          <Dialog.Body>First</Dialog.Body>
        </Dialog.Root>
      );
      const second = render(
        <Dialog.Root open={true} onClose={vi.fn()}>
          <Dialog.Header closeAriaLabel="Close dialog" title="Second" />
          <Dialog.Body>Second</Dialog.Body>
        </Dialog.Root>
      );

      first.unmount();
      expect(document.body.style.overflow).toBe('hidden');

      second.unmount();
      expect(document.body.style.overflow).toBe('');
    });
  });
});

describe('ConfirmDialog', () => {
  const labels = { confirmText: 'Confirm', cancelText: 'Cancel' };

  it('renders title and message', () => {
    render(
      <ConfirmDialog
        {...labels}
        isOpen={true}
        title="Delete Item"
        message="This cannot be undone."
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(screen.getByText('Delete Item')).toBeInTheDocument();
    expect(screen.getByText('This cannot be undone.')).toBeInTheDocument();
  });

  it('renders custom button labels', () => {
    render(
      <ConfirmDialog
        {...labels}
        isOpen={true}
        title="Test"
        message="Test message"
        confirmText="Delete"
        cancelText="Keep"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(screen.getByText('Delete')).toBeInTheDocument();
    expect(screen.getByText('Keep')).toBeInTheDocument();
  });

  it('calls onConfirm when confirm clicked', () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        {...labels}
        isOpen={true}
        title="Test"
        message="Test"
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />
    );
    fireEvent.click(screen.getByText('Confirm'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('calls onCancel when cancel clicked', () => {
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        {...labels}
        isOpen={true}
        title="Test"
        message="Test"
        onConfirm={vi.fn()}
        onCancel={onCancel}
      />
    );
    fireEvent.click(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('returns null when closed', () => {
    const { container } = render(
      <ConfirmDialog
        {...labels}
        isOpen={false}
        title="Test"
        message="Test"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it('opens with the focus on Cancel', () => {
    render(
      <ConfirmDialog
        {...labels}
        isOpen={true}
        title="Test"
        message="Test"
        destructive
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('renders children between the message and the error', () => {
    render(
      <ConfirmDialog
        {...labels}
        isOpen={true}
        title="Test"
        message="The message"
        error="The error"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      >
        <p>The item</p>
      </ConfirmDialog>
    );
    expect(screen.getByRole('dialog').textContent).toMatch(/The message.*The item.*The error/);
  });

  it('disables both buttons and shows busy state when busy', () => {
    render(
      <ConfirmDialog
        {...labels}
        isOpen={true}
        title="Test"
        message="Test"
        busy
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    const confirmButton = screen.getByText('Confirm').closest('button');
    const cancelButton = screen.getByText('Cancel').closest('button');
    expect(confirmButton).toBeDisabled();
    expect(confirmButton).toHaveAttribute('aria-busy', 'true');
    expect(cancelButton).toBeDisabled();
  });

  it('is not dismissable while busy', () => {
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        {...labels}
        isOpen={true}
        title="Test"
        message="Test"
        busy
        onConfirm={vi.fn()}
        onCancel={onCancel}
      />
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('dialog-overlay'));
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('renders the error line as an alert', () => {
    render(
      <ConfirmDialog
        {...labels}
        isOpen={true}
        title="Test"
        message="Test"
        error="Something went wrong"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('renders the icon in a tinted circle', () => {
    render(
      <ConfirmDialog
        {...labels}
        isOpen={true}
        title="Test"
        message="Test"
        icon={<span data-testid="confirm-icon" />}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    const circle = screen.getByTestId('confirm-icon').parentElement;
    expect(circle?.className).toContain('rounded-full');
    expect(circle?.className).toContain('bg-warning-muted');
  });

  it('tints the icon circle with the error intent when destructive', () => {
    render(
      <ConfirmDialog
        {...labels}
        isOpen={true}
        title="Test"
        message="Test"
        destructive
        icon={<span data-testid="confirm-icon" />}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(screen.getByTestId('confirm-icon').parentElement?.className).toContain('bg-error-muted');
  });
});
