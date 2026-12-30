import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { err, ok } from '@/core/result';
import type * as ScanReview from '@/shared/scanReview';
import type * as ScanFlow from '@/shared/scanReview/scanFlow';
import type * as Consent from '@/shared/scanReview/serverTraceConsent';
import type * as ScanTrace from '@/shared/scanTrace';
import type { SceneShape, SceneTrace, SoftMask } from '@/shared/scanTrace';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { InfoDot } from '@/shared/components/InfoDot';
import { useServerTrace } from '@/shared/scanReview/serverTraceConsent';
import { TraceView } from './TraceView';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const W = 200;
const H = 100;
const IMAGE = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
const SOFT: SoftMask = { width: W, height: H, data: new Float32Array(W * H) };
const mockTrace = vi.fn();
const mockDecode = vi.fn();

vi.mock('@/shared/scanTrace', async (importOriginal) => ({
  ...(await importOriginal<typeof ScanTrace>()),
  decodeImageToCanvas: (...args: unknown[]) => mockDecode(...args),
  imageDataFromCanvas: () => IMAGE,
  detectReference: () => null,
  preloadSegmenter: () => {},
  traceScene: (...args: unknown[]) => mockTrace(...args),
  traceSceneSegmented: () => err({ code: 'NO_OBJECT', detail: '' }),
  segmentAt: async () => SOFT,
}));

// The question before a server upload: answered at once unless a test holds it.
const serverAsk = vi.hoisted(() => ({ upload: false }));
vi.mock('@/shared/scanReview', async (importOriginal) => ({
  ...(await importOriginal<typeof ScanReview>()),
  useServerTraceWake: () => {},
  useServerTraceUpload: () => serverAsk.upload,
}));

// The GPU server's trace, when a test lets one come.
const server = vi.hoisted(() => ({ sharpen: vi.fn(), allowed: vi.fn(), unasked: vi.fn() }));
vi.mock('@/shared/scanReview/scanFlow', async (importOriginal) => ({
  ...(await importOriginal<typeof ScanFlow>()),
  sharpenOnServer: server.sharpen,
}));
vi.mock('@/shared/scanReview/serverTraceConsent', async (importOriginal) => ({
  ...(await importOriginal<typeof Consent>()),
  serverTraceAllowed: server.allowed,
  serverTraceUnasked: server.unasked,
}));

// The canvas of a test has no file behind it, so the scan for Ask AI comes from here.
const reviewed = vi.hoisted(() => ({ scan: vi.fn() }));
vi.mock('@/shared/scanReview/reviewedScan', () => ({ reviewedScan: reviewed.scan }));

const box = (x0: number, y0: number, x1: number, y1: number): SceneShape => {
  const points = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return { imagePoints: points, outputPoints: points };
};
const SCENE: SceneTrace = {
  shapes: [box(10, 10, 50, 40), box(100, 20, 150, 80)],
  units: 'px',
  card: null,
  grid: null,
  reference: null,
};

function choosePhoto(type = 'image/jpeg') {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(['x'], 'tools.jpg', { type });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  fireEvent.change(input);
}

function click(el: Element, x: number, y: number) {
  fireEvent.pointerDown(el, { clientX: x, clientY: y, button: 0, pointerId: 1 });
  fireEvent.pointerUp(el, { clientX: x, clientY: y, button: 0, pointerId: 1 });
}

/** Never reports a size, so the canvas stays unfitted. */
class SilentObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

