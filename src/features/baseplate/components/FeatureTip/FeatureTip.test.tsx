import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSettingsStore } from '@/core/store';
import { FeatureTip } from './FeatureTip';

describe('FeatureTip', () => {
  it('plays the clip and caption that the baseplate lists for the tip', async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, theme: 'dark' } }));
    render(<FeatureTip tip="solidFloor" feature="Solid floor" />);
    await userEvent.click(screen.getByRole('button', { name: 'Watch a clip: Solid floor' }));

    expect(document.querySelector('video')?.getAttribute('src')).toContain('solidFloor.dark.mp4');
    expect(
      screen.getByText('A floor under every pocket, so nothing falls through the plate.')
    ).toBeInTheDocument();
  });
});
