import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Conversation } from '@/agent/client/history';
import type { ShowMe } from '@/agent/client/render';
import type { Exchange } from '@/agent/client/session';
import type { CompactEnd } from '@/agent/client/sessionTypes';
import type { AskCommand } from '@/agent/contract';
import type { AskFrom, AskOrigin, StarterId } from '@/agent/contract/askFacts';
import { isWorking, lastSent } from '@/agent/client/session';
import type { PlanView } from '@/agent/contract';
import { isErr } from '@/core/result';
import { useInteractionStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { useSettingsStore } from '@/core/store/settings';
import { Button, cn } from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { trackAskAiCheckClean } from '@/shared/analytics/posthog/events';
import { ASK_AI_QUESTION_MAX } from '@/shared/askAi/questionMax';
import { usePhotoDrop } from '@/shared/hooks/usePhotoDrop';
import type { AskAiAdapter } from '../../adapter';
import { useAskAiChat, useChatBridge } from '../../hooks/useAskAiChat';
import type { OpenTool } from '../../hooks/useAskAiChat';
import { useAttachedPhoto } from '../../hooks/useAttachedPhoto';
import { useChatHistory } from '../../hooks/useChatHistory';
import { useChatScroll } from '../../hooks/useChatScroll';
import { useEffort } from '../../hooks/useEffort';
import { useEffortMenu } from '../../hooks/useEffortMenu';
import { useOpenPlan } from '../../hooks/useOpenPlan';
import { useOutgoingQuestion } from '@/features/ask-ai/hooks/useOutgoingQuestion';
import { useRest } from '../../hooks/useRest';
import { useSupport } from '../../hooks/useSupport';
import { useAnnounced } from '../../hooks/useAnnounced';
import { effortText } from '../../utils/effortText';
import { useAskAiPhoto } from '../../store/askAiPhoto';
import { readsAllowed, useAskAiPrefs } from '@/features/ask-ai/store/askAiPrefs';
import { refreshAskAiStatus, useAskAiStore } from '../../store/askAiStore';
import type { HeldStarter } from '@/features/ask-ai/store/askAiStore';
import { askAiVisit } from '@/features/ask-ai/store/askAiVisit';
import { chatSession, liveExchange, rateExchange } from '../../utils/askAiChat';
import { checkErrorKey, cleanAnswerKey, freshCheck } from '../../utils/askCheck';
import { modeOf, pageFor } from '../../utils/askAiMode';
import type { AskAiMode } from '../../utils/askAiMode';
import { photoLengthIn, withPhotoLength } from '../../utils/photoLength';
import { AskAiAnswer } from '../AskAiAnswer';
import { AskAiComposer } from '../AskAiComposer';
import { AskAiEmpty } from '../AskAiEmpty';
import { AskAiHeader } from '../AskAiHeader';
import { AskAiHelpCard } from '../AskAiHelpCard';
import { AskAiHistoryMenu } from '../AskAiHistoryMenu';
import { AskAiPhotoConsent } from '../AskAiPhotoConsent';
import { AskAiReadConsent } from '@/features/ask-ai/components/AskAiReadConsent';
import type { ReadScope } from '@/features/ask-ai/components/AskAiReadConsent';
import { needsRead } from '@/features/ask-ai/utils/starters';
import { AskAiRest } from '../AskAiRest';
import { ASK_AI_COMMANDS, menuCommands, parseCommand } from '../../commands/commands';

export interface AskAiPanelProps {
  /** docked: a column beside the tool, as wide as its frame. overlay and sheet are modal. */
  readonly variant: 'docked' | 'overlay' | 'sheet';
  /** The tool on screen: each question names it, and the starters fit it. */
  readonly mode: AskAiMode;
  readonly onClose: () => void;
  /**
   * The control that a label names, as a jump that shows it, or null when
   * the app has no place to show it from here.
   */
  readonly findControl?: (label: string) => (() => void) | null;
  /** Runs before a control shows or after a plan opens, to clear the way, such as closing an overlay. */
  readonly onLeave?: (to: 'control' | 'plan') => void;
  /** The tool's own part: where in it the reader is, and its data for reads. */
  readonly adapter?: AskAiAdapter | null;
  /** Puts another tool on screen, for a change that shows and applies only there. */
  readonly openTool?: OpenTool;
}

type PlanMap = Record<string, PlanView>;

interface SubmitOptions {
  readonly allowPhotos?: boolean;
  readonly allowReads?: ReadScope;
  readonly starter?: StarterId;
}

// The small arrow after a Show me label: markup of the app's own, never of an answer.
const SHOW_ME_ICON =
  '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11l6-6M6 5h5v5"/></svg>';

const COMPACT_ERRORS: Record<CompactEnd, string | null> = {
  done: null,
  none: null,
  ended: null,
  failed: 'askAi.command.compactFailed',
  busy: 'askAi.notice.busy',
  limited: 'askAi.command.compactLimited',
  unavailable: 'askAi.notice.unavailable',
  serverFailed: 'askAi.command.compactServerFailed',
};

export function AskAiPanel({
  variant,
  mode,
  onClose,
  findControl,
  onLeave,
  adapter = null,
  openTool,
}: AskAiPanelProps) {
  const t = useTranslation();
  const locale = useCurrentLocale();
  useChatBridge(adapter, mode, openTool);
  // A thumb goes to the developer only with this setting on.
  const canRate = useSettingsStore((state) => state.settings.analyticsEnabled);
  const chat = useAskAiChat();
  const { openPlan, replaceDialog: replacePlanDialog } = useOpenPlan();
  const binSelected = useSelectionStore((s) => s.selectedBinIds.length > 0);
  const restNow = useRest(chat.resting, chat.rest);
  const { resting, rest, standardUsedUp } = restNow;
  const effort = useEffort(chat, adapter, restNow);
  const effortMenu = useEffortMenu(effort, chat.exchanges.at(-1));
  // Read when the reader asks: a designer section can change with no render of the panel.
  const placeNow = (): string => adapter?.place() ?? pageFor(mode, binSelected);
  const draft = useAskAiStore((s) => s.draft);
  const setDraft = useAskAiStore((s) => s.setDraft);
  const panel = useRef<HTMLElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const lengthField = useRef<HTMLInputElement>(null);
  // A /check that waits for its findings sends them only if nothing ended it meanwhile.
  const checkToken = useRef(0);
  useEffect(() => {
    checkToken.current++;
    const tokens = checkToken;
    return () => {
      tokens.current++;
    };
  }, [mode]);
  // Stop also ends a compaction, which holds the chat until it ends.
  const working = chat.exchanges.some(isWorking) || chat.compacting;
  const last = chat.exchanges.at(-1);
  const answered = lastSent(chat.exchanges);
  const started = chat.exchanges.length > 0 || chat.earlier.length > 0;
  const [showEarlier, setShowEarlier] = useState(false);
  const earlierId = useId();

  useEffect(() => {
    chatSession().restore();
    // On a phone, focus would raise the keyboard over half of the sheet.
    if (variant !== 'sheet') input.current?.focus();
  }, [variant]);
  const focusTick = useAskAiStore((s) => s.focusTick);
  useEffect(() => {
    if (focusTick > 0) input.current?.focus();
  }, [focusTick]);

  // Two lines of one chat have the same chat id, so each chat that the panel shows counts too.
  const [shows, setShows] = useState(0);
  const { scroller, atEnd, onScroll, jumpToLatest } = useChatScroll(
    chat.exchanges,
    `${chatSession().chatId()}:${shows}`
  );

  // A later answer can show a plan from a condensed answer by its handle.
  const earlierPlans = useMemo(
    () => Object.assign({}, ...chat.earlier.map((exchange) => exchange.plans)) as PlanMap,
    [chat.earlier]
  );
  const plans = useMemo(
    () =>
      Object.assign(
        {},
        earlierPlans,
        ...chat.exchanges.map((exchange) => exchange.plans)
      ) as PlanMap,
    [earlierPlans, chat.exchanges]
  );

  const showMe = useMemo<ShowMe | undefined>(
    () =>
      findControl
        ? {
            showMe: (label) => findControl(label) !== null,
            title: t('askAi.showMe'),
            icon: SHOW_ME_ICON,
          }
        : undefined,
    [findControl, t]
  );

  const [helpOpen, setHelpOpen] = useState(false);
  const [commandError, setCommandError] = useState<string | null>(null);
  const attached = useAttachedPhoto();
  // The text of a question that waits for the reader's first yes to photos on this device.
  const [held, setHeld] = useState<string | null>(null);
  const heldStarter = useAskAiStore((s) => s.heldStarter);
  const readCard = heldStarter?.mode === mode ? heldStarter : null;
  useEffect(() => {
    if (useAskAiStore.getState().heldStarter?.mode !== mode) {
      useAskAiStore.setState({ heldStarter: null });
    }
  }, [mode]);
  // A tool switch ends the card, as it ends a /check that waits.
  const [heldMode, setHeldMode] = useState(mode);
  if (heldMode !== mode) {
    setHeldMode(mode);
    setHeld(null);
  }
  const photoCard = held === null ? null : attached.photo;
  const idle = draft.trim() === '' ? 'start' : 'draft';
  const awake = resting ? 'resting' : idle;
  const shownState = readCard !== null || photoCard !== null ? 'permission' : awake;
  useEffect(() => {
    askAiVisit.shown = shownState;
  }, [shownState]);

  function showChat(saved?: Conversation): void {
    setHeld(null);
    useAskAiStore.setState({ heldStarter: null });
    setCommandError(null);
    checkToken.current++;
    setHelpOpen(false);
    setShowEarlier(false);
    setShows((count) => count + 1);
    useAskAiPrefs.getState().newChat();
    if (saved) chatSession().open(saved);
    else chatSession().newChat();
  }
  const newChat = (): void => showChat();
  const titleButton = useRef<HTMLButtonElement>(null);
  const history = useChatHistory({
    show: showChat,
    working,
    afterClose: focusField,
  });

  // A tap owns no part of the composer, so the replies wait while it holds the reader's own words or photo.
  const composerFree =
    draft.trim() === '' && attached.photo === null && !attached.preparing && held === null;
  // On a phone, focus would raise the keyboard over half of the sheet.
  function focusField(): void {
    if (variant !== 'sheet') input.current?.focus();
  }
  function reply(text: string, from: AskFrom = 'reply'): void {
    ask(text, { from });
    focusField();
  }
  function showHeld(): void {
    const asked = withPhotoLength(useAskAiStore.getState().draft, useAskAiPhoto.getState(), t);
    if (isErr(asked)) setCommandError(asked.error);
    focusField();
  }
  // It sends by itself, so a question that costs credits waits in the field for the reader.
  const free = (effort?.price ?? 0) === 0;
  useOutgoingQuestion(composerFree && free && !working && !resting, reply, showHeld);

  function ask(question: string, origin: AskOrigin, command?: AskCommand): void {
    // A newer question passes a /check that still waits for its findings.
    checkToken.current++;
    setHelpOpen(false);
    if (chatSession().busy()) return;
    if (useAskAiPhoto.getState().preparing) {
      setDraft(question, origin);
      return;
    }
    const { photo, length: typed } = useAskAiPhoto.getState();
    const length = photoLengthIn(typed, useSettingsStore.getState().settings.measureUnit);
    const asked = withPhotoLength(question, { photo, length }, t);
    if (isErr(asked)) {
      setDraft(question, origin);
      setCommandError(asked.error);
      if (asked.error === null) lengthField.current?.focus();
      return;
    }
    // Send on the card submits the text again, so a /check runs on the tool as it is then.
    if (photo !== null && !useAskAiPrefs.getState().photosAllowed) {
      // A /check or a menu pick took the question out of the field: it waits there again.
      setDraft(question, origin);
      setHeld(question);
      useInteractionStore.getState().announceToScreenReader(t('askAi.photo.title'));
      return;
    }
    setHeld(null);
    setDraft('');
    const { draftWrites: cleared, held: sent, partOf } = useAskAiStore.getState();
    const taken = useAskAiPhoto.getState().take();
    if (taken === null) useAskAiPhoto.setState({ problem: null });
    void chatSession()
      .ask(asked.value, placeNow(), command, taken?.photo, partOf(question), origin)
      .then((took) => {
        if (took) {
          // What the reader types later is about the part that is selected then.
          if (useAskAiStore.getState().held === sent) useAskAiStore.setState({ held: null });
          return;
        }
        // Stop or New chat during a compaction ends a question before any exchange
        // holds it, so it goes back unless the reader typed or picked since.
        if (useAskAiStore.getState().draftWrites === cleared) setDraft(question, origin);
        if (taken !== null) useAskAiPhoto.getState().giveBack(taken);
      });
  }

  /** Answers a check that found nothing in the app. False: Ask AI must answer it. */
  function answerClean(
    question: string,
    origin: AskOrigin,
    command: AskCommand,
    withPhoto: boolean
  ): boolean {
    const key = cleanAnswerKey(command, adapter);
    if (key === null || withPhoto) return false;
    if (!chatSession().answerHere(question, placeNow(), t(key))) {
      setDraft(question, origin);
      return true;
    }
    setHelpOpen(false);
    trackAskAiCheckClean(mode, origin.from);
    return true;
  }

  async function condense(focus?: string, typed?: string): Promise<void> {
    setCommandError(null);
    const cleared = useAskAiStore.getState().draftWrites;
    const error = COMPACT_ERRORS[await chatSession().compact(focus)];
    if (error === null) return;
    setCommandError(t(error));
    // The typed command goes back unless the reader typed or picked since.
    if (typed !== undefined && useAskAiStore.getState().draftWrites === cleared) setDraft(typed);
  }

  function holdStarter(question: string, starter: StarterId): void {
    checkToken.current++;
    setHeld(null);
    useAskAiStore.setState({ heldStarter: { question, starter, mode } });
    useInteractionStore.getState().announceToScreenReader(t('askAi.request.readTitle'));
  }

  function refuseReads({ question, starter }: HeldStarter): void {
    const rest = draft.startsWith(question) ? draft.slice(question.length) : `\n${draft}`;
    setDraft(`${question}${rest}`.trimEnd(), { from: 'suggestion', starter });
    focusField();
  }

  function submit(
    question: string = draft,
    { allowPhotos = false, allowReads, starter }: SubmitOptions = {}
  ): void {
    if (!question.trim() || chatSession().busy()) return;
    const origin: AskOrigin = starter
      ? { from: 'suggestion', starter }
      : (useAskAiStore.getState().draftOrigin ?? { from: 'typed' });
    // A photo that is still being made ready would miss its question, which a menu pick took from the field.
    if (useAskAiPhoto.getState().preparing) {
      setDraft(question, origin);
      return;
    }
    if (allowPhotos) {
      useAskAiPrefs.getState().allowPhotos();
      setHeld(null);
    }
    if (allowReads === 'chat') useAskAiPrefs.getState().allowReadsForChat();
    if (allowReads === 'always') useAskAiPrefs.getState().allowReadsAlways();
    setCommandError(null);
    if (starter && needsRead(starter) && !readsAllowed(useAskAiPrefs.getState())) {
      holdStarter(question, starter);
      return;
    }
    useAskAiStore.setState({ heldStarter: null });
    const typed = parseCommand(question);
    if (typed === null || question.trim().length > ASK_AI_QUESTION_MAX) {
      ask(question, origin);
      return;
    }
    const command = ASK_AI_COMMANDS.find(
      (entry) => entry.name === typed.name && entry.modes.includes(mode)
    );
    if (!command) {
      setCommandError(t('askAi.command.unknown', { name: typed.name }));
      return;
    }
    const failed = command.run(typed.args, question.trim(), {
      newChat: () => {
        setDraft('');
        newChat();
      },
      showHelp: () => {
        setDraft('');
        setHelpOpen(true);
      },
      showHistory: () => {
        if (!history.showMenu()) return false;
        setDraft('');
        return true;
      },
      compact: (focus) => {
        if (!chatSession().canCompact()) return false;
        setDraft('');
        void condense(focus || undefined, question.trim());
        return true;
      },
      ask: (typed, task) => ask(typed, origin, task),
      check: (typed) => {
        setDraft('');
        const token = ++checkToken.current;
        void freshCheck(adapter, mode, () => token === checkToken.current).then((checked) => {
          if (checked.ok) {
            const { photo, preparing } = useAskAiPhoto.getState();
            const withPhoto = photo !== null || preparing;
            if (!answerClean(typed, origin, checked.value, withPhoto)) {
              ask(typed, origin, checked.value);
            }
            return;
          }
          if (checked.error === 'passed') return;
          // A failed check asks nothing: no findings would read as a clean result.
          setDraft(typed, origin);
          setCommandError(t(checkErrorKey(checked.error)));
        });
      },
    });
    if (failed !== null) setCommandError(t(failed));
  }

  // A check asked again runs again: the tool can change after its first answer.
  function retry(
    { question, photo, origin = { from: 'typed' } }: Exchange,
    moreEffort = false
  ): void {
    setCommandError(null);
    const token = ++checkToken.current;
    const refresh = async (command: AskCommand): Promise<AskCommand | null> => {
      if (command.name !== 'check') return command;
      const checked = await freshCheck(adapter, mode, () => token === checkToken.current);
      if (checked.ok) {
        return answerClean(question, origin, checked.value, photo !== undefined)
          ? null
          : checked.value;
      }
      if (checked.error !== 'passed') setCommandError(t(checkErrorKey(checked.error)));
      return null;
    };
    void chatSession()
      .retry(placeNow(), refresh, moreEffort)
      .then((failure) => {
        if (failure === null) return;
        // The status then says that Standard is used up, above the field.
        if (failure === 'resting' || failure === 'dailyLimit') void refreshAskAiStatus();
        else setCommandError(t(`askAi.notice.${failure}`));
      });
  }

  const { support, supporterSheet } = useSupport(mode, answered, retry, () =>
    // On a phone, focus on the field would raise the keyboard over half of the sheet.
    variant === 'sheet' ? panel.current : (input.current ?? panel.current)
  );

  const menu = menuCommands(draft, mode).map((command) => ({
    name: command.name,
    ...(command.argsKey ? { args: t(command.argsKey) } : {}),
    description: t(command.descriptionKey),
  }));

  function showControl(label: string): void {
    const jump = findControl?.(label);
    if (!jump) return;
    onLeave?.('control');
    jump();
  }

  async function open(plan: PlanView): Promise<void> {
    if (await openPlan(plan)) onLeave?.('plan');
  }

  // Once a chat spans tools, each question says where it was asked.
  const shown = showEarlier ? [...chat.earlier, ...chat.exchanges] : chat.exchanges;
  const mixedModes = new Set(shown.map((exchange) => modeOf(exchange.page))).size > 1;

  const announcement = chat.compacting
    ? t('askAi.announce.condensing')
    : !last
      ? ''
      : isWorking(last)
        ? t('askAi.announce.answering')
        : last.notice
          ? t(`askAi.notice.${last.notice}`)
          : last.status === 'asking'
            ? t('askAi.announce.asking')
            : last.status === 'done'
              ? t('askAi.announce.done')
              : '';

  useAnnounced(
    announcement,
    effort === null || resting ? '' : effortText(effort, t, locale),
    working
  );

  const showsComposer = !resting || working;
  function attachPhoto(file: File): void {
    setCommandError(null);
    void useAskAiPhoto.getState().attach(file);
  }
  const photoDrop = usePhotoDrop(showsComposer ? attachPhoto : null);

  return (
    <section
      ref={panel}
      id="ask-ai-panel"
      aria-label={t('askAi.title')}
      className={cn(
        'flex h-full min-h-0 flex-col bg-surface-secondary text-content outline-none',
        variant === 'docked' && 'w-full min-w-0 border-l border-stroke-subtle',
        variant === 'overlay' && 'w-[400px] max-w-full border-l border-stroke-subtle shadow-xl'
      )}
      {...photoDrop.dropHandlers}
    >
      <AskAiHeader
        title={
          history.title() ??
          ((chat.earlier.at(0) ?? chat.exchanges.at(0))?.question.trim() || t('askAi.newChat'))
        }
        onNewChat={started ? newChat : undefined}
        newChatDisabled={working}
        onClose={onClose}
        touch={variant === 'sheet'}
        onTitle={
          history.chats.length === 0
            ? undefined
            : () => (history.menuOpen ? history.closeMenu() : history.showMenu())
        }
        titleOpen={history.menuOpen}
        titleDisabled={working}
        titleRef={titleButton}
      >
        {history.menuOpen && (
          <AskAiHistoryMenu
            chats={history.chats}
            currentId={history.currentId()}
            anchor={titleButton}
            onOpen={(id) => void history.open(id)}
            onDelete={history.remove}
            onClose={history.closeMenu}
            touch={variant === 'sheet'}
          />
        )}
      </AskAiHeader>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          data-keep-scroll
          className="h-full overflow-y-auto overscroll-contain px-4 py-4"
          onScroll={onScroll}
        >
          {/* The help card says what the start text says, so it takes its place. */}
          {!started && !helpOpen && (
            <AskAiEmpty
              mode={mode}
              adapter={adapter}
              disabled={resting}
              onStart={(question, starter) => submit(question, { starter })}
            />
          )}
          {chat.earlier.length > 0 && (
            <>
              {showEarlier && (
                <div id={earlierId} className="opacity-85">
                  {chat.earlier.map((exchange) => (
                    <AskAiAnswer
                      key={exchange.id}
                      exchange={exchange}
                      showMode={mixedModes}
                      toolMode={mode}
                      last={false}
                      touch={variant === 'sheet'}
                      plans={plans}
                      showMe={showMe}
                      onShowMe={showControl}
                      onAnswer={() => undefined}
                      canRate={canRate}
                      onFeedback={(value, detail) => rateExchange(exchange.id, value, detail)}
                      onOpenPlan={(plan) => void open(plan)}
                    />
                  ))}
                </div>
              )}
              <p className="mt-1 mb-4 flex items-center justify-center gap-1.5 text-xs text-content-tertiary">
                <span>{t('askAi.earlier.label')}</span>
                <span aria-hidden="true">·</span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-controls={earlierId}
                  aria-expanded={showEarlier}
                  className="h-auto p-0 text-xs font-semibold text-accent hover:bg-transparent hover:underline"
                  onClick={() => setShowEarlier(!showEarlier)}
                >
                  {showEarlier ? t('askAi.earlier.hide') : t('askAi.earlier.show')}
                </Button>
              </p>
            </>
          )}
          {chat.compacting && (
            <p className="mt-1 mb-4 text-center text-xs text-content-tertiary">
              {t('askAi.condensing')}
            </p>
          )}
          {chat.exchanges.map((exchange) => (
            <AskAiAnswer
              key={exchange.id}
              exchange={exchange}
              showMode={mixedModes}
              toolMode={mode}
              last={exchange === answered}
              touch={variant === 'sheet'}
              onReply={composerFree && !resting ? reply : undefined}
              replyDisabled={working}
              plans={plans}
              showMe={showMe}
              onShowMe={showControl}
              onAnswer={(answer) => {
                const live = liveExchange(exchange.id);
                if (live) void chatSession().answerRequest(live, answer);
              }}
              onReview={() => {
                const live = liveExchange(exchange.id);
                if (live) void chatSession().review(live);
              }}
              reviewDisabled={working || chat.exchanges.some(({ request }) => request !== null)}
              onRetry={resting ? undefined : () => retry(exchange)}
              support={support}
              onMoreEffort={standardUsedUp ? undefined : () => retry(exchange, true)}
              onShowEffort={
                effort === null || resting ? undefined : () => effortMenu.onOpenAt('choice')
              }
              canRate={canRate}
              onFeedback={(value, detail) => rateExchange(exchange.id, value, detail)}
              onOpenPlan={(plan) => void open(plan)}
            />
          ))}
          {readCard !== null && (
            <AskAiReadConsent
              request={readCard.question}
              disabled={working || attached.preparing || resting}
              onAllow={(allowReads) => {
                submit(readCard.question, { starter: readCard.starter, allowReads });
                focusField();
              }}
              onNotNow={() => refuseReads(readCard)}
            />
          )}
          {held !== null && photoCard !== null && (
            <AskAiPhotoConsent
              photo={photoCard}
              disabled={working || attached.preparing}
              onSend={() => submit(held, { allowPhotos: true })}
              onNotNow={() => {
                setDraft(held);
                setHeld(null);
              }}
            />
          )}
          {helpOpen && (
            <AskAiHelpCard
              mode={mode}
              touch={variant === 'sheet'}
              onClose={() => {
                setHelpOpen(false);
                if (variant !== 'sheet') input.current?.focus();
              }}
            />
          )}
        </div>
        {!atEnd && started && (
          <Button
            size="sm"
            variant="secondary"
            className="absolute bottom-3 left-1/2 h-8 -translate-x-1/2 animate-fade-in-up gap-1.5 rounded-full px-3 shadow-[var(--shadow-floating)]"
            leftIcon={
              <svg
                viewBox="0 0 16 16"
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M8 3v10M4 9l4 4 4-4" />
              </svg>
            }
            onClick={jumpToLatest}
          >
            {t('askAi.jumpToLatest')}
          </Button>
        )}
      </div>

      <footer className="flex-none border-t border-stroke-subtle pb-[env(safe-area-inset-bottom)]">
        {!showsComposer ? (
          <AskAiRest rest={rest} tool={mode} support={support} />
        ) : (
          <AskAiComposer
            ref={input}
            value={draft}
            onChange={(next) => {
              // An edit passes a /check that still waits, as a newer question does.
              checkToken.current++;
              setCommandError(null);
              setHeld(null);
              setDraft(next);
            }}
            onSubmit={(text) => submit(text)}
            commands={menu}
            error={
              commandError ??
              (attached.problem === null ? null : t(`askAi.photo.${attached.problem}`))
            }
            photo={attached.photo}
            photoPreparing={attached.preparing}
            photoLength={attached.length}
            photoLengthRef={lengthField}
            onPhotoLength={
              attached.scaled
                ? undefined
                : (length) => {
                    setCommandError(null);
                    useAskAiPhoto.getState().setLength(length);
                  }
            }
            onAttachPhoto={attachPhoto}
            photoOver={photoDrop.dragging}
            onRemovePhoto={() => {
              setCommandError(null);
              setHeld(null);
              useAskAiPhoto.getState().remove();
            }}
            working={working}
            onStop={() => chatSession().stop()}
            touch={variant === 'sheet'}
            placeholder={t('askAi.placeholder')}
            fill={chat.fill}
            onCompact={chatSession().canCompact() ? () => void condense() : undefined}
            effort={
              effort === null || resting
                ? undefined
                : {
                    ...effort,
                    tool: mode,
                    support,
                    ...effortMenu,
                    onPick: useAskAiPrefs.getState().pickEffort,
                    onUseQuick: () => {
                      effortMenu.onUseQuick();
                      // On a phone, the focus on the field would open the keyboard.
                      if (variant !== 'sheet') input.current?.focus();
                    },
                  }
            }
          />
        )}
      </footer>
      {replacePlanDialog}
      {supporterSheet}
    </section>
  );
}
