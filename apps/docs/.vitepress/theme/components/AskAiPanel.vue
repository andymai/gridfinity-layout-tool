<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue';
import { useData, useRouter } from 'vitepress';
import {
  askAi,
  ask,
  busy,
  canCompact,
  closeAskAi,
  compact,
  compactErrorText,
  isWorking,
  newChat,
  noticeText,
  retry,
  sendFeedback,
  stop,
} from '../askAi/useAskAi';
import {
  DOCS_COMMANDS,
  menuCommands,
  nextOption,
  questionError,
  typedCommand,
} from '../askAi/commands';
import type { DocsCommand } from '../askAi/commands';
import { KOFI_URL } from '@/shared/constants/links';
import {
  COST_LINE,
  costLineClicked,
  costLines,
  countCostLines,
  noteCostLines,
} from '../askAi/costLine';
import AskAiAnswer from './AskAiAnswer.vue';

const { page, frontmatter } = useData();
const router = useRouter();
const draft = ref('');
const input = ref<HTMLTextAreaElement | null>(null);
const scroller = ref<HTMLElement | null>(null);
const panel = ref<HTMLElement | null>(null);

const pageLink = computed(() => `/${page.value.relativePath.replace(/\.md$/, '')}`);
const starters = computed<string[]>(() => {
  const questions: unknown = frontmatter.value.questions;
  return Array.isArray(questions)
    ? questions.filter((q): q is string => typeof q === 'string')
    : [];
});
const working = computed(() => askAi.exchanges.some(isWorking));
watchEffect(() => noteCostLines(askAi.exchanges));
const panelShown = computed(() => askAi.docked || askAi.open);
watchEffect(() => countCostLines(askAi.exchanges, panelShown.value));
const plans = computed(() =>
  Object.assign({}, ...[...askAi.earlier, ...askAi.exchanges].map((exchange) => exchange.plans))
);
const showEarlier = ref(false);

// The meter turns amber here; the session condenses the chat by itself past 90%.
const METER_WARN = 80;
const percent = computed(() =>
  askAi.fill === null ? null : Math.min(100, Math.round(askAi.fill * 100))
);
const meterOpen = ref(false);
const meter = ref<HTMLElement | null>(null);
const meterButton = ref<HTMLButtonElement | null>(null);

function closeMeter(focusButton = false): void {
  meterOpen.value = false;
  if (focusButton) meterButton.value?.focus();
}

function onPointerDown(event: PointerEvent): void {
  if (meterOpen.value && !meter.value?.contains(event.target as Node)) closeMeter();
}

async function condense(focus?: string, typed?: string): Promise<void> {
  commandError.value = '';
  const error = compactErrorText(await compact(focus));
  if (error === null) return;
  commandError.value = error;
  if (typed !== undefined && draft.value === '') draft.value = typed;
}

async function compactNow(): Promise<void> {
  closeMeter(true);
  await condense();
}
// A live region over the chat would read each streamed chunk out again, and a
// status element that mounts with its text is often not read at all. This one
// line, always mounted, says when an answer starts and ends, and why it failed.
const ANNOUNCEMENTS: Readonly<Record<string, string>> = {
  done: 'Ask AI answered.',
  stopped: 'Ask AI stopped.',
  asking: 'Ask AI wants to read your saved data. Allow it or not in the answer.',
};
const announcement = computed(() => {
  if (askAi.compacting) return 'Ask AI is condensing the earlier messages.';
  const last = askAi.exchanges.at(-1);
  if (!last) return '';
  if (isWorking(last)) return 'Ask AI is answering.';
  return noticeText(last.notice) ?? ANNOUNCEMENTS[last.status] ?? '';
});

// Below the dock width the panel covers the page, so it acts as a modal view.
const covering = computed(() => !askAi.docked && askAi.open);

const INTRO =
  'Tell it about your drawer, your tools or your printer. It sizes the grid for a drawer and plans bins across features. Answers come from these docs, with links to each step.';
