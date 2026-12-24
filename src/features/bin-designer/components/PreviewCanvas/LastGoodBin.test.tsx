import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import type { GoodBuild } from '@/features/bin-designer/types';
import { resetAllStores } from '@/test/testUtils';
import type {
  CanvasView,
  CanvasViewHandle,
} from '@/features/bin-designer/components/PreviewCanvas/canvasViews';
import { registerCanvasView } from '@/features/bin-designer/components/PreviewCanvas/canvasViews';
import { LastGoodBin } from '@/features/bin-designer/components/PreviewCanvas/LastGoodBin';

const build: GoodBuild = {
  params: { ...DEFAULT_BIN_PARAMS, width: 3 },
  mesh: {
    vertices: new Float32Array(9),
    normals: new Float32Array(9),
    indices: new Uint32Array([0, 1, 2]),
    edgeVertices: new Float32Array(0),
    error: null,
    timingMs: 0,
  },
  isDraft: false,
  session: 4,
};

function Shown() {
  const text = useDisplayedDesigner(
    ({ params, generation }) =>
      `${params.width} wide, ${generation.isDraft ? 'draft' : generation.status}, ${generation.mesh?.indices?.length} corners`
  );
  return <p>{text}</p>;
}

const view = { framedDistance: 7 } as CanvasView;
const write = vi.fn();
const stops: (() => void)[] = [];

beforeEach(() => {
  resetAllStores();
  write.mockClear();
  useDesignerStore.setState({ designSession: 4 });
  stops.push(
    registerCanvasView('live', { write } as Partial<CanvasViewHandle> as CanvasViewHandle),
    registerCanvasView('preview', {
      read: () => view,
    } as Partial<CanvasViewHandle> as CanvasViewHandle)
  );
});
afterEach(() => stops.splice(0).forEach((stop) => stop()));

it('shows the earlier bin with the model it had, and then hands its view to the live canvas', () => {
  const { unmount } = render(
    <LastGoodBin build={build}>
      <Shown />
    </LastGoodBin>
  );
  expect(screen.getByText('3 wide, complete, 3 corners')).toBeInTheDocument();
  expect(write).not.toHaveBeenCalled();
  unmount();
  expect(write).toHaveBeenCalledExactlyOnceWith(view);
});

it('still tells a draft from an exact shape', () => {
  render(
    <LastGoodBin build={{ ...build, isDraft: true }}>
      <Shown />
    </LastGoodBin>
  );
  expect(screen.getByText('3 wide, draft, 3 corners')).toBeInTheDocument();
});

it('leaves the view of another design alone', () => {
  const { unmount } = render(<LastGoodBin build={build}>{null}</LastGoodBin>);
  useDesignerStore.setState({ designSession: 5 });
  unmount();
  expect(write).not.toHaveBeenCalled();
});
