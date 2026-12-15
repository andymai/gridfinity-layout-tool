import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSettingsStore } from '@/core/store/settings';
import { resetAllStores } from '@/test/testUtils';
import { takeTraySearchFocus } from '@/features/design-linking/hooks/traySearchFocus';
import { DesignsTrayButton } from '@/features/design-linking/components/DesignsTrayButton';

const savedTab = () => useSettingsStore.getState().settings.lastLayoutStripTab;
const button = () => screen.getByRole('button', { name: 'Designs' });

describe('DesignsTrayButton', () => {
  beforeEach(() => {
    resetAllStores();
    takeTraySearchFocus();
  });

  it('is not pressed while the strip shows the stash', () => {
    render(<DesignsTrayButton narrow={false} />);
    expect(button()).toHaveAttribute('aria-pressed', 'false');
    expect(button()).toHaveAttribute('title', 'Show your saved designs below the grid');
  });

  it('is pressed while the strip shows the Designs tab', () => {
    useSettingsStore.getState().updateSetting('lastLayoutStripTab', 'designs');
    render(<DesignsTrayButton narrow={false} />);
    expect(button()).toHaveAttribute('aria-pressed', 'true');
  });

  it('follows a tab change made in the strip', () => {
    render(<DesignsTrayButton narrow={false} />);
    act(() => useSettingsStore.getState().updateSetting('lastLayoutStripTab', 'designs'));
    expect(button()).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows its label in a wide toolbar', () => {
    render(<DesignsTrayButton narrow={false} />);
    expect(button()).toHaveTextContent('Designs');
    expect(button()).not.toHaveAttribute('aria-label');
  });

  it('shows only its icon in a narrow toolbar, named by its aria-label', () => {
    render(<DesignsTrayButton narrow />);
    expect(button()).toHaveAttribute('aria-label', 'Designs');
    expect(button()).toHaveTextContent('');
    expect(button().querySelector('svg')).not.toBeNull();
  });

  it('opens the Designs tab from the stash, and asks the tray for the focus', () => {
    render(<DesignsTrayButton narrow={false} />);
    fireEvent.click(button());
    expect(savedTab()).toBe('designs');
    expect(button()).toHaveAttribute('aria-pressed', 'true');
    expect(takeTraySearchFocus()).toBe(true);
  });

  it('opens the stash from the Designs tab', () => {
    useSettingsStore.getState().updateSetting('lastLayoutStripTab', 'designs');
    render(<DesignsTrayButton narrow />);
    fireEvent.click(button());
    expect(savedTab()).toBe('stash');
    expect(button()).toHaveAttribute('aria-pressed', 'false');
    expect(takeTraySearchFocus()).toBe(false);
  });
});
