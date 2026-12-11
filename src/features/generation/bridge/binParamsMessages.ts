import type { BinParams } from '@/shared/types/bin';
import type { WorkerMessage } from './types';

export type BinParamsMessage = Extract<
  WorkerMessage,
  { readonly payload: { readonly params: BinParams } }
>;

const BIN_PARAMS_MESSAGES: Record<BinParamsMessage['type'], true> = {
  GENERATE: true,
  ESTIMATE: true,
  WARM: true,
  GENERATE_SPLIT_PREVIEW: true,
  GENERATE_SPLIT_PREVIEW_RANGE: true,
  EXPORT: true,
  EXPORT_DIVIDERS: true,
  EXPORT_COMBINED: true,
  EXPORT_SPLIT: true,
  EXPORT_SPLIT_RANGE: true,
  EXPORT_FIT_TEST: true,
  EXPORT_DIVIDER_FIT_SAMPLE: true,
};

export function carriesBinParams(message: WorkerMessage): message is BinParamsMessage {
  return message.type in BIN_PARAMS_MESSAGES;
}

/** The message with `fn` applied to its params, or the message itself when `fn` changes nothing. */
export function mapBinParams(
  message: WorkerMessage,
  fn: (params: BinParams) => BinParams
): WorkerMessage {
  if (!carriesBinParams(message)) return message;
  const params = fn(message.payload.params);
  if (params === message.payload.params) return message;
  return { ...message, payload: { ...message.payload, params } } as WorkerMessage;
}
