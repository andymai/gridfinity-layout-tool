import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { designId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { BatchDesignList } from './BatchDesignList';

it('shows the size, the pieces and the problem of a design', () => {
  const design = {
    id: designId('a'),
    name: 'Long tray',
    params: { ...DEFAULT_BIN_PARAMS, width: 9, depth: 2, height: 4 },
    thumbnail: null,
    exportFileNameConfig: null,
    createdAt: '',
    updatedAt: '',
  };
  render(
    <BatchDesignList
      rows={[
        { design, pieces: 3 },
        { design: { ...design, id: designId('b'), name: 'Short' }, pieces: 1, problem: 'Too low' },
      ]}
    />
  );
  const [long, short] = screen.getAllByRole('listitem');
  expect(long).toHaveTextContent('3 pieces · 9×2×4u');
  expect(short).toHaveTextContent('Too low');
  expect(short).not.toHaveTextContent('piece');
});
