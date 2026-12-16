import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appliedBuild } from '@/agent/contract/designScreen';
import type { AppliedBuild } from '@/agent/contract/designScreen';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import type { GenerationResult } from '@/features/bin-designer/types/generation';
import { hostBuilds } from '@/features/bin-designer/utils/buildHost';
import { resetAllStores } from '@/test/testUtils';
import { markOpening, markWritten, waitForAppliedBuild } from './appliedBuild';

const live = new AbortController().signal;
let unhost: () => void = () => undefined;

const mesh = (over: Partial<GenerationResult> = {}): GenerationResult => ({
  vertices: null,
  normals: null,
  indices: null,
  edgeVertices: null,
  error: null,
  timingMs: 0,
  ...over,
});

/** The designer starts a build of epoch 5, as a write does. */
function building(over: Partial<DesignerState> = {}): void {
  const { generation } = useDesignerStore.getState();
  useDesignerStore.setState({
    ...over,
    wasmStatus: 'ready',
    generation: { ...generation, status: 'generating', epoch: 5, builtEpoch: 4 },
  });
}

function lands(status: 'complete' | 'error', result: GenerationResult = mesh()): void {
  const { generation } = useDesignerStore.getState();
  useDesignerStore.setState({
    generation: { ...generation, status, builtEpoch: generation.epoch, mesh: result },
  });
}

const ended = (state: AppliedBuild['state']): AppliedBuild => ({
  state,
  failure: null,
  warnings: [],
  moreWarnings: 0,
});

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState({ currentDesignId: 'open', itemKind: 'bin' });
  unhost = hostBuilds();
});

afterEach(() => {
  unhost();
});

describe('the build after a design Apply', () => {
  it('gives the warnings of the build of the written settings once it lands', async () => {
    building();
    markWritten('c');
    const wait = waitForAppliedBuild('c', live);
    lands('complete', mesh({ labelTextOverflow: [{ scope: 'compartment', index: 2 }] }));
    const build = await wait;
    expect(build).toMatchObject({
      state: 'built',
      failure: null,
      warnings: [{ code: 'captionDropped', scope: 'compartment', index: 2, host: 'tab' }],
      moreWarnings: 0,
    });
    expect(appliedBuild.safeParse(build).success).toBe(true);
  });

  it('names a pocket that the build leaves out until its model file arrives', async () => {
    const { params } = useDesignerStore.getState();
    building({ params: { ...params, base: { ...params.base, solid: true } } });
    markWritten('c');
    const wait = waitForAppliedBuild('c', live);
    lands('complete', mesh({ pendingCutouts: ['m1'] }));
    const build = await wait;
    expect(build).toMatchObject({
      state: 'built',
      warnings: [{ code: 'meshFilesPending', ids: ['m1'], total: 1 }],
    });
    expect(appliedBuild.safeParse(build).success).toBe(true);
  });

  it('gives the message of a failed build', async () => {
    building();
    markWritten('c');
    const wait = waitForAppliedBuild('c', live);
    lands('error', mesh({ error: 'Wall cut failed' }));
    await expect(wait).resolves.toEqual({
      state: 'failed',
      failure: { message: 'Wall cut failed', engine: false },
      warnings: [],
      moreWarnings: 0,
    });
  });

  it('ends at once with a build that already landed', async () => {
    lands('complete');
    markWritten('c');
    await expect(waitForAppliedBuild('c', live)).resolves.toEqual(ended('built'));
  });

  it('reads an edit, an Undo or another design before the build as changed', async () => {
    building();
    markWritten('c');
    const wait = waitForAppliedBuild('c', live);
    const { params } = useDesignerStore.getState();
    useDesignerStore.setState({ params: { ...params, height: params.height + 1 } });
    lands('complete');
    await expect(wait).resolves.toEqual(ended('changed'));

    building();
    markWritten('d');
    const other = waitForAppliedBuild('d', live);
    useDesignerStore.setState({ currentDesignId: 'other' });
    await expect(other).resolves.toEqual(ended('changed'));
  });

  it('keeps a build that ended before the wait started, also after a later edit', async () => {
    building();
    markWritten('c');
    lands('complete', mesh({ labelTextOverflow: [{ scope: 'compartment', index: 0 }] }));
    const { params } = useDesignerStore.getState();
    useDesignerStore.setState({ params: { ...params, height: params.height + 1 } });
    await expect(waitForAppliedBuild('c', live)).resolves.toMatchObject({
      state: 'built',
      warnings: [{ code: 'captionDropped', index: 0 }],
    });
  });

  it('reads the first save of an unsaved design as the same design', async () => {
    building({ currentDesignId: null });
    markWritten('c');
    const wait = waitForAppliedBuild('c', live);
    useDesignerStore.setState({ currentDesignId: 'saved' });
    lands('complete');
    await expect(wait).resolves.toEqual(ended('built'));
  });

  it('reads a build past the limit as still building', async () => {
    building();
    markWritten('c');
    await expect(waitForAppliedBuild('c', live, 20)).resolves.toEqual(ended('building'));
  });

  it('ends without a result when the reader stops the answer or the designer unmounts', async () => {
    building();
    markWritten('c');
    const stop = new AbortController();
    const stopped = waitForAppliedBuild('c', stop.signal);
    stop.abort();
    await expect(stopped).resolves.toEqual(ended('unknown'));

    markWritten('d');
    const left = waitForAppliedBuild('d', live);
    unhost();
    await expect(left).resolves.toEqual(ended('unknown'));
    // No designer, so no build would land.
    markWritten('e');
    await expect(waitForAppliedBuild('e', live)).resolves.toEqual(ended('unknown'));
  });

  it('waits for nothing after an Apply that wrote nothing, and only once for each Apply', async () => {
    await expect(waitForAppliedBuild('none', live)).resolves.toBeUndefined();
    lands('complete');
    markWritten('c');
    await waitForAppliedBuild('c', live);
    await expect(waitForAppliedBuild('c', live)).resolves.toBeUndefined();
  });
});

