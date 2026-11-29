import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { DrawerShapeEditButton } from '@/features/drawer-shape';
import { BaseplateRoute } from './BaseplateRoute';

const received = vi.hoisted(
  (): { shapeEditor?: ComponentType; AskAiButton?: ComponentType; askAiDock?: unknown } => ({})
);

vi.mock('@/features/baseplate', () => ({
  BaseplatePage: (props: {
    shapeEditor?: ComponentType;
    AskAiButton?: ComponentType;
    askAiDock?: unknown;
  }) => {
    Object.assign(received, props);
    return <div data-testid="baseplate-page" />;
  },
}));

describe('BaseplateRoute', () => {
  it('hands the baseplate page the drawer-shape editor', () => {
    render(<BaseplateRoute />);
    expect(screen.getByTestId('baseplate-page')).toBeInTheDocument();
    expect(received.shapeEditor).toBe(DrawerShapeEditButton);
  });

  it('hands it the Ask AI slots too', () => {
    const AskAiButton = () => null;
    const askAiDock = <div />;
    render(<BaseplateRoute AskAiButton={AskAiButton} askAiDock={askAiDock} />);
    expect(received.AskAiButton).toBe(AskAiButton);
    expect(received.askAiDock).toBe(askAiDock);
  });
});
