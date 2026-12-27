import { describe, it, expect } from 'vitest';
import type { ChainableCommander } from 'ioredis';
import { execPipeline } from './redisPipeline.js';

type ExecResult = Awaited<ReturnType<ChainableCommander['exec']>>;

const pipelineWith = (result: ExecResult): ChainableCommander =>
  ({ exec: async () => result }) as unknown as ChainableCommander;

describe('execPipeline', () => {
  it('returns the value of each command in order', async () => {
    const pipeline = pipelineWith([
      [null, 1],
      [null, null],
      [null, { likes: '7' }],
    ]);
    expect(await execPipeline(pipeline, 'Test write failed')).toEqual([1, null, { likes: '7' }]);
  });

  it('returns an empty list for a pipeline with no commands', async () => {
    expect(await execPipeline(pipelineWith([]), 'Test write failed')).toEqual([]);
  });

  it('throws with the context when exec returns null', async () => {
    await expect(execPipeline(pipelineWith(null), 'Test write failed')).rejects.toThrow(
      'Test write failed: redis connection lost'
    );
  });

  it('throws with the context and the cause when one command fails', async () => {
    const refused = new Error('OOM command not allowed');
    const pipeline = pipelineWith([
      [null, 1],
      [refused, undefined],
      [null, 1],
    ]);
    await expect(execPipeline(pipeline, 'Test write failed')).rejects.toMatchObject({
      message: 'Test write failed: OOM command not allowed',
      cause: refused,
    });
  });
});