const inChat = computed(() => askAi.exchanges.length > 0 || askAi.earlier.length > 0);

const menu = computed(() => menuCommands(draft.value));
// Escape closes the menu for the text as it is, and the next key opens it again.
const menuClosedFor = ref<string | null>(null);
const menuOpen = computed(() => menu.value.length > 0 && menuClosedFor.value !== draft.value);
const active = ref(0);
watch(menu, () => (active.value = 0));
const commandError = ref('');
// The field keeps the focus through a command, so a screen reader needs the result in words.
const commandStatus = ref('');
const helpOpen = ref(false);
const help = ref<HTMLElement | null>(null);

async function showHelp(): Promise<void> {
  helpOpen.value = true;
  commandStatus.value = 'The help is open, above the question field.';
  await nextTick();
  help.value?.scrollIntoView({ block: 'nearest' });
}

function startNewChat(): void {
  helpOpen.value = false;
  commandError.value = '';
  commandStatus.value = '';
  newChat();
}

function onInput(): void {
  commandError.value = '';
  commandStatus.value = '';
  menuClosedFor.value = null;
}

function run(command: DocsCommand, args: string): void {
  if (busy() || askAi.compacting) return;
  if (command.name === 'compact' && !canCompact()) {
    commandError.value = 'There is nothing to condense yet.';
    return;
  }
  draft.value = '';
  if (command.name === 'new') {
    startNewChat();
    commandStatus.value = 'A new chat started.';
  } else if (command.name === 'help') void showHelp();
  else void condense(args === '' ? undefined : args, args === '' ? '/compact' : `/compact ${args}`);
}

function pick(command: DocsCommand): void {
  if (command.args === undefined) run(command, '');
  else draft.value = `/${command.name} `;
  input.value?.focus();
}

async function submit(question: string = draft.value): Promise<void> {
  if (!question.trim() || busy()) return;
  const tooLong = questionError(question);
  if (tooLong !== null) {
    commandError.value = tooLong;
    return;
  }
  const typed = typedCommand(question);
  if (typed !== null) {
    if ('unknown' in typed) {
      commandError.value = `There is no /${typed.unknown} command here. Type / to see the commands.`;
    } else run(typed.command, typed.args);
    return;
  }
  draft.value = '';
  commandError.value = '';
  helpOpen.value = false;
  await ask(question, pageLink.value);
}

function onMenuKey(event: KeyboardEvent): boolean {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    active.value = nextOption(active.value, event.key === 'ArrowDown' ? 1 : -1, menu.value.length);
    return true;
  }
  const command = menu.value[active.value];
  if (command && (event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) {
    pick(command);
    return true;
  }
  if (event.key === 'Escape') {
    menuClosedFor.value = draft.value;
    return true;
  }
  return false;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return;
  if (menuOpen.value && onMenuKey(event)) {
    event.preventDefault();
    // The panel's own Escape and Tab would close a covering panel or move the focus.
    event.stopPropagation();
    return;
  }
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    void submit();
  }
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, summary, [tabindex]:not([tabindex="-1"])';

