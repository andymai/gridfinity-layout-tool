import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { setMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { speakEnglishInThisTest } from '@/test/mocks/i18nEcho';
import { resetAllStores } from '@/test/testUtils';
import type { SceneShape, SceneTrace } from '@/shared/scanTrace';
import { ScanScaleStatus } from './ScanScaleStatus';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const points = [
  { x: 0, y: 0 },
  { x: 80, y: 0 },
  { x: 80, y: 20 },
  { x: 0, y: 20 },
];
const TOOL: SceneShape = { imagePoints: points, outputPoints: points };
const corners = [points[0], points[1], points[2], points[3]] as const;

const scene = (over: Partial<SceneTrace>): SceneTrace => ({
  shapes: [TOOL],
  units: 'mm',
  card: null,
  grid: null,
  reference: null,
  ...over,
});

describe('ScanScaleStatus', () => {
  beforeEach(() => resetAllStores());

  it.each([
    [
      'a plain sheet',
      { kind: 'paper', paper: { corners, widthMm: 297, heightMm: 210 } },
      'scan.paperMeasured',
    ],
    ['a card', { kind: 'card', card: { corners, fitness: 1 } }, 'scan.cardMeasured'],
  ] as const)('names %s as what sized the scan', (_name, reference, key) => {
    render(<ScanScaleStatus scene={scene({ reference })} shown={[TOOL]} cardSteep={false} />);
    expect(screen.getByText(key)).toBeInTheDocument();
    expect(screen.getByText('binDesigner.cutouts.scanImport.resultSize')).toBeInTheDocument();
  });

  it.each([
    ['a tape that the AI read', { fromPhoto: true }, 'scan.aiTrace.scale.measured'],
    ['the length of a tool', { fromTool: true }, 'scan.toolLengthMeasured'],
  ] as const)('names %s as what sized the scan', (_name, source, key) => {
    const ruler = { a: points[0], b: points[1], lengthMm: 80, ...source };
    render(
      <ScanScaleStatus
        scene={scene({ reference: { kind: 'ruler', ruler } })}
        shown={[TOOL]}
        cardSteep={false}
      />
    );
    expect(screen.getByText(key)).toBeInTheDocument();
  });

  it('counts the tools when there are several', () => {
    render(<ScanScaleStatus scene={scene({})} shown={[TOOL, TOOL]} cardSteep={false} />);
    expect(screen.getByText('scan.review.toolsFound')).toBeInTheDocument();
  });

  it('says how to give an unsized scan a size', () => {
    render(<ScanScaleStatus scene={scene({ units: 'px' })} shown={[TOOL]} cardSteep={false} />);
    expect(screen.getByText('binDesigner.cutouts.traceView.scale.none')).toBeInTheDocument();
    expect(screen.getByText('scan.noReferenceHint')).toBeInTheDocument();
  });

  it('says so when the one tool’s outline stops at the edge of the sheet', () => {
    const cut = { ...TOOL, offSheet: true };
    render(<ScanScaleStatus scene={scene({ shapes: [cut] })} shown={[cut]} cardSteep={false} />);
    expect(screen.getByText('scan.review.offSheet')).toBeInTheDocument();
  });

  it('lets the reader rule out a card that sized the scan, and only a card', () => {
    const onNotCard = vi.fn();
    const card = { kind: 'card', card: { corners, fitness: 1 } } as const;
    const { rerender } = render(
      <ScanScaleStatus
        scene={scene({ reference: card })}
        shown={[TOOL]}
        cardSteep={false}
        onNotCard={onNotCard}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'scan.notCard' }));
    expect(onNotCard).toHaveBeenCalledTimes(1);

    const paper = { kind: 'paper', paper: { corners, widthMm: 297, heightMm: 210 } } as const;
    rerender(
      <ScanScaleStatus
        scene={scene({ reference: paper })}
        shown={[TOOL]}
        cardSteep={false}
        onNotCard={onNotCard}
      />
    );
    expect(screen.queryByRole('button', { name: 'scan.notCard' })).toBeNull();
  });

  it('warns of a steep card', () => {
    render(<ScanScaleStatus scene={scene({})} shown={[TOOL]} cardSteep />);
    expect(screen.getByText('scan.cardSteepAngle')).toBeInTheDocument();
  });

  it('sets the one tool’s length from the status, and names it as what sized the scan', () => {
    const onSetLength = vi.fn();
    render(
      <ScanScaleStatus
        scene={scene({ units: 'px' })}
        shown={[TOOL]}
        cardSteep={false}
        onSetLength={onSetLength}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'scan.review.setLength' }));
    const field = screen.getByLabelText('scan.review.lengthLabel');
    expect(field).toHaveValue('');
    fireEvent.change(field, { target: { value: '150' } });
    fireEvent.click(screen.getByRole('button', { name: 'scan.review.lengthApply' }));
    expect(onSetLength).toHaveBeenCalledWith(150);
  });

  it('says a tool’s length sized the scan', () => {
    const reference = {
      kind: 'ruler',
      ruler: { a: points[0], b: points[1], lengthMm: 150, fromTool: true },
    } as const;
    render(<ScanScaleStatus scene={scene({ reference })} shown={[TOOL]} cardSteep={false} />);
    expect(screen.getByText('scan.toolLengthMeasured')).toBeInTheDocument();
  });

  it('names the length that sized the scan in the unit of the app', () => {
    speakEnglishInThisTest();
    setMeasureUnit('in');
    const ruler = { a: points[0], b: points[1], lengthMm: 165.1, fromTool: true };
    const reference = { kind: 'ruler', ruler } as const;
    render(<ScanScaleStatus scene={scene({ reference })} shown={[TOOL]} cardSteep={false} />);
    expect(screen.getByText(/ a tool’s length \(6\.5 in\)\.$/)).toBeInTheDocument();
  });

  it('leaves the length to the list when there are several tools', () => {
    render(
      <ScanScaleStatus
        scene={scene({})}
        shown={[TOOL, TOOL]}
        cardSteep={false}
        onSetLength={vi.fn()}
      />
    );
    expect(screen.queryByRole('button', { name: 'scan.review.setLength' })).toBeNull();
  });

  it('closes the length field when the one tool on screen is another tool', () => {
    const other: SceneShape = { imagePoints: [...points], outputPoints: [...points] };
    const { rerender } = render(
      <ScanScaleStatus scene={scene({})} shown={[TOOL]} cardSteep={false} onSetLength={vi.fn()} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'scan.review.setLength' }));
    expect(screen.getByLabelText('scan.review.lengthLabel')).toBeInTheDocument();

    // The other side's trace found its own tool, so a length typed for the first is not for it.
    rerender(
      <ScanScaleStatus scene={scene({})} shown={[other]} cardSteep={false} onSetLength={vi.fn()} />
    );
    expect(screen.queryByLabelText('scan.review.lengthLabel')).toBeNull();
  });
});
