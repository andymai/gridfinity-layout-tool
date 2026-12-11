import { describe, it, expect } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { Tooltip } from './Tooltip';
import { formatShortcut } from '../Kbd';

// jsdom marks only real focus as `:focus-visible`, so `fireEvent.focus` alone
// stands for the focus that a click gives.
const tabTo = (element: HTMLElement): void => act(() => element.focus());
const tabAway = (element: HTMLElement): void => act(() => element.blur());

describe('Tooltip', () => {
  describe('rendering', () => {
    it('renders children and tooltip content', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      expect(screen.getByRole('button', { name: 'Trigger' })).toBeInTheDocument();
      expect(screen.getByRole('tooltip')).toHaveTextContent('Undo');
    });

    it('is hidden by default', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      expect(screen.getByRole('tooltip')).toHaveClass('opacity-0');
    });

    it('renders the shortcut as a Kbd chip', () => {
      render(
        <Tooltip content="Undo" shortcut="⌘Z">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      const kbd = screen.getByText('⌘Z');
      expect(kbd.tagName).toBe('KBD');
      expect(kbd).toHaveClass('text-micro');
    });

    it('formats an array shortcut per platform', () => {
      render(
        <Tooltip content="Undo" shortcut={['Mod', 'Z']}>
          <button type="button">Trigger</button>
        </Tooltip>
      );
      // Assert against the formatter itself so the test holds on any platform.
      expect(screen.getByText(formatShortcut(['Mod', 'Z']))).toBeInTheDocument();
    });

    it('omits the kbd element when no shortcut is given', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      expect(screen.getByRole('tooltip').querySelector('kbd')).toBeNull();
    });
  });

  describe('placement', () => {
    it('defaults to top placement', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      expect(screen.getByRole('tooltip')).toHaveClass('bottom-full');
    });

    it.each([
      ['top', 'bottom-full'],
      ['bottom', 'top-full'],
      ['left', 'right-full'],
      ['right', 'left-full'],
    ] as const)('applies %s placement classes', (placement, expectedClass) => {
      render(
        <Tooltip content="Undo" placement={placement}>
          <button type="button">Trigger</button>
        </Tooltip>
      );
      expect(screen.getByRole('tooltip')).toHaveClass(expectedClass);
    });

    it('centers a top bubble on its trigger by default', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      expect(screen.getByRole('tooltip')).toHaveClass('left-1/2', '-translate-x-1/2');
    });

    it.each(['top', 'bottom'] as const)(
      'lines a %s bubble up with the right edge of its trigger when end-aligned',
      (placement) => {
        render(
          <Tooltip content="Undo" placement={placement} align="end">
            <button type="button">Trigger</button>
          </Tooltip>
        );
        const tooltip = screen.getByRole('tooltip');
        expect(tooltip).toHaveClass('right-0');
        expect(tooltip).not.toHaveClass('left-1/2');
        expect(tooltip).not.toHaveClass('-translate-x-1/2');
      }
    );

    it('ignores the alignment for a side placement', () => {
      render(
        <Tooltip content="Undo" placement="right" align="end">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      const tooltip = screen.getByRole('tooltip');
      expect(tooltip).toHaveClass('left-full', 'top-1/2');
      expect(tooltip).not.toHaveClass('right-0');
    });
  });

  describe('interactions', () => {
    it('becomes visible when the trigger receives focus', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      tabTo(screen.getByRole('button'));
      expect(screen.getByRole('tooltip')).toHaveClass('opacity-100');
    });

    it('hides again when the trigger loses focus', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      const button = screen.getByRole('button');
      tabTo(button);
      tabAway(button);
      expect(screen.getByRole('tooltip')).toHaveClass('opacity-0');
    });

    it('stays hidden when a click gives the trigger focus', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      fireEvent.focus(screen.getByRole('button'));
      expect(screen.getByRole('tooltip')).toHaveClass('opacity-0');
    });

    it('hides at a click, and shows again when the pointer comes back', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      const tooltip = screen.getByRole('tooltip');
      const wrapper = tooltip.parentElement as HTMLElement;
      fireEvent.mouseEnter(wrapper);
      fireEvent.click(screen.getByRole('button'));
      expect(tooltip).toHaveClass('opacity-0');
      fireEvent.mouseLeave(wrapper);
      expect(tooltip).toHaveClass('opacity-0');
      fireEvent.mouseEnter(wrapper);
      expect(tooltip).toHaveClass('opacity-100');
    });

    it('stays hidden after a click on a trigger that has keyboard focus, when the pointer leaves', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      const button = screen.getByRole('button');
      const tooltip = screen.getByRole('tooltip');
      const wrapper = tooltip.parentElement as HTMLElement;
      tabTo(button);
      fireEvent.mouseEnter(wrapper);
      fireEvent.click(button);
      fireEvent.mouseLeave(wrapper);
      expect(tooltip).toHaveClass('opacity-0');
      fireEvent.mouseEnter(wrapper);
      expect(tooltip).toHaveClass('opacity-100');
    });

    it('hides when a key presses the trigger, until focus comes back', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      const button = screen.getByRole('button');
      const tooltip = screen.getByRole('tooltip');
      tabTo(button);
      fireEvent.click(button);
      expect(tooltip).toHaveClass('opacity-0');
      tabAway(button);
      tabTo(button);
      expect(tooltip).toHaveClass('opacity-100');
    });

    it('becomes visible on hover and hides on leave', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      const wrapper = screen.getByRole('tooltip').parentElement as HTMLElement;
      fireEvent.mouseEnter(wrapper);
      expect(screen.getByRole('tooltip')).toHaveClass('opacity-100');
      fireEvent.mouseLeave(wrapper);
      expect(screen.getByRole('tooltip')).toHaveClass('opacity-0');
    });

    it('hides on Escape while focused', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      const button = screen.getByRole('button');
      tabTo(button);
      fireEvent.keyDown(button, { key: 'Escape' });
      expect(screen.getByRole('tooltip')).toHaveClass('opacity-0');
    });

    it('can show again after Escape dismissal once focus is lost and regained', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      const button = screen.getByRole('button');
      tabTo(button);
      fireEvent.keyDown(button, { key: 'Escape' });
      tabAway(button);
      tabTo(button);
      expect(screen.getByRole('tooltip')).toHaveClass('opacity-100');
    });

    it('applies the show delay only while visible', () => {
      render(
        <Tooltip content="Undo" delayMs={500}>
          <button type="button">Trigger</button>
        </Tooltip>
      );
      const tooltip = screen.getByRole('tooltip');
      expect(tooltip.getAttribute('style')).toContain('transition-delay: 0ms');
      tabTo(screen.getByRole('button'));
      expect(tooltip.getAttribute('style')).toContain('transition-delay: 500ms');
    });
  });

  describe('accessibility', () => {
    it('wires aria-describedby on the trigger element to the tooltip id', () => {
      render(
        <Tooltip content="Undo">
          <button type="button">Trigger</button>
        </Tooltip>
      );
      const tooltip = screen.getByRole('tooltip');
      const trigger = screen.getByRole('button', { name: 'Trigger' });
      expect(tooltip.id).not.toBe('');
      expect(trigger).toHaveAttribute('aria-describedby', tooltip.id);
      expect(tooltip.parentElement).not.toHaveAttribute('aria-describedby');
    });

    it('merges the tooltip id into an existing aria-describedby on the trigger', () => {
      render(
        <Tooltip content="Undo">
          <button type="button" aria-describedby="existing-id">
            Trigger
          </button>
        </Tooltip>
      );
      const tooltip = screen.getByRole('tooltip');
      const trigger = screen.getByRole('button', { name: 'Trigger' });
      expect(trigger).toHaveAttribute('aria-describedby', `existing-id ${tooltip.id}`);
    });

    it('works around disabled triggers without blocking them', () => {
      render(
        <Tooltip content="Undo">
          <button type="button" disabled>
            Trigger
          </button>
        </Tooltip>
      );
      expect(screen.getByRole('button')).toBeDisabled();
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
    });
  });

  describe('disabled', () => {
    it('renders children only when disabled', () => {
      render(
        <Tooltip content="Undo" disabled>
          <button type="button">Trigger</button>
        </Tooltip>
      );
      expect(screen.getByRole('button', { name: 'Trigger' })).toBeInTheDocument();
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
  });
});
