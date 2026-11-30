import type { AskPhoto } from '@/agent/client/session';
import { downscalePhoto } from '@/shared/photo';

// String.fromCharCode takes the bytes as arguments, and an engine caps how many.
const CHUNK = 0x8000;

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(at, at + CHUNK));
  }
  return btoa(binary);
}

/** A picked or pasted file, scaled and stripped of its metadata on this device, or why it cannot go. */
export async function readyPhoto(file: Blob): Promise<AskPhoto | 'unreadable' | 'tooLarge'> {
  if (!file.type.startsWith('image/')) return 'unreadable';
  const result = await downscalePhoto(file);
  if (!result.ok) return result.error.code === 'TOO_LARGE' ? 'tooLarge' : 'unreadable';
  const { bytes, width, height } = result.value;
  return { data: toBase64(bytes), width, height };
}