// Inert keeps Tab out of the page, not out of the panel into the browser's
// own controls. Focus on <body>, after a click on plain text, counts as
// outside the panel.
function wrapTab(event: KeyboardEvent): void {
  const items = [...(panel.value?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(
    (el) => el.getClientRects().length > 0
  );
  const first = items[0];
  const last = items.at(-1);
  if (!first || !last) return;
  const at = document.activeElement;
  const outside = !panel.value?.contains(at);
  if (event.shiftKey && (at === first || outside)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (at === last || outside)) {
    event.preventDefault();
    first.focus();
  }
}

function onGlobalKey(event: KeyboardEvent): void {
  if (meterOpen.value && event.key === 'Escape') {
    closeMeter(true);
    return;
  }
  // A capture's zoom dialog handles its own Escape and Tab.
  if (!covering.value || document.querySelector('dialog[open]')) return;
  if (event.key === 'Escape') void closeAskAi();
  else if (event.key === 'Tab') wrapTab(event);
}

// The panel is teleported to <body>, outside VitePress's #app, so the page
// behind a covering panel can be made inert without the panel.
function setCovering(modal: boolean): void {
  document.getElementById('app')?.toggleAttribute('inert', modal);
  document.documentElement.classList.toggle('ask-ai-covering', modal);
}

// The first open mounts the panel already covering, so the watcher runs at
// once. Only an explicit open takes focus; a docked panel never steals it
// from the page.
watch(
  covering,
  async (modal) => {
    setCovering(modal);
    if (!modal) return;
    await nextTick();
    // A resting panel has no question field, and focus must still enter the dialog.
    (input.value ?? panel.value?.querySelector<HTMLElement>(FOCUSABLE))?.focus();
  },
  { immediate: true }
);

function copyCode(button: HTMLButtonElement): void {
  const code = button.parentElement?.querySelector('code')?.textContent ?? '';
  void navigator.clipboard.writeText(code).then(
    () => {
      button.textContent = 'Copied';
      setTimeout(() => (button.textContent = 'Copy'), 1500);
    },
    () => undefined
  );
}

function onClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null;
  const copy = target?.closest<HTMLButtonElement>('button[data-copy-code]');
  if (copy) {
    copyCode(copy);
    return;
  }
  const link = target?.closest<HTMLAnchorElement>('a[data-docs-link]');
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  void router.go(link.getAttribute('href') ?? '/docs');
  if (covering.value) void closeAskAi();
}

function openSearch(): void {
  if (covering.value) void closeAskAi();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, metaKey: true }));
}

watch(
  () =>
    askAi.exchanges
      .map((e) => `${e.text.length + e.steps.length + e.thinking.length}:${e.request?.state ?? ''}`)
      .join(),
  async () => {
    const el = scroller.value;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    await nextTick();
    if (near) el.scrollTop = el.scrollHeight;
  }
);

watch(draft, async () => {
  await nextTick();
  const el = input.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
});

onMounted(() => {
  // A panel that first showed docked stays mounted when the window narrows.
  askAi.opened = true;
  window.addEventListener('keydown', onGlobalKey);
  document.addEventListener('pointerdown', onPointerDown);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKey);
  document.removeEventListener('pointerdown', onPointerDown);
  setCovering(false);
});
</script>