describe('the build after a new design', () => {
  it('waits for the new design to open, then for its build', async () => {
    lands('complete');
    markOpening('c', 'made');
    const wait = waitForAppliedBuild('c', live);
    const { designSession, params } = useDesignerStore.getState();
    building({ currentDesignId: 'made', designSession: designSession + 1, params: { ...params } });
    lands('error', mesh({ error: 'No room' }));
    await expect(wait).resolves.toMatchObject({ state: 'failed', failure: { message: 'No room' } });
  });

  it('reads another design that opens first as changed, and a design that never opens as unopened', async () => {
    markOpening('c', 'made');
    const wait = waitForAppliedBuild('c', live);
    const { designSession } = useDesignerStore.getState();
    building({ currentDesignId: 'other', designSession: designSession + 1 });
    await expect(wait).resolves.toEqual(ended('changed'));

    markOpening('d', 'made');
    await expect(waitForAppliedBuild('d', live, 20)).resolves.toEqual(ended('unopened'));
  });

  it('watches from the mark, so an open and an edit before the wait starts read as changed', async () => {
    markOpening('c', 'made');
    const { designSession, params } = useDesignerStore.getState();
    building({ currentDesignId: 'made', designSession: designSession + 1, params: { ...params } });
    building({ params: { ...params, height: params.height + 1 } });
    lands('complete');
    await expect(waitForAppliedBuild('c', live)).resolves.toEqual(ended('changed'));

    markOpening('d', 'other');
    building({ currentDesignId: 'third', designSession: designSession + 2 });
    await expect(waitForAppliedBuild('d', live)).resolves.toEqual(ended('changed'));
  });

  it('gives the build of a new design that opened before the wait started', async () => {
    markOpening('c', 'made');
    const { designSession, params } = useDesignerStore.getState();
    building({ currentDesignId: 'made', designSession: designSession + 1, params: { ...params } });
    const wait = waitForAppliedBuild('c', live);
    lands('complete');
    await expect(wait).resolves.toEqual(ended('built'));
  });
});
