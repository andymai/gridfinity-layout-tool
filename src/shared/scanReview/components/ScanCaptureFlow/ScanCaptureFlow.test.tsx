import { describe, it, expect, vi, beforeEach } from 'vitest';
import type * as ScanTrace from '@/shared/scanTrace';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { err, ok } from '@/core/result';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import type { SceneShape, SceneTrace } from '@/shared/scanTrace';
import type * as ScanFlow from '../../scanFlow';
import type { TraceRest } from '../../serverTraceConsent';
import { ScanCaptureFlow } from './ScanCaptureFlow';

const mockTrace = vi.fn();
const mockDetect = vi.fn();
// Unset, the model's redraw is the fixed shape below.
const mockSegmented = vi.fn();
// Set, the model never answers, as when its download stalls.
const segmenter = vi.hoisted(() => ({ stalls: false }));
vi.mock('@/shared/scanTrace', async (importOriginal) => ({
  ...(await importOriginal<typeof ScanTrace>()),
  detectReference: (...args: unknown[]) => mockDetect(...args),
  decodeImageToCanvas: async () => document.createElement('canvas'),
  imageDataFromCanvas: () => ({
    width: 100,
    height: 80,
    data: new Uint8ClampedArray(100 * 80 * 4),
  }),
  segmentAt: () =>
    segmenter.stalls
      ? new Promise(() => {})
      : Promise.resolve({ width: 100, height: 80, data: new Float32Array(100 * 80) }),
  // The model's redraw lands away from the tool, so the colour trace stands.
  traceSceneSegmented: (...args: unknown[]): unknown =>
    mockSegmented(...args) ??
    ok({
      ...SCENE,
      shapes: [
        {
          imagePoints: [
            { x: 70, y: 60 },
            { x: 90, y: 60 },
            { x: 90, y: 75 },
            { x: 70, y: 75 },
          ],
          outputPoints: [
            { x: 70, y: 60 },
            { x: 90, y: 60 },
            { x: 90, y: 75 },
            { x: 70, y: 75 },
          ],
        },
      ],
    }),
  traceScene: (...args: unknown[]) => mockTrace(...args),
  preloadSegmenter: () => {},
  cardPerspectiveSkew: () => 0,
  withCardSize: (scene: unknown) => scene,
}));
vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));
// The canvas of a test has no file behind it, so the scan for Ask AI comes from here.
const reviewed = vi.hoisted(() => ({ scan: vi.fn() }));
vi.mock('../../reviewedScan', () => ({ reviewedScan: reviewed.scan }));

const server = vi.hoisted(() => ({
  sharpen: vi.fn(),
  ai: false,
  answer: null as 'allowed' | 'declined' | null,
  once: false,
  setAnswer: vi.fn(),
  rest: null as TraceRest | null,
}));
vi.mock('../../scanFlow', async (importOriginal) => ({
  ...(await importOriginal<typeof ScanFlow>()),
  sharpenOnServer: server.sharpen,
}));
vi.mock('../../useAiTraceOffered', () => ({
  useAiTraceOffered: () => server.ai && server.answer !== 'declined',
}));
vi.mock('../../serverTraceConsent', () => {
  const free = () => server.ai && server.rest === null;
  const allowed = () => free() && (server.once || server.answer === 'allowed');
  const unasked = () => free() && server.answer === null;
  const resting = () => (server.ai && server.answer !== 'declined' ? server.rest : null);
  const state = () => ({ setAnswer: server.setAnswer, answer: server.answer, door: server.ai });
  return {
    checkServerTraceDoor: () => Promise.resolve(server.ai),
    serverTraceAllowed: () => Promise.resolve(allowed()),
    serverTraceUnasked: () => Promise.resolve(unasked()),
    serverTraceResting: () => Promise.resolve(resting()),
    // As the real one composes the three answers above.
    serverTraceInPlay: () => Promise.resolve(allowed() || unasked() || resting() !== null),
    activeRest: () => server.rest,
    refreshTraceCounts: () => Promise.resolve(),
    setRest: () => {},
    allowThisPhoto: () => {
      server.once = true;
    },
    endThisPhoto: () => {
      server.once = false;
    },
    traceAnswer: () => server.answer,
    useServerTrace: Object.assign((pick: (state: unknown) => unknown) => pick(state()), {
      getState: state,
    }),
  };
});

