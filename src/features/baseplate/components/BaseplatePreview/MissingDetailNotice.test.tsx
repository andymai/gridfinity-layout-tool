import { beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store/layout';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { MissingDetailNotice } from './MissingDetailNotice';

const NOTICE = /doesn't show the magnet pop-out holes/;

function openPlate(magnetPopOutHoles: boolean): void {
  useLayoutStore.setState({
    layout: {
      ...createTestLayout(),
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true, magnetPopOutHoles },
    },
  });
}

describe('MissingDetailNotice', () => {
  beforeEach(() => {
    resetAllStores();
    useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
    openPlate(true);
  });

  it('shows once the exact build has failed, and goes when a better plate lands', () => {
    useBaseplatePageStore.setState({ showsStandIn: true });
    render(<MissingDetailNotice />);
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();

    act(() => useBaseplatePageStore.getState().keepPlateAfterFailure('Timed out'));
    expect(screen.getByRole('status')).toHaveTextContent(NOTICE);

    act(() => useBaseplatePageStore.setState({ showsStandIn: false }));
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('says nothing about a plate without pop-out holes', () => {
    openPlate(false);
    useBaseplatePageStore.setState({ showsStandIn: true, keptFailure: 'Timed out' });
    render(<MissingDetailNotice />);
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });
});
