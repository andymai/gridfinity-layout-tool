import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import { AskAiSettingChanges } from './AskAiSettingChanges';

const call = (unavailable = false): PreparedCall => ({
  id: 'b',
  kind: 'change',
  title: 'Add magnets',
  preview: null,
  data: {
    tool: 'baseplate',
    input: {},
    layoutId: 'desk',
    changes: [{ path: 'magnetHoles', from: false, to: true }],
    params: {},
  },
  unavailable,
});

describe('AskAiSettingChanges', () => {
  it('lists each moved setting with its old and new value, and says the plate shows them', () => {
    render(<AskAiSettingChanges call={call()} previewing />);
    expect(screen.getByText('Magnets')).toBeInTheDocument();
    expect(screen.getByText('Magnet holes')).toBeInTheDocument();
    expect(screen.getByText('Off')).toBeInTheDocument();
    expect(screen.getByText('On')).toBeInTheDocument();
    expect(
      screen.getByText('The baseplate shows these changes until you choose.')
    ).toBeInTheDocument();
  });

  it('says when the changes cannot apply here', () => {
    render(<AskAiSettingChanges call={call(true)} previewing={false} />);
    expect(screen.queryByText(/shows these changes/)).not.toBeInTheDocument();
  });
});
