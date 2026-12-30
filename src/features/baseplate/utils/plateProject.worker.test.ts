// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import type { Result, ValidationError } from '@/core/result';
import { buildSTLBufferFromIndexed } from '@/shared/generation/export';
import type { ProjectFileResult } from '@/shared/generation/buildProjectFile';
import type { PlateProjectRequest } from '@/features/baseplate/utils/plateProject';

afterEach(() => vi.unstubAllGlobals());

type Answer = Result<ProjectFileResult, ValidationError> | null;

it('hands over the project, or the reason why there is none', async () => {
  const answers: Answer[] = [];
  const worker = Object.assign(new EventTarget(), {
    postMessage(answer: Answer, options: StructuredSerializeOptions): void {
      answers.push(structuredClone(answer, options));
    },
  });
  vi.stubGlobal('self', worker);
  await import('./plateProject.worker');

  const send = (stl: ArrayBuffer): void => {
    const data: PlateProjectRequest = {
      name: 'plate',
      parts: [{ name: 'A1', stl, copies: 2 }],
      bedWidthMm: 256,
      bedDepthMm: 256,
      printSettings: { layerHeightMm: 0.2, infillPercent: 15 },
    };
    worker.dispatchEvent(new MessageEvent('message', { data }));
  };
  const triangle = new Float32Array([0, 0, 0, 40, 0, 0, 0, 40, 0]);
  send(buildSTLBufferFromIndexed(triangle, new Float32Array(9), new Uint32Array([0, 1, 2])));
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  send(new ArrayBuffer(4));
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  expect(answers[0]).toMatchObject({
    ok: true,
    value: { partCount: 2, plateCount: 1, oversizeNames: [] },
  });
  expect(answers[0]?.ok === true && answers[0].value.data.byteLength).toBeGreaterThan(0);
  expect(answers[1]).toMatchObject({ ok: false, error: { kind: 'ValidationError' } });
});
