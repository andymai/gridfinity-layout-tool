import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import { useLayoutStore } from '@/core/store';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { AskAiLayoutChanges } from './AskAiLayoutChanges';

const addBin = (layoutIdValue: string): PreparedCall => ({
  id: 'c',
  kind: 'change',
  title: 'Add a bin',
  preview: null,
  data: {
    input: {
      summary: 'Add a bin',
      ops: [
        {
          op: 'addBin',
          ref: 'm3',
          layer: { id: 'layer1' },
          x: 0,
          y: 0,
          width: 1,
          depth: 1,
          height: 3,
          label: 'M3',
        },
      ],
    },
    layoutId: layoutIdValue,
  },
  unavailable: false,
});

beforeEach(() => {
  resetAllStores();
  useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: layoutId('desk') });
});

describe('AskAiLayoutChanges', () => {
  it('draws the layout after the change and lists it by kind', () => {
    render(<AskAiLayoutChanges call={addBin('desk')} />);
    expect(screen.getByRole('img', { name: 'The layout after the changes' })).toBeInTheDocument();
    expect(screen.getAllByText(/M3/).length).toBeGreaterThan(0);
  });

  it('says so when another layout is open', () => {
    render(<AskAiLayoutChanges call={addBin('garage')} />);
    expect(screen.queryByRole('img', { name: 'The layout after the changes' })).toBeNull();
  });
});
