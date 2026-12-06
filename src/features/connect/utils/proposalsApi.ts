import type { StoredProposal } from '@/agent/contract/proposals';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { apiFetch } from '@/core/sync/apiFetch';

export type ProposalsError = 'failed';

export async function readProposals(): Promise<Result<StoredProposal[], ProposalsError>> {
  try {
    const res = await apiFetch('/api/oauth/proposals');
    if (!res.ok) return err('failed');
    const body = (await res.json()) as { proposals?: unknown };
    if (!Array.isArray(body.proposals)) return err('failed');
    // On first use, so the contract stays out of the chunk that holds the settings.
    const { storedProposal } = await import('@/agent/contract/proposals');
    // One record that this build cannot read does not hide the others.
    return ok(
      body.proposals.flatMap((one) => {
        const parsed = storedProposal.safeParse(one);
        return parsed.success ? [parsed.data] : [];
      })
    );
  } catch {
    return err('failed');
  }
}

export async function decideProposal(
  id: string,
  status: 'applied' | 'declined'
): Promise<Result<null, ProposalsError>> {
  try {
    const res = await apiFetch('/api/oauth/proposals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status }),
    });
    // 404: another tab or device decided it, so it waits no more.
    return res.ok || res.status === 404 ? ok(null) : err('failed');
  } catch {
    return err('failed');
  }
}
