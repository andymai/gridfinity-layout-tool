import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HeightUnitSolver } from './HeightUnitSolver';
import { stackedTotalMm } from '@/shared/utils/heightUnits';

const echo = (key: string, vars?: Record<string, unknown>): string =>
  vars ? `${key}:${JSON.stringify(vars)}` : key;
const i18n = vi.hoisted(() => ({ translate: null as null | typeof echo }));

vi.mock('@/i18n', () => ({
  useTranslation:
    () =>
    (key: string, vars?: Record<string, unknown>): string =>
      (i18n.translate ?? echo)(key, vars),
}));

afterEach(() => {
  i18n.translate = null;
});

describe('HeightUnitSolver', () => {
  it('prompts for a measurement rather than guessing a ceiling', () => {
    render(<HeightUnitSolver heightUnitMm={7} ceilingMm={undefined} />);
    expect(screen.getByText('stackSolver.unmeasured')).toBeInTheDocument();
  });

  it('reports the tallest bin that fits at each stack depth', () => {
    render(<HeightUnitSolver heightUnitMm={7} ceilingMm={55} />);

    // 55mm at 7mm/unit: one 7u bin (53.3mm), two 3u (46.55mm), three 2u (46.75mm).
    expect(screen.getByText(/stackSolver\.rowFit.*"units":7/)).toBeInTheDocument();
    expect(screen.getByText(/stackSolver\.rowFit.*"units":3/)).toBeInTheDocument();
    expect(screen.getByText(/stackSolver\.rowFit.*"units":2/)).toBeInTheDocument();
  });

  it('moves a long value under its label and breaks it only between its parts', () => {
    i18n.translate = (key, vars) =>
      key === 'stackSolver.rowFit' ? '10u · 144.05mm · 5.95mm spare' : echo(key, vars);
    render(<HeightUnitSolver heightUnitMm={7} ceilingMm={150} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row).toHaveClass('flex-wrap');
      const [label, value] = Array.from(row.children);
      expect(label).toHaveClass('whitespace-nowrap');
      expect(value).toHaveClass('ml-auto', 'text-right');
      expect(value).not.toHaveClass('whitespace-nowrap');
      expect(value.textContent).toBe('10u · 144.05mm · 5.95mm spare');
      const parts = Array.from(value.children);
      expect(parts.map((part) => part.textContent)).toEqual(['10u', '144.05mm', '5.95mm spare']);
      for (const part of parts) expect(part).toHaveClass('whitespace-nowrap');
    }
  });

  it('never proposes a stack that overflows the ceiling', () => {
    render(<HeightUnitSolver heightUnitMm={7} ceilingMm={55} />);
    for (const node of screen.getAllByText(/stackSolver\.rowFit/)) {
      const vars = JSON.parse(node.textContent?.split('stackSolver.rowFit:')[1] ?? '{}') as {
        total: number;
      };
      expect(vars.total).toBeLessThanOrEqual(55);
    }
  });

  // The unit is the layout's, not something this component solves for: a
  // custom unit must change the answer without being rewritten.
  it('holds the height unit fixed and answers in whole units of it', () => {
    render(<HeightUnitSolver heightUnitMm={4.37} ceilingMm={55} />);
    const first = screen.getAllByText(/stackSolver\.rowFit/)[0];
    const vars = JSON.parse(first?.textContent?.split('stackSolver.rowFit:')[1] ?? '{}') as {
      units: number;
      total: number;
    };
    expect(Number.isInteger(vars.units)).toBe(true);
    expect(vars.total).toBeCloseTo(stackedTotalMm(vars.units, 4.37, 1), 2);
  });

  it('says so when nothing fits', () => {
    render(<HeightUnitSolver heightUnitMm={7} ceilingMm={8} />);
    expect(screen.getAllByText('stackSolver.rowNoFit').length).toBeGreaterThan(0);
    for (const note of screen.getAllByText('stackSolver.rowNoFit')) {
      expect(note).toHaveClass('text-content-tertiary');
    }
  });

  it('explains a low-profile stack as adding more than the body height', () => {
    render(<HeightUnitSolver heightUnitMm={7} ceilingMm={55} lowProfileBase />);
    // A 3.65mm foot sinks less than the 4.4mm lip stands proud.
    expect(screen.getByText(/stackSolver\.descriptionMore.*"extra":0\.75/)).toBeInTheDocument();
    expect(screen.queryByText(/stackSolver\.description:/)).not.toBeInTheDocument();
  });
});
