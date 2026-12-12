import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSettingsStore } from '@/core/store';
import { FeatureTip } from './FeatureTip';

describe('FeatureTip', () => {
  it('plays the clip and caption that the designer lists for the tip', async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, theme: 'light' } }));
    render(<FeatureTip tip="lids" feature="Lid" />);
    await userEvent.click(screen.getByRole('button', { name: 'Watch a clip: Lid' }));

    expect(document.querySelector('video')?.getAttribute('src')).toContain('lids.light.mp4');
    expect(screen.getByText(/presses on, slides in or swings open/)).toBeInTheDocument();
  });
});
