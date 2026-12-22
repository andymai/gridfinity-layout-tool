import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import type { PlannedCopy } from '@/agent/reader/openCopySettings';
import type { CopySettingsCallData } from '../../utils/copySettingsCalls';
import { AskAiCopySettingsCard } from './AskAiCopySettingsCard';

const COPY: PlannedCopy = {
  fromId: 'whisks',
  name: 'Whisks',
  toIds: ['tea', 'clips', 'coasters'],
  settings: ['wallThickness', 'scoop'],
  designs: 3,
  skips: 0,
};

const card = (copy: PlannedCopy | null): PreparedCall => ({
  id: 'toolu_c',
  kind: 'change',
  title: 'Copy settings from Whisks',
  preview: null,
  data: {
    tool: 'copySettings',
    input: {},
    copy,
    session: null,
    labels: copy === null ? [] : ['binDesigner.wallThickness', 'binDesigner.fingerScoop'],
  } satisfies CopySettingsCallData,
  unavailable: copy === null,
});

describe('AskAiCopySettingsCard', () => {
  it('shows the design to copy from, how many designs change, and the settings', () => {
    render(<AskAiCopySettingsCard call={card(COPY)} />);
    expect(screen.getByText('Copy from').nextElementSibling).toHaveTextContent(/^Whisks$/);
    expect(screen.getByText('Copy to').nextElementSibling).toHaveTextContent(/^3$/);
    expect(screen.getByText('Settings').nextElementSibling).toHaveTextContent(
      /^Wall thickness, Finger scoop$/
    );
    expect(screen.queryByText(/can't take every setting/)).not.toBeInTheDocument();
    expect(screen.getByText(/Nothing changes until you press Copy/)).toBeInTheDocument();
  });

  it('says how many designs skip a setting', () => {
    render(<AskAiCopySettingsCard call={card({ ...COPY, skips: 2 })} />);
    expect(
      screen.getByText("2 designs can't take every setting. The window says why.")
    ).toBeInTheDocument();
  });

  it('says when this browser could not prepare the copy', () => {
    render(<AskAiCopySettingsCard call={card(null)} />);
    expect(screen.getByText('This browser could not prepare the copy.')).toBeInTheDocument();
  });
});