const points = [
  { x: 10, y: 10 },
  { x: 35, y: 10 },
  { x: 35, y: 55 },
  { x: 10, y: 55 },
];
const TOOL: SceneShape = { imagePoints: points, outputPoints: points };
const SCENE: SceneTrace = { shapes: [TOOL], units: 'px', card: null, grid: null, reference: null };
const SIZED: SceneTrace = { ...SCENE, units: 'mm' };

function selectPhoto(): void {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  fireEvent.change(input);
}

/** Picks a photo, waits for its trace, and opens the details that the review keeps folded. */
async function review(): Promise<void> {
  selectPhoto();
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  const details = screen.queryByRole('button', { name: 'scan.review.details' });
  if (details) fireEvent.click(details);
}

/** The reader's click on the band under the photo, which each AI trace needs. */
async function traceWithAi(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: 'scan.aiTrace.ask' }));
}

describe('ScanCaptureFlow', () => {
  beforeEach(() => {
    mockTrace.mockReturnValue(ok(SCENE));
    mockDetect.mockReturnValue(null);
    mockSegmented.mockReset();
    segmenter.stalls = false;
    server.ai = false;
    server.answer = null;
    server.once = false;
    server.rest = null;
    server.sharpen.mockClear();
    server.setAnswer.mockClear();
    server.sharpen.mockResolvedValue(null);
    URL.createObjectURL = vi.fn(() => 'blob:mock');
    URL.revokeObjectURL = vi.fn();
  });

  describe('for a reader with no answer', () => {
    beforeEach(() => {
      server.ai = true;
    });

    it("shows the device's trace, then asks before the photo goes to the AI", async () => {
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      await review();
      await traceWithAi();

      expect(screen.getByRole('button', { name: 'scan.aiTrace.offer.always' })).toBeTruthy();
      expect(mockTrace).toHaveBeenCalled();
      expect(server.sharpen).not.toHaveBeenCalled();
    });

    it('sends this photo on Just this one, and keeps no answer', async () => {
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      await review();
      await traceWithAi();

      fireEvent.click(screen.getByRole('button', { name: 'scan.aiTrace.offer.once' }));

      await waitFor(() => expect(server.sharpen).toHaveBeenCalledTimes(1));
      expect(server.setAnswer).not.toHaveBeenCalled();
    });

    it("keeps the device's trace on Not now, and sends nothing", async () => {
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      await review();
      await traceWithAi();

      fireEvent.click(screen.getByRole('button', { name: 'scan.serverTrace.ask.notNow' }));

      expect(screen.queryByRole('button', { name: 'scan.aiTrace.offer.always' })).toBeNull();
      expect(server.sharpen).not.toHaveBeenCalled();
    });

    it('brings the offer back from the band after Not now', async () => {
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      await review();
      await traceWithAi();
      fireEvent.click(screen.getByRole('button', { name: 'scan.serverTrace.ask.notNow' }));

      await traceWithAi();

      expect(screen.getByRole('button', { name: 'scan.aiTrace.offer.always' })).toBeTruthy();
      expect(server.sharpen).not.toHaveBeenCalled();
    });

    it('offers to look again when the device found no tool, and says so on Not now', async () => {
      mockTrace.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
      mockSegmented.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      await review();
      await traceWithAi();

      expect(screen.getByRole('group', { name: 'scan.aiTrace.offer.titleNoTool' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'scan.serverTrace.ask.notNow' }));

      await waitFor(() => expect(screen.getByText('scan.error.noObject')).toBeTruthy());
      expect(server.sharpen).not.toHaveBeenCalled();
    });
  });

  it('says why the server does not look when the device found no tool and the server rests', async () => {
    mockTrace.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
    mockSegmented.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
    server.ai = true;
    server.rest = { reason: 'unavailable', until: Date.now() + 600_000 };
    render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
    await review();

    expect(await screen.findAllByText('scan.aiTrace.rest.unavailable')).not.toHaveLength(0);
    expect(screen.getByRole('button', { name: 'error.tryAgain' })).toBeTruthy();
    expect(screen.queryByText('scan.error.noObject')).toBeNull();
    expect(server.sharpen).not.toHaveBeenCalled();
  });

  it('says that the photo stays on the phone', () => {
    render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
    expect(screen.getByText('scan.capture.privacy')).toBeInTheDocument();
  });

  it('says that the photo can go to the AI trace where the site offers it', () => {
    server.ai = true;
    render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
    expect(screen.getByText('scan.capture.privacyAi')).toBeInTheDocument();
    expect(screen.queryByText('scan.capture.privacy')).not.toBeInTheDocument();
  });

  it('leaves the title to the dialog it sits in', () => {
    const { unmount } = render(<ScanCaptureFlow layout="page" onUse={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'scan.title' })).toBeInTheDocument();
    unmount();

    render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
    expect(screen.queryByRole('heading', { name: 'scan.title' })).toBeNull();
  });

  it('sizes an unsized scan from the one tool’s length, sends it in millimetres, and undoes it', async () => {
    const onUse = vi.fn(async () => ({ kind: 'taken' as const }));
    render(<ScanCaptureFlow layout="embedded" onUse={onUse} />);
    await review();
    expect(await screen.findByText('scan.noReferenceHint')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'scan.use' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('scan.review.lengthAskOne'), {
      target: { value: '90' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'scan.review.lengthApply' }));
    expect(screen.getByText('scan.toolLengthMeasured')).toBeInTheDocument();
    expect(screen.queryByText('scan.noReferenceHint')).toBeNull();

    fireEvent.click(screen.getByText('scan.review.undo'));
    expect(screen.getByText('scan.noReferenceHint')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'scan.use' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('scan.review.lengthAskOne'), {
      target: { value: '90' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'scan.review.lengthApply' }));
    fireEvent.click(screen.getByText('scan.use'));
    // The tool is 25 × 45 px, so 90 mm along its long side makes it 50 × 90 mm.
    await waitFor(() =>
      expect(onUse).toHaveBeenCalledWith(expect.stringContaining('data-scan-units="mm"'), 1)
    );
    const [svg] = onUse.mock.calls[0] as unknown as [string];
    expect(svg).toMatch(/viewBox="[-\d.]+ [-\d.]+ 50 90"/);
  });

  it('keeps the details folded until the reader opens them, and folds them for a new photo', async () => {
    mockTrace.mockReturnValue(ok(SIZED));
    render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
    selectPhoto();
    const toggle = await screen.findByRole('button', { name: 'scan.review.details' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: 'scan.review.details' })).toBeNull();
    // Folded, the bar gives the size and the photo keeps the tap hint.
    expect(screen.getByText('binDesigner.cutouts.scanImport.resultSize')).toBeInTheDocument();
    expect(screen.getByText('scan.review.tapHint')).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('region', { name: 'scan.review.details' })).toHaveAttribute(
      'id',
      toggle.getAttribute('aria-controls')
    );

    fireEvent.click(screen.getByRole('button', { name: 'scan.retake' }));
    selectPhoto();
    expect(await screen.findByRole('button', { name: 'scan.review.details' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.queryByRole('region', { name: 'scan.review.details' })).toBeNull();
  });

  it('takes the scan in review to Ask AI, in a host that closes the scan after', async () => {
    const ask = vi.fn();
    useAskAiEntry.setState({ ask });
    const scan = { file: new Blob(['photo']), scene: SIZED, width: 100, height: 80 };
    reviewed.scan.mockReturnValue(scan);
    mockTrace.mockReturnValue(ok(SIZED));
    const onAskedAi = vi.fn();
    const { unmount } = render(
      <ScanCaptureFlow layout="embedded" onUse={vi.fn()} onAskedAi={onAskedAi} />
    );
    await review();

    fireEvent.click(await screen.findByRole('button', { name: 'scan.askAi.label' }));

    const [canvas, scene, shown] = reviewed.scan.mock.calls[0] as [unknown, unknown, unknown[]];
    expect(canvas).toBeInstanceOf(HTMLCanvasElement);
    expect(scene).toMatchObject({ units: 'mm' });
    expect(shown).toHaveLength(1);
    expect(ask).toHaveBeenCalledWith({ way: 'scan', text: 'scan.askAi.question', scan });
    expect(onAskedAi).toHaveBeenCalledTimes(1);

    // The phone page gives no way to close the scan, and it has no Ask AI.
    unmount();
    render(<ScanCaptureFlow layout="page" onUse={vi.fn()} />);
    await review();
    await screen.findByText('scan.use');
    expect(screen.queryByRole('button', { name: 'scan.askAi.label' })).toBeNull();
    useAskAiEntry.setState({ ask: null });
  });

  it('hands the outline on and starts over once the caller has taken it', async () => {
    mockTrace.mockReturnValue(ok(SIZED));
    const onUse = vi.fn(async () => ({ kind: 'taken' as const }));
    render(<ScanCaptureFlow layout="embedded" onUse={onUse} />);
    await review();
    fireEvent.click(await screen.findByText('scan.use'));

    await waitFor(() => expect(onUse).toHaveBeenCalledWith(expect.stringContaining('<svg'), 1));
    expect(await screen.findByText('scan.takePhoto')).toBeInTheDocument();
  });

  it('looks again without a card the reader rules out, and undo takes the card back', async () => {
    const corners = [
      { x: 50, y: 10 },
      { x: 93, y: 10 },
      { x: 93, y: 37 },
      { x: 50, y: 37 },
    ] as const;
    const card = { corners, fitness: 1 };
    const sizedByCard = { kind: 'card', card } as const;
    mockDetect.mockReturnValue(sizedByCard);
    mockTrace.mockReturnValue(ok({ ...SCENE, units: 'mm', card, reference: sizedByCard }));
    render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
    await review();
    expect(await screen.findByText('scan.cardMeasured')).toBeInTheDocument();

    mockDetect.mockReturnValue(null);
    mockTrace.mockReturnValue(ok(SCENE));
    fireEvent.click(screen.getByRole('button', { name: 'scan.notCard' }));
    expect(await screen.findByText('scan.noReferenceHint')).toBeInTheDocument();
    expect(mockDetect).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ notCard: [corners] })
    );

    fireEvent.click(screen.getByText('scan.review.undo'));
    expect(screen.getByText('scan.cardMeasured')).toBeInTheDocument();
    // The undone search forgets the card it ruled out, so the next one passes over it once.
    mockDetect.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'scan.notCard' }));
    expect(await screen.findByText('scan.noReferenceHint')).toBeInTheDocument();
    expect(mockDetect).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ notCard: [corners] })
    );
  });

  it('drops a ruled-out card even when the new search finds nothing', async () => {
    const corners = [
      { x: 50, y: 10 },
      { x: 93, y: 10 },
      { x: 93, y: 37 },
      { x: 50, y: 37 },
    ] as const;
    const card = { corners, fitness: 1 };
    const sizedByCard = { kind: 'card', card } as const;
    mockDetect.mockReturnValue(sizedByCard);
    mockTrace.mockReturnValue(ok({ ...SCENE, units: 'mm', card, reference: sizedByCard }));
    const { container } = render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
    await review();
    expect(await screen.findByText('scan.cardMeasured')).toBeInTheDocument();
    expect(screen.getByText('scan.reference.card')).toBeInTheDocument();

    mockDetect.mockReturnValue(null);
    mockTrace.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
    mockSegmented.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
    fireEvent.click(screen.getByRole('button', { name: 'scan.notCard' }));
    expect(await screen.findByText('scan.noReferenceHint')).toBeInTheDocument();
    expect(screen.queryByText('scan.reference.card')).toBeNull();

    // A tap that redraws a tool looks for the reference again, still without the card.
    mockSegmented.mockClear();
    const photo = container.querySelector('img')?.parentElement as HTMLElement;
    photo.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 100, height: 80, right: 100, bottom: 80 }) as DOMRect;
    fireEvent.pointerDown(photo, { clientX: 20, clientY: 30 });
    await waitFor(() =>
      expect(mockSegmented).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.objectContaining({ notCard: [corners] })
      )
    );
  });

  it('sizes from a plain sheet and lets the user correct or rule it out', async () => {
    const sheet = (longMm: number, shortMm: number) => ({
      kind: 'paper' as const,
      paper: {
        corners: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 80 },
          { x: 0, y: 80 },
        ] as const,
        widthMm: longMm,
        heightMm: shortMm,
      },
    });
    mockTrace.mockReturnValue(ok({ ...SCENE, units: 'mm', reference: sheet(297, 210) }));
    render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
    await review();

    expect(await screen.findByText('scan.paperMeasured')).toBeInTheDocument();
    expect(screen.getByRole('radio', { checked: true })).toHaveTextContent(
      'binDesigner.cutouts.traceView.paper.a4'
    );

    mockDetect.mockReturnValue(sheet(279.4, 215.9));
    fireEvent.click(
      screen.getByRole('radio', { name: 'binDesigner.cutouts.traceView.paper.letter' })
    );
    expect(mockDetect).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ paper: 'letter' })
    );
    expect(screen.getByText('scan.paperMeasured')).toBeInTheDocument();

    // Ruling the sheet out moves where the tools are looked for, so they are traced again.
    mockDetect.mockReturnValue(null);
    mockTrace.mockClear();
    mockTrace.mockReturnValue(ok(SCENE));
    fireEvent.click(screen.getByRole('radio', { name: 'scan.paper.notPaper' }));
    expect(await screen.findByText('scan.noReferenceHint')).toBeInTheDocument();
    expect(mockTrace).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ paper: 'off' }),
      null
    );
    expect(screen.getByRole('radio', { checked: true })).toHaveTextContent('scan.paper.notPaper');

    // Undo puts back the outlines and the choice they were traced with.
    fireEvent.click(screen.getByText('scan.review.undo'));
    expect(screen.getByText('scan.paperMeasured')).toBeInTheDocument();
    expect(screen.getByRole('radio', { checked: true })).toHaveTextContent(
      'binDesigner.cutouts.traceView.paper.letter'
    );
  });

  it('keeps the review open to try again when the caller throws', async () => {
    mockTrace.mockReturnValue(ok(SIZED));
    const onUse = vi.fn(() => Promise.reject(new Error('store refused')));
    render(<ScanCaptureFlow layout="embedded" onUse={onUse} />);
    await review();
    fireEvent.click(await screen.findByText('scan.use'));

    await waitFor(() => expect(onUse).toHaveBeenCalledTimes(1));
    const use = await screen.findByRole('button', { name: 'scan.use' });
    await waitFor(() => expect(use).toBeEnabled());
    fireEvent.click(use);
    await waitFor(() => expect(onUse).toHaveBeenCalledTimes(2));
  });

  describe('with the server trace', () => {
    const shifted = points.map((p) => ({ x: p.x + 50, y: p.y }));
    const SERVED: SceneTrace = {
      ...SCENE,
      shapes: [TOOL, { imagePoints: shifted, outputPoints: shifted }],
    };

    beforeEach(() => {
      server.ai = true;
      server.answer = 'allowed';
      mockSegmented.mockReset();
    });

    it("puts the server's trace in place of the device's", async () => {
      server.sharpen.mockResolvedValue(SERVED);
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      await review();
      await traceWithAi();

      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'scan.useMany' })).toBeTruthy()
      );
      expect(server.sharpen.mock.calls[0][0]).toMatchObject({ hints: [TOOL], foundByItself: true });
      // The server found one tool more than the device.
      expect(
        screen.getByText('scan.aiTrace.status.done · scan.serverTrace.change.more_one', {
          selector: '.sr-only',
        })
      ).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: 'scan.aiTrace.side.ai' })).toBeChecked();
    });

    it("keeps the length the reader typed when the server's trace takes the photo", async () => {
      let arrive: (scene: SceneTrace) => void = () => undefined;
      server.sharpen.mockReturnValue(
        new Promise<SceneTrace>((resolve) => {
          arrive = resolve;
        })
      );
      const onUse = vi.fn(async () => ({ kind: 'taken' as const }));
      render(<ScanCaptureFlow layout="embedded" onUse={onUse} />);
      await review();
      await traceWithAi();
      fireEvent.change(screen.getByLabelText('scan.review.lengthAskOne'), {
        target: { value: '90' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'scan.review.lengthApply' }));
      expect(screen.queryByLabelText(/scan\.review\.lengthAsk/)).toBeNull();

      await act(async () => arrive(SERVED));
      await screen.findByRole('radio', { name: 'scan.aiTrace.side.ai' });
      expect(screen.queryByLabelText(/scan\.review\.lengthAsk/)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'scan.useMany' }));
      await waitFor(() =>
        expect(onUse).toHaveBeenCalledWith(expect.stringContaining('data-scan-units="mm"'), 2)
      );
    });

    it("keeps each side's edits, and sends the side on screen", async () => {
      const low = points.map((p) => ({ x: p.x + 50, y: p.y + 60 }));
      const THREE: SceneTrace = {
        ...SERVED,
        shapes: [...SERVED.shapes, { imagePoints: low, outputPoints: low }],
      };
      mockTrace.mockReturnValue(ok({ ...SERVED, units: 'mm' }));
      server.sharpen.mockResolvedValue({ ...THREE, units: 'mm' });
      const onUse = vi.fn(async () => ({ kind: 'taken' as const }));
      render(<ScanCaptureFlow layout="embedded" onUse={onUse} />);
      await review();
      await traceWithAi();
      await screen.findByRole('radio', { name: 'scan.aiTrace.side.ai' });
      const removeFirst = () =>
        fireEvent.click(screen.getAllByRole('button', { name: /scan\.review\.removeTool/ })[0]);
      const side = (name: 'scan.serverTrace.side.device' | 'scan.aiTrace.side.ai') =>
        fireEvent.click(screen.getByRole('radio', { name }));

      removeFirst(); // the server's 3 tools become 2
      side('scan.serverTrace.side.device');
      removeFirst(); // the device's 2 tools become 1
      expect(screen.getByRole('button', { name: 'scan.use' })).toBeInTheDocument();
      side('scan.aiTrace.side.ai');
      // Back on the server's side, with its own edit: the device's side has 1 tool.
      expect(screen.getByRole('radio', { name: 'scan.aiTrace.side.ai' })).toBeChecked();

      fireEvent.click(screen.getByRole('button', { name: 'scan.useMany' }));
      await waitFor(() => expect(onUse).toHaveBeenCalledWith(expect.stringContaining('<svg'), 2));
    });

    it('traces a photo the device found no tool in on the server alone', async () => {
      mockTrace.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
      mockSegmented.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
      server.sharpen.mockResolvedValue(SERVED);
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      await review();
      await traceWithAi();

      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'scan.useMany' })).toBeTruthy()
      );
      expect(server.sharpen.mock.calls[0][0]).toMatchObject({ hints: [] });
      expect(screen.queryByRole('radiogroup', { name: 'scan.serverTrace.side.label' })).toBeNull();
    });

    it('says no tool was found when the AI finds none either', async () => {
      server.sharpen.mockResolvedValue('none');
      mockTrace.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
      mockSegmented.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      await review();
      await traceWithAi();

      await waitFor(() => expect(screen.getByText('scan.error.noObject')).toBeTruthy());
      expect(server.sharpen).toHaveBeenCalledTimes(1);
    });

    it("sizes a server trace that comes after a sheet change by the reader's sheet", async () => {
      const sheet = (longMm: number, shortMm: number) => ({
        kind: 'paper' as const,
        paper: {
          corners: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 80 },
            { x: 0, y: 80 },
          ] as const,
          widthMm: longMm,
          heightMm: shortMm,
        },
      });
      let finish: (scene: SceneTrace | null) => void = () => {};
      server.sharpen.mockImplementation(
        () => new Promise<SceneTrace | null>((resolve) => (finish = resolve))
      );
      mockTrace.mockReturnValue(ok({ ...SCENE, units: 'mm', reference: sheet(297, 210) }));
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      await review();
      await traceWithAi();
      expect(await screen.findByText('scan.paperMeasured')).toBeInTheDocument();
      await waitFor(() => expect(server.sharpen).toHaveBeenCalled());

      mockDetect.mockReturnValue(sheet(279.4, 215.9));
      fireEvent.click(
        screen.getByRole('radio', { name: 'binDesigner.cutouts.traceView.paper.letter' })
      );
      mockDetect.mockClear();
      await act(async () => finish({ ...SERVED, units: 'mm', reference: sheet(297, 210) }));

      // The late trace is sized again, by the Letter sheet the reader chose.
      expect(mockDetect).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ paper: 'letter' })
      );
      expect(screen.getByRole('button', { name: 'scan.useMany' })).toBeTruthy();
      expect(
        screen.getByRole('radio', { name: 'binDesigner.cutouts.traceView.paper.letter' })
      ).toBeChecked();
    });

    it('keeps the server run through an undone sheet size', async () => {
      const sheet = (longMm: number, shortMm: number) => ({
        kind: 'paper' as const,
        paper: {
          corners: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 80 },
            { x: 0, y: 80 },
          ] as const,
          widthMm: longMm,
          heightMm: shortMm,
        },
      });
      let finish: (scene: SceneTrace | null) => void = () => {};
      server.sharpen.mockImplementation(
        () => new Promise<SceneTrace | null>((resolve) => (finish = resolve))
      );
      mockTrace.mockReturnValue(ok({ ...SCENE, units: 'mm', reference: sheet(297, 210) }));
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      await review();
      await traceWithAi();
      expect(await screen.findByText('scan.paperMeasured')).toBeInTheDocument();
      await waitFor(() => expect(server.sharpen).toHaveBeenCalled());

      mockDetect.mockReturnValue(sheet(279.4, 215.9));
      fireEvent.click(
        screen.getByRole('radio', { name: 'binDesigner.cutouts.traceView.paper.letter' })
      );
      mockDetect.mockReturnValue(sheet(297, 210));
      fireEvent.click(screen.getByText('scan.review.undo'));
      await act(async () => finish({ ...SERVED, units: 'mm', reference: sheet(297, 210) }));

      expect(server.sharpen).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'scan.useMany' })).toBeTruthy();
    });

    it('keeps the switch after an undone search whose server trace came', async () => {
      const a4 = {
        kind: 'paper' as const,
        paper: {
          corners: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 80 },
            { x: 0, y: 80 },
          ] as const,
          widthMm: 297,
          heightMm: 210,
        },
      };
      server.sharpen.mockResolvedValueOnce({ ...SERVED, units: 'mm', reference: a4 });
      mockTrace.mockReturnValue(ok({ ...SCENE, units: 'mm', reference: a4 }));
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      await review();
      await traceWithAi();
      await screen.findByRole('radiogroup', { name: 'scan.serverTrace.side.label' });

      mockTrace.mockReturnValue(ok({ ...SCENE }));
      fireEvent.click(screen.getByRole('radio', { name: 'scan.paper.notPaper' }));
      await screen.findByRole('button', { name: 'scan.aiTrace.ask' });
      fireEvent.click(screen.getByText('scan.review.undo'));

      expect(screen.getByRole('radiogroup', { name: 'scan.serverTrace.side.label' })).toBeTruthy();
    });

    it('lets the reader retake while only the server traces the photo', async () => {
      mockTrace.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
      mockSegmented.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
      server.sharpen.mockImplementation(() => new Promise(() => {}));
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      await review();
      await traceWithAi();
      await waitFor(() => expect(server.sharpen).toHaveBeenCalled());

      fireEvent.click(screen.getByRole('button', { name: 'scan.retake' }));

      expect(screen.getByRole('button', { name: 'scan.takePhoto' })).toBeTruthy();
    });

    it('asks no server the reader did not allow', async () => {
      server.answer = 'declined';
      mockTrace.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
      mockSegmented.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      await review();

      await waitFor(() => expect(screen.getByText('scan.error.noObject')).toBeTruthy());
      expect(server.sharpen).not.toHaveBeenCalled();
      // Only the preview's URL is made, and the error screen revokes it.
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock');
    });
  });

  describe('while a photo is traced', () => {
    it('shows the photo and says that it opens', async () => {
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      selectPhoto();
      const busy = screen.getByRole('status');
      expect(busy).toHaveTextContent('scan.reading');
      expect(busy.querySelector('img')).toHaveAttribute('src', 'blob:mock');
      await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    });

    it('ends in an error when the trace throws', async () => {
      mockTrace.mockImplementation(() => {
        throw new Error('trace failed');
      });
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      selectPhoto();
      expect(await screen.findByText('scan.error.trace')).toBeInTheDocument();
    });

    it('says that a long trace is slow, then stops waiting', async () => {
      vi.useFakeTimers();
      try {
        segmenter.stalls = true;
        mockTrace.mockReturnValue(err({ code: 'NO_OBJECT', detail: '' }));
        render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
        selectPhoto();
        await act(() => vi.advanceTimersByTimeAsync(10_000));
        expect(screen.getByRole('status')).toHaveTextContent('scan.processingSlow');
        await act(() => vi.advanceTimersByTimeAsync(80_000));
        expect(screen.getByText('scan.error.slow')).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('keeps the outlines found without the model when the model is too slow', async () => {
    vi.useFakeTimers();
    try {
      segmenter.stalls = true;
      mockTrace.mockReturnValue(ok(SIZED));
      render(<ScanCaptureFlow layout="embedded" onUse={vi.fn()} />);
      selectPhoto();
      await act(() => vi.advanceTimersByTimeAsync(61_000));
      expect(screen.queryByText('scan.error.slow')).toBeNull();
      expect(screen.getByRole('button', { name: 'scan.use' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the send button as busy until the outline is sent', async () => {
    mockTrace.mockReturnValue(ok(SIZED));
    render(<ScanCaptureFlow layout="embedded" onUse={() => new Promise(() => {})} />);
    await review();
    fireEvent.click(screen.getByRole('button', { name: 'scan.use' }));
    expect(await screen.findByRole('button', { name: 'scan.sending' })).toHaveAttribute(
      'aria-busy',
      'true'
    );
  });
});
