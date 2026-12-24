import { createRef } from 'react';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { mm } from '@/core/types';
import type { NameTagHandle } from '@/shared/components/preview/parts/NameTag';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { buildFullParams } from '../../utils/buildFullParams';
import { PlatePartNameTag } from './PlatePartNameTag';

const STORED = { ...DEFAULT_BASEPLATE_PARAMS, paddingBack: mm(9) };
const PARAMS = buildFullParams(STORED, 3, 2, 42, 'end', 'end');

beforeEach(() => useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true));

it('names the part under the pointer, unless that is the selected one', () => {
  const handle = createRef<NameTagHandle>();
  render(<PlatePartNameTag handle={handle} params={PARAMS} />);
  const store = useBaseplatePageStore.getState();
  act(() => store.setHoveredPart('padding:back'));
  act(() => handle.current?.moveTo(50, 50));
  expect(screen.getByText('Back padding')).toBeInTheDocument();
  act(() => store.setSelectedPart('padding:back'));
  expect(screen.queryByText('Back padding')).toBeNull();
  act(() => store.setHoveredPart('padding:front'));
  expect(screen.queryByText('Front padding')).toBeNull();
});
