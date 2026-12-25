import { useEffect, useRef } from 'react';
import { answerSegments } from '@/agent/client/render';
import type { ShowMe } from '@/agent/client/render';
import type { PlanView } from '@/agent/contract';
import { cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { AskAiPlanCard } from '../AskAiPlanCard';

export interface AskAiAnswerBodyProps {
  readonly text: string;
  readonly live: boolean;
  /** An answer from the reader's own data may link only to this site. */
  readonly siteLinksOnly: boolean;
  readonly plans: Readonly<Record<string, PlanView>>;
  readonly showMe?: ShowMe;
  readonly onShowMe: (label: string) => void;
  readonly onOpenPlan: (plan: PlanView) => void;
}

// The answer is HTML from render.ts, which escapes all raw HTML but <kbd>.
// These classes style what Markdown makes inside it.
const ANSWER_HTML = cn(
  'text-sm leading-relaxed text-content [&>:first-child]:mt-0 [&>:last-child]:mb-0',
  '[&_p]:my-2 [&_ul]:my-2 [&_ol]:my-2 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5 [&_li]:my-0.5',
  '[&_:is(h1,h2)]:mt-4 [&_:is(h1,h2)]:mb-1 [&_:is(h1,h2)]:text-[15px] [&_:is(h1,h2)]:leading-6 [&_:is(h1,h2)]:font-semibold',
  '[&_:is(h3,h4,h5,h6)]:mt-3.5 [&_:is(h3,h4,h5,h6)]:mb-1 [&_:is(h3,h4,h5,h6)]:font-semibold',
  '[&_a]:text-accent [&_a]:underline [&_a]:underline-offset-2',
  '[&_code]:rounded [&_code]:bg-surface-elevated [&_code]:px-1 [&_code]:text-[0.9em] [&_code]:box-decoration-clone',
  '[&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:border-stroke-subtle [&_pre]:bg-surface [&_pre]:py-2.5 [&_pre]:pr-16 [&_pre]:pl-3 [&_pre]:text-xs [&_pre]:leading-5',
  '[&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-[1em]',
  // Cells wrap so that a table fits the dock with no sideways scroll.
  '[&_table]:my-2.5 [&_table]:w-full [&_table]:border-separate [&_table]:border-spacing-0 [&_table]:overflow-hidden [&_table]:rounded-lg [&_table]:border [&_table]:border-stroke-subtle [&_table]:text-xs [&_table]:leading-5',
  '[&_th]:bg-surface [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold [&_th]:text-content-secondary [&_th]:[overflow-wrap:anywhere]',
  '[&_td]:border-t [&_td]:border-stroke-subtle [&_td]:px-2.5 [&_td]:py-1.5 [&_td]:align-top [&_td]:[overflow-wrap:anywhere]',
  '[&_kbd]:rounded [&_kbd]:border [&_kbd]:border-stroke [&_kbd]:px-1 [&_kbd]:font-mono [&_kbd]:text-[0.85em]',
  '[&_.ui-label]:rounded [&_.ui-label]:bg-surface-elevated [&_.ui-label]:px-1 [&_.ui-label]:font-medium [&_.ui-label]:box-decoration-clone',
  // A label that Show me can jump to is a chip, with the host's arrow after it.
  '[&_.ui-label-show]:inline-flex [&_.ui-label-show]:cursor-pointer [&_.ui-label-show]:items-center [&_.ui-label-show]:gap-1 [&_.ui-label-show]:rounded-md [&_.ui-label-show]:border [&_.ui-label-show]:border-stroke [&_.ui-label-show]:bg-surface-elevated [&_.ui-label-show]:py-px [&_.ui-label-show]:pr-1.5 [&_.ui-label-show]:pl-[7px] [&_.ui-label-show]:align-[1px] [&_.ui-label-show]:text-xs [&_.ui-label-show]:leading-[18px] [&_.ui-label-show]:transition-colors [&_.ui-label-show:hover]:border-stroke-strong [&_.ui-label-show_svg]:text-accent',
  '[&_.code-block]:relative [&_.code-block]:my-2.5',
  '[&_.copy-code]:absolute [&_.copy-code]:top-1.5 [&_.copy-code]:right-1.5 [&_.copy-code]:cursor-pointer [&_.copy-code]:rounded-md [&_.copy-code]:border [&_.copy-code]:border-stroke-subtle [&_.copy-code]:bg-surface-elevated [&_.copy-code]:px-1.5 [&_.copy-code]:py-0.5 [&_.copy-code]:text-[11px] [&_.copy-code]:leading-4 [&_.copy-code]:text-content-secondary [&_.copy-code]:transition-colors [&_.copy-code:hover]:text-content'
);

const COPIED_MS = 2000;

export function AskAiAnswerBody({
  text,
  live,
  siteLinksOnly,
  plans,
  showMe,
  onShowMe,
  onOpenPlan,
}: AskAiAnswerBodyProps) {
  const t = useTranslation();
  const copyLabel = t('askAi.copy');
  const copiedLabel = t('askAi.copied');
  const segments = answerSegments(text, {
    streaming: live,
    // The app has no docs captures; their lines drop out.
    isCapture: () => false,
    isPlan: (handle) => Object.hasOwn(plans, handle),
    siteLinksOnly,
    showMe,
    copyLabel,
  });

  // The buttons and links in the HTML are real buttons and links; one
  // listener on their container handles their clicks.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const onClick = (event: MouseEvent): void => {
      const target = event.target as HTMLElement;
      const chip = target.closest<HTMLElement>('[data-show-me]');
      if (chip?.dataset.showMe) {
        onShowMe(chip.dataset.showMe);
        return;
      }
      const copyCode = target.closest<HTMLButtonElement>('button[data-copy-code]');
      if (copyCode) {
        const code = copyCode.parentElement?.querySelector('code')?.textContent ?? '';
        void navigator.clipboard
          .writeText(code)
          .then(() => {
            copyCode.textContent = copiedLabel;
            window.setTimeout(() => {
              copyCode.textContent = copyLabel;
            }, COPIED_MS);
          })
          .catch(() => undefined);
        return;
      }
      // The docs are a site of their own, so a docs link opens beside the app.
      const docs = target.closest<HTMLAnchorElement>('a[data-docs-link]');
      if (docs) {
        event.preventDefault();
        window.open(docs.getAttribute('href') ?? '/docs', '_blank', 'noopener');
      }
    };
    el.addEventListener('click', onClick);
    return () => el.removeEventListener('click', onClick);
  }, [onShowMe, copyLabel, copiedLabel]);

  return (
    <div ref={body}>
      {segments.map((segment, i) =>
        segment.kind === 'html' ? (
          <div
            key={i}
            className={ANSWER_HTML}
            // render.ts escapes the model's HTML and keeps only safe links.
            dangerouslySetInnerHTML={{ __html: segment.html }}
          />
        ) : segment.kind === 'plan' ? (
          <AskAiPlanCard
            key={`${i}-${segment.handle}`}
            plan={plans[segment.handle]}
            onOpen={onOpenPlan}
          />
        ) : null
      )}
    </div>
  );
}