<template>
  <Teleport to="body">
    <aside
      v-show="panelShown"
      id="ask-ai-panel"
      ref="panel"
      class="ask-ai-panel"
      :class="{ docked: askAi.docked }"
      :role="covering ? 'dialog' : undefined"
      :aria-modal="covering ? 'true' : undefined"
      aria-labelledby="ask-ai-title"
    >
      <header class="panel-header">
        <h2 id="ask-ai-title">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 1.5l1.6 4.2 4.4 1.3-4.4 1.3L8 12.5 6.4 8.3 2 7l4.4-1.3z" />
          </svg>
          Ask AI <span class="beta">Beta</span>
        </h2>
        <button
          v-if="inChat"
          class="header-button"
          type="button"
          :disabled="working || askAi.compacting"
          @click="startNewChat"
        >
          New chat
        </button>
        <button
          v-if="!askAi.docked"
          class="header-button close"
          type="button"
          aria-label="Close Ask AI"
          @click="closeAskAi"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </header>

      <p class="sr-only" role="status">{{ announcement }}</p>
      <p class="sr-only" role="status">{{ commandStatus }}</p>
      <div ref="scroller" class="panel-scroll" @click="onClick">
        <template v-if="askAi.earlier.length > 0">
          <div v-if="showEarlier" id="ask-ai-earlier" class="earlier">
            <AskAiAnswer
              v-for="exchange in askAi.earlier"
              :key="exchange.id"
              :exchange="exchange"
              :last="false"
              :plans="plans"
              @feedback="(value) => sendFeedback(exchange, value)"
            />
          </div>
          <p class="condensed">
            <span>Earlier messages condensed</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              aria-controls="ask-ai-earlier"
              :aria-expanded="showEarlier"
              @click="showEarlier = !showEarlier"
            >
              {{ showEarlier ? 'Hide' : 'Show' }}
            </button>
          </p>
        </template>
        <p v-if="askAi.compacting" class="condensing">Condensing the earlier messages…</p>
        <div v-if="!inChat" class="empty">
          <p class="intro">{{ INTRO }}</p>
          <ul v-if="starters.length > 0" class="starters">
            <li v-for="question in starters" :key="question">
              <button type="button" :disabled="askAi.resting" @click="submit(question)">
                {{ question }}
              </button>
            </li>
          </ul>
        </div>
        <template v-for="(exchange, i) in askAi.exchanges" :key="exchange.id">
          <AskAiAnswer
            :exchange="exchange"
            :last="i === askAi.exchanges.length - 1"
            :plans="plans"
            @retry="retry(pageLink)"
            @feedback="(value) => sendFeedback(exchange, value)"
          />
          <p v-if="costLines.has(exchange.id)" class="cost-line">
            {{ COST_LINE }}
            <a :href="KOFI_URL" target="_blank" rel="noopener noreferrer" @click="costLineClicked"
              >Support on Ko-fi</a
            >
          </p>
        </template>
        <section v-if="helpOpen" ref="help" class="help" aria-labelledby="ask-ai-help-title">
          <div class="help-head">
            <h3 id="ask-ai-help-title">What Ask AI can do here</h3>
            <button
              class="header-button close"
              type="button"
              aria-label="Close the help"
              @click="helpOpen = false"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </div>
          <p v-if="inChat">{{ INTRO }}</p>
          <p>Type <kbd>/</kbd> at the start of a question for a command:</p>
          <dl>
            <template v-for="command in DOCS_COMMANDS" :key="command.name">
              <dt>
                <code>/{{ command.name }}</code>
                <span v-if="command.args" class="command-args">{{ command.args }}</span>
              </dt>
              <dd>{{ command.description }}</dd>
            </template>
          </dl>
        </section>
      </div>

      <footer class="panel-footer">
        <div v-if="askAi.resting" class="resting">
          Ask AI used today's share of its monthly budget.
          <button type="button" @click="openSearch">Search the docs</button>
        </div>
        <form v-else class="composer" @submit.prevent="submit()">
          <ul
            v-if="menuOpen"
            id="ask-ai-commands"
            class="commands"
            role="listbox"
            aria-label="Commands"
          >
            <!-- The field keeps the focus and takes the keys; a click picks too. -->
            <li
              v-for="(command, i) in menu"
              :id="`ask-ai-command-${command.name}`"
              :key="command.name"
              role="option"
              :aria-selected="i === active"
              @mousedown.prevent
              @mousemove="active = i"
              @click="pick(command)"
            >
              <span class="command-line">
                <code>/{{ command.name }}</code>
                <span v-if="command.args" class="command-args">{{ command.args }}</span>
              </span>
              <span class="command-description">{{ command.description }}</span>
            </li>
          </ul>
          <textarea
            ref="input"
            v-model="draft"
            rows="1"
            placeholder="Ask about the Layout Tool"
            aria-label="Your question"
            aria-autocomplete="list"
            :aria-controls="menuOpen ? 'ask-ai-commands' : undefined"
            :aria-activedescendant="
              menuOpen && menu[active] ? `ask-ai-command-${menu[active].name}` : undefined
            "
            :aria-describedby="commandError ? 'ask-ai-command-error' : undefined"
            @keydown="onKeydown"
            @input="onInput"
          />
          <button v-if="working || askAi.compacting" class="send" type="button" @click="stop">
            Stop
          </button>
          <button v-else class="send" type="submit" :disabled="!draft.trim() || askAi.compacting">
            Send
          </button>
        </form>
        <p v-if="commandError" id="ask-ai-command-error" class="command-error" role="alert">
          {{ commandError }}
        </p>
        <div class="footer-line">
          <div
            v-if="percent !== null"
            ref="meter"
            class="meter"
            :class="{ warn: percent >= METER_WARN }"
          >
            <span
              class="meter-bar"
              role="progressbar"
              aria-label="Chat size"
              :aria-valuenow="percent"
              aria-valuemin="0"
              aria-valuemax="100"
              @click="meterOpen = !meterOpen"
            >
              <span class="meter-fill" :style="{ width: `${percent}%` }" />
            </span>
            <button
              ref="meterButton"
              class="meter-label"
              type="button"
              aria-haspopup="dialog"
              aria-controls="ask-ai-meter"
              :aria-expanded="meterOpen"
              @click="meterOpen = !meterOpen"
            >
              Chat {{ percent }}% full
            </button>
            <div
              v-if="meterOpen"
              id="ask-ai-meter"
              class="meter-popover"
              role="dialog"
              aria-label="Chat size"
            >
              <p>
                Ask AI rereads the whole chat with each question. When the chat is almost full, it
                condenses the earlier messages into a short summary and keeps your last four
                questions word for word.
              </p>
              <button
                type="button"
                :disabled="working || askAi.compacting || !canCompact()"
                @click="compactNow"
              >
                Compact now
              </button>
            </div>
          </div>
          <p class="fine">Answers can be wrong. Check the linked sections.</p>
        </div>
      </footer>
    </aside>
  </Teleport>
