// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { onDesignLeft } from '@/features/bin-designer/utils/designLeft';
import { dispatchSyntheticPopstate } from '@/shared/hooks/useDesignerRouting';
import { resetAllStores } from '@/test/testUtils';

const left = vi.fn();
let stop = (): void => {};
const goTo = (address: string): void => {
  window.history.replaceState({}, '', address);
  dispatchSyntheticPopstate();
};

describe('onDesignLeft', () => {
  beforeEach(() => {
    resetAllStores();
    left.mockReset();
    useDesignerStore.setState({ currentDesignId: 'one' });
    stop = onDesignLeft(left);
  });

  afterEach(() => {
    stop();
    window.history.replaceState({}, '', '/');
  });

  it('tells when the address names another design', () => {
    goTo('/designer?id=two');
    expect(left).toHaveBeenCalledTimes(1);
  });

  it('tells when another design or none opens', () => {
    useDesignerStore.setState({ currentDesignId: null });
    expect(left).toHaveBeenCalledTimes(1);
  });

  it('is silent for the open design and for an address with no design', () => {
    goTo('/designer?id=one');
    goTo('/designer');
    expect(left).not.toHaveBeenCalled();
  });

  it('is silent for the design that the startup load opens', () => {
    stop();
    useDesignerStore.setState({ currentDesignId: null });
    stop = onDesignLeft(left);
    useDesignerStore.setState({ currentDesignId: 'one' });
    expect(left).not.toHaveBeenCalled();
  });

  it('is silent after the caller stops it', () => {
    stop();
    goTo('/designer?id=two');
    useDesignerStore.setState({ currentDesignId: 'two' });
    expect(left).not.toHaveBeenCalled();
  });
});
