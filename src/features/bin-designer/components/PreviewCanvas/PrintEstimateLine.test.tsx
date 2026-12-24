import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { useDesignerStore } from '@/features/bin-designer/store';
import { estimatePrint } from '@/features/bin-designer/utils/printEstimates';
import type { BinParams } from '@/shared/types/bin';
import { resetAllStores } from '@/test/testUtils';
import { PrintEstimateLine } from './PrintEstimateLine';

const D = DEFAULT_BIN_PARAMS;
const show = (params: BinParams): void => act(() => useDesignerStore.setState({ params }));

beforeEach(() => {
  resetAllStores();
  show(D);
});

it('says how long the bin prints and what it weighs, and follows its size', () => {
  render(<PrintEstimateLine />);
  const weightOf = (params: BinParams): number => Math.round(estimatePrint(params).gramsFilament);
  expect(screen.getByText(/^About 1h \d+m to print · \d+ g$/)).toHaveTextContent(
    `${weightOf(D)} g`
  );
  const large = { ...D, width: 5, depth: 4 };
  show(large);
  expect(weightOf(large)).toBeGreaterThan(weightOf(D));
  expect(screen.getByText(/to print/)).toHaveTextContent(`${weightOf(large)} g`);
});

it('says that the lid is not in it, only for a bin that gets one', () => {
  render(<PrintEstimateLine />);
  expect(screen.queryByText(/without the lid/)).toBeNull();
  show({ ...D, base: { ...D.base, stackingLip: true }, lid: { ...D.lid, enabled: true } });
  expect(screen.getByText(/without the lid$/)).toBeInTheDocument();
});
