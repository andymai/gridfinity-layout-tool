import { BoxGeometry } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { SnowField } from './snowField';

const bin = (): Float32Array =>
  new BoxGeometry(40, 40, 10).toNonIndexed().translate(0, 0, 5).attributes.position
    .array as Float32Array;

afterEach(() => {
  vi.unstubAllGlobals();
});

it('hands over all the arrays of a field, and says when there is none', async () => {
  const answers: (SnowField | null)[] = [];
  const left: number[] = [];
  const worker = Object.assign(new EventTarget(), {
    postMessage(field: SnowField | null, options: StructuredSerializeOptions): void {
      // As the browser does, this throws for a buffer that is listed twice.
      answers.push(structuredClone(field, options));
      for (const { heights, ...drawn } of field?.layers ?? []) {
        const arrays = [...Object.values(drawn), ...Object.values(heights ?? {})];
        left.push(...arrays.filter(ArrayBuffer.isView).map(({ byteLength }) => byteLength));
      }
    },
  });
  vi.stubGlobal('self', worker);
  await import('./snowField.worker');
  worker.dispatchEvent(new MessageEvent('message', { data: bin() }));
  worker.dispatchEvent(new MessageEvent('message', { data: new Float32Array(0) }));
  expect(answers).toHaveLength(2);
  expect(answers[0]?.layers[0].position.length).toBeGreaterThan(0);
  expect(answers[1]).toBeNull();
  expect(Math.max(...left)).toBe(0);
});
