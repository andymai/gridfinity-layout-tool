import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { DesignerPanelFrame } from './DesignerPanelFrame';

describe('DesignerPanelFrame', () => {
  beforeEach(() => {
    localStorage.clear();
    resetAllStores();
  });

  it('renders the content alone in a plain frame', () => {
    render(
      <DesignerPanelFrame frame="plain">
        <p>Panel</p>
      </DesignerPanelFrame>
    );
    expect(screen.getByText('Panel')).toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('docks the content in the resizable frame at the width every designer panel shares', () => {
    localStorage.setItem('gridfinity-designer-panel-width', '360');
    render(
      <DesignerPanelFrame frame="docked">
        <p>Panel</p>
      </DesignerPanelFrame>
    );
    expect(screen.getByText('Panel')).toBeInTheDocument();
    expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '360');
  });
});
