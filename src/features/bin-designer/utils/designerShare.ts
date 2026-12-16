import { ok, err, type Result } from '@/core/result';
import type { BinParams } from '@/features/bin-designer/types';

/** Shape of the JSON returned by GET /api/share/:id */
interface FetchShareApiResponse {
  readonly code?: string;
  readonly error?: string;
  readonly layout?: {
    readonly type?: string;
    readonly params?: BinParams;
  };
}

/** Error from designer share operations */
export interface DesignerShareError {
  readonly code: string;
  readonly message: string;
}

/**
 * Retrieve the designer's bin parameters stored under a share ID.
 *
 * @param id - The share identifier to retrieve
 * @returns `ok` with the retrieved `BinParams` on success; `err` with a `DesignerShareError` on failure.
 * Error codes returned can include:
 * - `NOT_FOUND`: no share found for the given id
 * - `WRONG_TYPE`: the share exists but is not a designer payload
 * - `INVALID_DATA`: the share payload is missing required parameters
 * - `NETWORK_ERROR`: a network or fetch failure occurred
 */
export async function fetchDesignerShare(
  id: string
): Promise<Result<BinParams, DesignerShareError>> {
  try {
    const response = await fetch(`/api/share/${id}`);
    const data = (await response.json()) as FetchShareApiResponse;

    if (!response.ok) {
      return err({
        code: data.code ?? 'NOT_FOUND',
        message: data.error ?? 'Share not found',
      });
    }

    // Validate it's a designer share
    const layout = data.layout;
    if (!layout || layout.type !== 'designer') {
      return err({
        code: 'WRONG_TYPE',
        message: 'This share is not a bin design',
      });
    }

    if (!layout.params) {
      return err({
        code: 'INVALID_DATA',
        message: 'Share data is corrupted',
      });
    }

    return ok(layout.params);
  } catch {
    return err({
      code: 'NETWORK_ERROR',
      message: 'Network error. Check your connection.',
    });
  }
}
