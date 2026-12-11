import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { carriesBinParams, mapBinParams } from './binParamsMessages';
import type { GenerateMessage, WorkerMessage } from './types';

function generate(params: BinParams): GenerateMessage {
  return { type: 'GENERATE', payload: { params, requestId: 'r1' } };
}

describe('mapBinParams', () => {
  it('applies the change to the params of a bin request', () => {
    const taller: BinParams = { ...DEFAULT_BIN_PARAMS, height: 9 };
    const mapped = mapBinParams(generate(DEFAULT_BIN_PARAMS), () => taller);
    expect(carriesBinParams(mapped) && mapped.payload.params).toBe(taller);
    expect(carriesBinParams(mapped) && mapped.payload.requestId).toBe('r1');
  });

  it('returns the message itself when the params do not change', () => {
    const message = generate(DEFAULT_BIN_PARAMS);
    expect(mapBinParams(message, (p) => p)).toBe(message);
  });

  it('leaves a message without bin params alone', () => {
    const message: WorkerMessage = { type: 'DROP_MESH', hash: 'abc' };
    expect(mapBinParams(message, () => ({ ...DEFAULT_BIN_PARAMS, height: 9 }))).toBe(message);
  });
});
