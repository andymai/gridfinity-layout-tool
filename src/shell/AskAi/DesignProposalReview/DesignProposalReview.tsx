import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { PreparedCall } from '@/agent/client/session';
import { PROPOSE_DESIGN_CHANGES } from '@/agent/contract/designChanges';
import { isOk } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { AskAiDesignProposalCard } from '@/features/ask-ai/components/AskAiDesignProposalCard';
import { listDesigns, useDesignerStore } from '@/features/bin-designer';
import { useTranslation } from '@/i18n';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import type { DesignProposalReview as Review } from '@/shared/changes/proposalReview';
import { useMutations } from '@/shared/contexts';
import {
  applyDesignCall,
  clearDesignCallPreview,
  prepareDesignCall,
  previewDesignCall,
} from '../adapters/designerChanges';

interface Shown {
  readonly review: Review;
  readonly call: PreparedCall | null;
  readonly missing: boolean;
  readonly refusal: string | null;
}

let reviews = 0;

/**
 * A proposal from an assistant for a bin design, in the bin designer. The
 * changes run on the design as it is now, through the path that a design
 * change from Ask AI takes: the canvas shows them, and Apply writes them as
 * one undo step.
 */
export function DesignProposalReview() {
  const t = useTranslation();
  const mutations = useMutations();
  const addToast = useToastStore((s) => s.addToast);
  const current = useProposalReviewStore((s) => s.review);
  const endReview = useProposalReviewStore((s) => s.endReview);
  const review = current?.kind === 'design' ? current : null;
  const open = useDesignerStore(
    useShallow((s) => ({ id: s.currentDesignId, session: s.designSession, params: s.params }))
  );
  const [shown, setShown] = useState<Shown | null>(null);
  const [busy, setBusy] = useState(false);
  const [callId] = useState(() => `proposal-${++reviews}`);
  const here = review !== null && open.id === review.designId;

  useEffect(() => {
    if (review === null || here) return;
    let live = true;
    void listDesigns().then((designs) => {
      if (!live || !isOk(designs)) return;
      if (designs.value.some((design) => design.id === review.designId)) return;
      setShown({ review, call: null, missing: true, refusal: null });
    });
    return () => {
      live = false;
    };
  }, [review, here]);

  // Ask AI shows its own design change in the same canvas, so one of the two shows at a time:
  // a review closes Ask AI, and Ask AI ends the review when the maker opens it.
  useEffect(() => {
    if (review === null) return;
    useAskAiStore.getState().setOpen(false);
    return useAskAiStore.subscribe((state, before) => {
      if (state.open && !before.open) endReview();
    });
  }, [review, endReview]);

  const left = review !== null && !here && shown?.review === review && shown.call !== null;
  useEffect(() => {
    if (left) endReview();
  }, [left, endReview]);

  useEffect(() => {
    if (review === null || !here) return;
    let live = true;
    const input = {
      summary: review.summary,
      target: 'open',
      set: review.set,
      ...(review.pockets.length > 0 ? { pockets: review.pockets } : {}),
    };
    void prepareDesignCall({ id: callId, name: PROPOSE_DESIGN_CHANGES, input }).then((call) => {
      if (!live || call === null) return;
      setShown({
        review,
        call,
        missing: false,
        refusal: null,
      });
      previewDesignCall(call);
    });
    return () => {
      live = false;
      clearDesignCallPreview();
    };
    // A hand edit changes the settings, and the card then shows the changes on the edited design.
  }, [review, here, open.session, open.params, callId]);

  if (review === null || shown?.review !== review) {
    if (review === null) return null;
    return (
      <AskAiDesignProposalCard
        name={review.name}
        summary={review.summary}
        call={null}
        missing={false}
        refusal={null}
        busy={false}
        onApply={() => undefined}
        onClose={endReview}
      />
    );
  }

  const apply = async (): Promise<void> => {
    if (shown.call === null) return;
    setBusy(true);
    const result = await applyDesignCall(shown.call, mutations).catch(() => null);
    setBusy(false);
    if (result?.outcome === 'applied') {
      addToast(t('askAi.proposal.designApplied'), 'success');
      review.onApplied();
      if (useProposalReviewStore.getState().review === review) endReview();
      return;
    }
    const refusal = result?.outcome === 'refused' ? result.reason : t('askAi.handoff.failed');
    setShown((before) => (before?.review === review ? { ...before, refusal } : before));
  };

  return (
    <AskAiDesignProposalCard
      name={review.name}
      summary={review.summary}
      call={shown.call}
      missing={shown.missing}
      refusal={shown.refusal}
      busy={busy}
      onApply={() => void apply()}
      onClose={endReview}
    />
  );
}
