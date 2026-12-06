import { useEffect, useState } from 'react';
import type { StoredProposal } from '@/agent/contract/proposals';
import { isOk } from '@/core/result';
import { useToastStore } from '@/core/store';
import { Button } from '@/design-system';
import { useFormatting, useTranslation } from '@/i18n';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import { decideProposal, readProposals } from '../../utils/proposalsApi';

const summaryOf = (proposal: StoredProposal): string =>
  proposal.kind === 'layout' ? proposal.changeSet.summary : proposal.summary;

const changesOf = (proposal: StoredProposal): number =>
  proposal.kind === 'layout'
    ? proposal.changeSet.ops.length
    : proposal.set.length + proposal.pockets.length;

export function AssistantProposals() {
  const t = useTranslation();
  const { formatDate } = useFormatting();
  const addToast = useToastStore((s) => s.addToast);
  const [proposals, setProposals] = useState<readonly StoredProposal[]>([]);
  const [deciding, setDeciding] = useState<string | null>(null);

  useEffect(() => {
    let open = true;
    void readProposals().then((result) => {
      if (open && isOk(result)) {
        setProposals(result.value.filter((one) => one.status === 'pending'));
      }
    });
    return () => {
      open = false;
    };
  }, []);

  const review = (proposal: StoredProposal) => {
    // The changes are in place by then, so a failed record only leaves the proposal on the list.
    const onApplied = (): void => void decideProposal(proposal.id, 'applied');
    useProposalReviewStore.getState().startReview(
      proposal.kind === 'layout'
        ? { kind: 'layout', changeSet: proposal.changeSet, onApplied }
        : {
            kind: 'design',
            designId: proposal.designId,
            name: proposal.name,
            summary: proposal.summary,
            set: proposal.set,
            pockets: proposal.pockets,
            onApplied,
          }
    );
  };

  const decline = async (proposal: StoredProposal) => {
    setDeciding(proposal.id);
    const result = await decideProposal(proposal.id, 'declined');
    setDeciding(null);
    if (isOk(result)) setProposals((list) => list.filter((one) => one.id !== proposal.id));
    else addToast({ message: t('connect.proposals.declineError'), type: 'error' });
  };

  if (proposals.length === 0) return null;
  return (
    <section>
      <h3 className="text-base font-semibold text-content mb-3">
        {t('connect.proposals.heading')}
      </h3>
      <p className="text-xs text-content-tertiary mb-3">{t('connect.proposals.description')}</p>
      <ul className="space-y-2">
        {proposals.map((proposal) => (
          <li
            key={proposal.id}
            className="rounded-md border border-stroke-subtle p-4 flex items-start justify-between gap-3"
          >
            <div className="min-w-0 space-y-1">
              <div className="text-sm text-content font-medium break-words">
                {t(
                  proposal.kind === 'layout'
                    ? 'connect.proposals.layout'
                    : 'connect.proposals.design',
                  { name: proposal.name }
                )}
              </div>
              <div className="text-xs text-content-secondary break-words">
                {summaryOf(proposal)}
              </div>
              <div className="text-xs text-content-tertiary">
                {t('connect.proposals.meta', {
                  count: changesOf(proposal),
                  date: formatDate(proposal.createdAt, { dateStyle: 'medium' }),
                })}
              </div>
            </div>
            <div className="flex shrink-0 gap-1">
              <Button
                variant="secondary"
                className="whitespace-nowrap"
                disabled={deciding !== null}
                onClick={() => review(proposal)}
                aria-label={t('connect.proposals.reviewLabel', { name: proposal.name })}
              >
                {t('connect.proposals.review')}
              </Button>
              <Button
                variant="ghost"
                className="whitespace-nowrap"
                disabled={deciding !== null}
                onClick={() => void decline(proposal)}
                aria-label={t('connect.proposals.declineLabel', { name: proposal.name })}
              >
                {t('connect.proposals.decline')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
