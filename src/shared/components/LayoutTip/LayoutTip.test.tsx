import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSettingsStore } from '@/core/store';
import { LayoutTip } from './LayoutTip';

describe('LayoutTip', () => {
  it('plays the clip and caption that the layout editor lists for the tip', async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, theme: 'dark' } }));
    render(<LayoutTip tip="categories" feature="Categories" />);
    await userEvent.click(screen.getByRole('button', { name: 'Watch a clip: Categories' }));

    expect(document.querySelector('video')?.getAttribute('src')).toContain('categories.dark.mp4');
    expect(
      screen.getByText('Hover over a category to light up its bins on the grid.')
    ).toBeInTheDocument();
  });
});