</template>

<style scoped>
/* Full screen below the dock width. The padding keeps one reading column in
   the middle of a wide tablet, and is plain 16px on a phone. */
.ask-ai-panel {
  --column-pad: max(16px, calc((100% - 46rem) / 2));
  position: fixed;
  inset: 0;
  z-index: calc(var(--vp-z-index-sidebar) + 10);
  display: flex;
  flex-direction: column;
  background: var(--vp-c-bg);
}
.ask-ai-panel.docked {
  inset: 0 0 0 auto;
  z-index: var(--vp-z-index-nav);
  width: var(--ask-ai-dock);
  border-inline-start: 1px solid var(--vp-c-divider);
}
.panel-header {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  height: var(--vp-nav-height, 64px);
  padding-inline: var(--column-pad);
  border-bottom: 1px solid var(--vp-c-divider);
}
.panel-header h2 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 auto 0 0;
  padding: 0;
  border: 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.4;
}
.panel-header h2 svg {
  width: 15px;
  height: 15px;
  fill: var(--vp-c-brand-1);
}
.beta {
  padding: 1px 6px;
  border-radius: 8px;
  background: var(--vp-c-default-soft);
  color: var(--vp-c-text-2);
  font-size: 11px;
  font-weight: 500;
}
.header-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  padding: 4px 8px;
  border-radius: 6px;
  color: var(--vp-c-text-2);
  font-size: 13px;
}
.header-button:hover:not(:disabled) {
  background: var(--vp-c-default-soft);
  color: var(--vp-c-text-1);
}
.header-button:disabled {
  opacity: 0.5;
}
.close {
  min-width: 32px;
}
.close svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
}
.panel-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--vp-c-text-3) transparent;
  padding: 16px var(--column-pad);
  font-size: 14px;
}
.intro {
  margin: 0 0 12px;
  color: var(--vp-c-text-2);
  line-height: 1.6;
}
.starters {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.starters button {
  width: 100%;
  padding: 8px 12px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  text-align: left;
  color: var(--vp-c-text-1);
  line-height: 1.4;
}
.starters button:hover:not(:disabled) {
  border-color: var(--vp-c-brand-1);
}
.panel-footer {
  flex-shrink: 0;
  padding: 12px var(--column-pad) max(10px, env(safe-area-inset-bottom));
  border-top: 1px solid var(--vp-c-divider);
}
.composer {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 6px 6px 6px 12px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--vp-c-bg-soft);
}
.composer:focus-within {
  border-color: var(--vp-c-brand-1);
}
.composer textarea {
  flex: 1;
  min-width: 0;
  resize: none;
  padding: 6px 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--vp-c-text-1);
  font: inherit;
  font-size: 14px;
  line-height: 1.5;
}
/* Under 16px, iOS Safari zooms the page when the field takes focus. */
@media (pointer: coarse) {
  .composer textarea {
    font-size: 16px;
  }
}
.commands {
  position: absolute;
  right: 0;
  bottom: calc(100% + 6px);
  left: 0;
  z-index: 1;
  max-height: min(16rem, 40dvh);
  margin: 0;
  padding: 4px 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-elv);
  box-shadow: var(--vp-shadow-3);
  list-style: none;
}
.commands li {
  display: grid;
  gap: 1px;
  padding: 6px 12px;
  cursor: pointer;
}
.commands li[aria-selected='true'] {
  background: var(--vp-c-default-soft);
}
.command-line {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.commands code,
.help code {
  padding: 0;
  background: none;
  color: var(--vp-c-text-1);
  font-size: 13px;
  font-weight: 600;
}
.command-args {
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
  color: var(--vp-c-text-3);
}
.command-description {
  font-size: 13px;
  line-height: 1.4;
  color: var(--vp-c-text-2);
}
.command-error {
  margin: 6px 2px 0;
  font-size: 13px;
  line-height: 1.4;
  color: var(--vp-c-warning-1);
}
.help {
  margin-top: 16px;
  padding: 12px 14px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--vp-c-bg-soft);
  font-size: 14px;
  line-height: 1.6;
  color: var(--vp-c-text-2);
}
.help-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.help h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}
.help p {
  margin: 6px 0 0;
}
.help dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 14px;
  margin: 8px 0 0;
}
.help dt {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.help dd {
  margin: 0;
}
.send {
  min-height: 32px;
  padding: 6px 12px;
  border-radius: 8px;
  background: var(--vp-button-brand-bg);
  color: var(--vp-button-brand-text);
  font-size: 13px;
  font-weight: 600;
}
.send:hover:not(:disabled) {
  background: var(--vp-button-brand-hover-bg);
  color: var(--vp-button-brand-hover-text);
}
.send:disabled {
  opacity: 0.4;
}
.resting {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 14px;
  color: var(--vp-c-text-2);
}
.resting button {
  color: var(--vp-c-brand-1);
  font-weight: 600;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.footer-line {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 6px;
}
.fine {
  margin: 0;
  font-size: 12px;
  color: var(--vp-c-text-3);
}
.meter {
  position: relative;
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 6px;
  color: var(--vp-c-text-3);
}
.meter.warn {
  color: var(--vp-c-warning-1);
}
.meter-bar {
  position: relative;
  width: 56px;
  height: 3px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--vp-c-default-soft);
  cursor: pointer;
}
.meter-fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: currentColor;
}
.meter-label {
  font-size: 12px;
  color: inherit;
  white-space: nowrap;
}
.meter-label:hover {
  color: var(--vp-c-text-1);
}
.meter-popover {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 0;
  z-index: 1;
  width: min(280px, calc(100vw - 32px));
  padding: 10px 12px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-elv);
  box-shadow: var(--vp-shadow-3);
  color: var(--vp-c-text-2);
  font-size: 13px;
  line-height: 1.5;
}
.meter-popover p {
  margin: 0 0 8px;
}
.meter-popover button {
  color: var(--vp-c-brand-1);
  font-weight: 600;
}
.meter-popover button:disabled {
  color: var(--vp-c-text-3);
}
.cost-line {
  margin: -8px 0 16px;
  font-size: 12px;
  color: var(--vp-c-text-3);
}
.cost-line a {
  color: var(--vp-c-text-2);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.cost-line a:hover {
  color: var(--vp-c-brand-1);
}
.condensed,
.condensing {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin: 4px 0 16px;
  font-size: 12px;
  color: var(--vp-c-text-3);
}
.condensed button {
  color: var(--vp-c-brand-1);
  font-weight: 600;
}
.earlier {
  opacity: 0.85;
}
</style>