describe('TraceView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Unmeasured, the photo sits unscaled at the corner: a client point is a photo pixel.
    vi.stubGlobal('ResizeObserver', SilentObserver);
    URL.createObjectURL = vi.fn(() => 'blob:photo');
    URL.revokeObjectURL = vi.fn();
    mockDecode.mockResolvedValue({});
    mockTrace.mockReturnValue(ok(SCENE));
    serverAsk.upload = false;
    server.allowed.mockResolvedValue(false);
    server.unasked.mockResolvedValue(false);
    useServerTrace.getState().setAnswer(null);
    server.sharpen.mockResolvedValue(null);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('traces a photo at once, then offers the server to a reader with no answer', async () => {
    server.unasked.mockResolvedValue(true);
    // The gate reads the answer the offer keeps.
    server.allowed.mockImplementation(() =>
      Promise.resolve(useServerTrace.getState().answer === 'allowed')
    );
    render(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} />);
    choosePhoto();

    const always = await screen.findByRole('button', { name: 'scan.serverTrace.ask.always' });
    expect(mockTrace).toHaveBeenCalled();
    expect(server.sharpen).not.toHaveBeenCalled();

    fireEvent.click(always);
    expect(useServerTrace.getState().answer).toBe('allowed');
    await waitFor(() => expect(server.sharpen).toHaveBeenCalledTimes(1));
  });

  it("starts each new photo on the server's side, whatever side the last one kept", async () => {
    let photos = 0;
    URL.createObjectURL = vi.fn(() => `blob:photo-${++photos}`);
    server.allowed.mockResolvedValue(true);
    server.sharpen.mockResolvedValue({ ...SCENE, shapes: [box(12, 12, 48, 38)] });
    render(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} />);
    const side = (name: 'device' | 'server') =>
      screen.getByRole('radio', { name: `scan.serverTrace.side.${name}` });

    choosePhoto();
    await waitFor(() => expect(side('server')).toBeChecked());
    fireEvent.click(side('device'));
    expect(side('device')).toBeChecked();

    choosePhoto();
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(side('server')).toBeChecked());
  });

  it('says where the photo goes', () => {
    const { unmount } = render(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} />);
    expect(screen.getByText('binDesigner.cutouts.traceView.privacy')).toBeInTheDocument();
    unmount();

    serverAsk.upload = true;
    render(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} />);
    expect(screen.getByText('scan.capture.privacyServer')).toBeInTheDocument();
  });

  describe('with a way to Ask AI', () => {
    const ask = vi.fn();
    const askAi = () => screen.queryByRole('button', { name: 'scan.askAi.label' });
    beforeEach(() => useAskAiEntry.setState({ ask }));
    afterEach(() => useAskAiEntry.setState({ ask: null }));

    const add = () => screen.getByText('binDesigner.cutouts.traceView.addMany');
    const exportMenu = () => screen.getByText('scan.export.button.export');
    const setRuler = () => {
      fireEvent.click(screen.getByText('binDesigner.cutouts.traceView.scale.drawRuler'));
      const canvas = screen.getByRole('application');
      click(canvas, 0, 50);
      click(canvas, 100, 50);
      fireEvent.change(screen.getByLabelText('binDesigner.cutouts.traceView.ruler.length'), {
        target: { value: '50' },
      });
      fireEvent.click(screen.getByText('binDesigner.cutouts.traceView.apply'));
    };

    it('takes the tools on screen to Ask AI, and tells the host', async () => {
      mockTrace.mockReturnValue(ok({ ...SCENE, units: 'mm' }));
      const scan = { file: new Blob(['photo']), scene: SCENE, width: W, height: H };
      reviewed.scan.mockReturnValue(scan);
      const onAskedAi = vi.fn();
      render(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} onAskedAi={onAskedAi} />);
      expect(askAi()).toBeDisabled();

      choosePhoto();
      await waitFor(() => expect(askAi()).toBeEnabled());
      fireEvent.click(askAi() as HTMLElement);

      const [canvas, scene, shapes] = reviewed.scan.mock.calls[0] as [unknown, SceneTrace, unknown];
      expect(canvas).toBe(await mockDecode.mock.results[0].value);
      expect(scene.units).toBe('mm');
      expect(shapes).toHaveLength(2);
      expect(ask).toHaveBeenCalledWith({ way: 'scan', text: 'scan.askAi.question', scan });
      expect(onAskedAi).toHaveBeenCalledTimes(1);
    });

    it('waits for a scale with Add, under the one note, and turns off again with it', async () => {
      render(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} onAskedAi={vi.fn()} />);
      choosePhoto();
      await screen.findAllByText('scan.review.toolLabel');

      expect(screen.getAllByText('binDesigner.cutouts.traceView.needsScale')[0]).toBeVisible();
      for (const button of [add(), askAi(), exportMenu()]) {
        expect(button).toBeDisabled();
        expect(button).toHaveAccessibleDescription('binDesigner.cutouts.traceView.needsScale');
      }
      fireEvent.click(askAi() as HTMLElement);
      expect(ask).not.toHaveBeenCalled();

      setRuler();
      await waitFor(() => expect(add()).toBeEnabled());
      expect(askAi()).toBeEnabled();
      expect(askAi()).not.toHaveAccessibleDescription(/needsScale/);
      expect(screen.queryByText('binDesigner.cutouts.traceView.needsScale')).toBeNull();

      fireEvent.click(screen.getByText('binDesigner.cutouts.traceView.scale.clear'));
      await waitFor(() => expect(add()).toBeDisabled());
      expect(askAi()).toBeDisabled();
    });

    it('holds Ask AI back while the reader marks the photo', async () => {
      mockTrace.mockReturnValue(ok({ ...SCENE, units: 'mm' }));
      render(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} onAskedAi={vi.fn()} />);
      choosePhoto();
      await waitFor(() => expect(askAi()).toBeEnabled());

      fireEvent.click(screen.getByText('binDesigner.cutouts.traceView.scale.drawRuler'));

      expect(askAi()).toBeDisabled();
    });

    it('shows no Ask AI in a host that does not take the scan there', async () => {
      render(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} />);
      choosePhoto();
      await screen.findAllByText('scan.review.toolLabel');

      expect(askAi()).toBeNull();
    });
  });

  it('starts from a drop zone and holds Add back', () => {
    render(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} />);
    expect(screen.getByText('binDesigner.cutouts.traceView.drop.title')).toBeInTheDocument();
    expect(screen.getByText('binDesigner.cutouts.scanImport.add')).toBeDisabled();
  });

  it('opens on a photo dropped or pasted on the editor, loading it once', async () => {
    const photo = new File(['x'], 'tools.jpg', { type: 'image/jpeg' });
    const { rerender } = render(
      <TraceView open onClose={vi.fn()} onTraced={vi.fn()} initialPhoto={photo} />
    );
    await screen.findAllByText('scan.review.toolLabel');
    rerender(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} initialPhoto={photo} />);
    expect(mockDecode).toHaveBeenCalledTimes(1);
  });

  it('traces a photo, takes a ruler and adds the tools as a millimetre SVG', async () => {
    const onTraced = vi.fn();
    const onClose = vi.fn();
    render(<TraceView open onClose={onClose} onTraced={onTraced} />);
    choosePhoto();

    await screen.findAllByText('scan.review.toolLabel');
    expect(screen.getAllByText('binDesigner.cutouts.traceView.needsScale')[0]).toBeVisible();
    const add = () => screen.getByText('binDesigner.cutouts.traceView.addMany');
    expect(add()).toBeDisabled();

    fireEvent.click(screen.getByText('binDesigner.cutouts.traceView.scale.drawRuler'));
    const canvas = screen.getByRole('application');
    click(canvas, 0, 50);
    click(canvas, 100, 50);
    fireEvent.change(screen.getByLabelText('binDesigner.cutouts.traceView.ruler.length'), {
      target: { value: '50' },
    });
    fireEvent.click(screen.getByText('binDesigner.cutouts.traceView.apply'));

    await waitFor(() => expect(add()).toBeEnabled());
    fireEvent.click(add());

    const [svg] = onTraced.mock.calls[0] as [string];
    expect(svg).toContain('data-scan-units="mm"');
    expect(svg.match(/<path /g)).toHaveLength(2);
    // 140 px across at 2 px to the millimetre.
    expect(svg).toContain('viewBox="0 0 70 35"');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('sizes the photo from a tool’s length set in the list', async () => {
    const onTraced = vi.fn();
    render(<TraceView open onClose={vi.fn()} onTraced={onTraced} />);
    choosePhoto();
    await screen.findAllByText('scan.review.toolLabel');
    const add = () => screen.getByText('binDesigner.cutouts.traceView.addMany');
    expect(add()).toBeDisabled();

    // Tool 1 is the 40 × 30 px one.
    fireEvent.click(screen.getAllByLabelText('scan.review.setLengthTool')[0]);
    fireEvent.change(screen.getByLabelText('scan.review.lengthLabel'), {
      target: { value: '120' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'scan.review.lengthApply' }));

    expect(await screen.findByText('scan.toolLengthMeasured')).toBeInTheDocument();
    await waitFor(() => expect(add()).toBeEnabled());
    fireEvent.click(add());
    const [svg] = onTraced.mock.calls[0] as [string];
    // 40 px is 120 mm, so tool 1 lands 120 mm long and both tools span 420 × 210 mm.
    expect(svg).toContain('viewBox="0 0 420 210"');
    expect(svg).toContain('<path d="M0 0 L120 0 L120 90 L0 90 Z"/>');
  });

  it('leaves a marking mode when a tool length sets the scale, so the tools can be added', async () => {
    render(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} />);
    choosePhoto();
    await screen.findAllByText('scan.review.toolLabel');
    fireEvent.click(screen.getByText('binDesigner.cutouts.traceView.scale.drawRuler'));

    fireEvent.click(screen.getAllByLabelText('scan.review.setLengthTool')[0]);
    fireEvent.change(screen.getByLabelText('scan.review.lengthLabel'), {
      target: { value: '120' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'scan.review.lengthApply' }));

    await waitFor(() =>
      expect(screen.getByText('binDesigner.cutouts.traceView.addMany')).toBeEnabled()
    );
    expect(screen.queryByLabelText('binDesigner.cutouts.traceView.ruler.length')).toBeNull();
  });

  it('offers to clean up the outlines once the photo has a scale', async () => {
    render(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} />);
    choosePhoto();
    await screen.findAllByText('scan.review.toolLabel');
    expect(screen.queryByText('binDesigner.cutouts.traceView.cleanup.heading')).toBeNull();

    fireEvent.click(screen.getByText('binDesigner.cutouts.traceView.scale.drawRuler'));
    const canvas = screen.getByRole('application');
    click(canvas, 0, 50);
    click(canvas, 100, 50);
    fireEvent.change(screen.getByLabelText('binDesigner.cutouts.traceView.ruler.length'), {
      target: { value: '50' },
    });
    fireEvent.click(screen.getByText('binDesigner.cutouts.traceView.apply'));

    expect(
      await screen.findByText('binDesigner.cutouts.traceView.cleanup.heading')
    ).toBeInTheDocument();
    // Two tools: one mirror setting would not suit both.
    expect(screen.getByText('binDesigner.cutouts.traceView.cleanup.hint')).toBeInTheDocument();
    expect(screen.queryByText('binDesigner.cutouts.outline.mirror')).toBeNull();
  });

  it('leaves a marking mode on Escape without closing', async () => {
    const onClose = vi.fn();
    render(<TraceView open onClose={onClose} onTraced={vi.fn()} />);
    choosePhoto();
    await screen.findAllByText('scan.review.toolLabel');

    fireEvent.click(screen.getByText('binDesigner.cutouts.traceView.scale.markPaper'));
    expect(screen.getByText('binDesigner.cutouts.traceView.paper.hint')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.queryByText('binDesigner.cutouts.traceView.paper.hint')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('lets an open info dot take the Escape, keeping the marking mode', async () => {
    render(
      <>
        <TraceView open onClose={vi.fn()} onTraced={vi.fn()} />
        <InfoDot aria-label="About keep holes">Leaves plastic inside a ring.</InfoDot>
      </>
    );
    choosePhoto();
    await screen.findAllByText('scan.review.toolLabel');
    fireEvent.click(screen.getByText('binDesigner.cutouts.traceView.scale.markPaper'));

    const dot = screen.getByRole('button', { name: 'About keep holes' });
    fireEvent.click(dot);
    expect(screen.getByText('Leaves plastic inside a ring.')).toBeInTheDocument();
    fireEvent.keyDown(dot, { key: 'Escape' });

    expect(screen.queryByText('Leaves plastic inside a ring.')).toBeNull();
    expect(screen.getByText('binDesigner.cutouts.traceView.paper.hint')).toBeInTheDocument();
  });

  it('takes a dropped photo, and nothing that is not one', async () => {
    render(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} />);
    const zone = screen.getByText('binDesigner.cutouts.traceView.drop.title').closest('div')
      ?.parentElement as HTMLElement;

    fireEvent.drop(zone, {
      dataTransfer: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] },
    });
    expect(mockDecode).not.toHaveBeenCalled();

    fireEvent.drop(zone, {
      dataTransfer: { files: [new File(['x'], 'a.png', { type: 'image/png' })] },
    });
    await screen.findAllByText('scan.review.toolLabel');
  });

  it('says so when a photo cannot be read', async () => {
    mockDecode.mockRejectedValue(new Error('bad'));
    render(<TraceView open onClose={vi.fn()} onTraced={vi.fn()} />);
    choosePhoto();
    expect(await screen.findByRole('alert')).toHaveTextContent('scan.error.decode');
  });
});
