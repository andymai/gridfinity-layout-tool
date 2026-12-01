<script setup lang="ts">
import { computed, ref, useId, watchEffect } from 'vue';
import type { RequestAnswer } from '@/agent/client/session';
import type { ChangeLink } from '../askAi/reads';
import { allowReadsForChat, readsAllowedForChat, readsGoWithoutCard } from '../askAi/readsConsent';
import type { ReaderRequest } from '../askAi/useAskAi';

const props = defineProps<{ request: ReaderRequest }>();
const emit = defineEmits<{ answer: [answer: RequestAnswer] }>();

const headingId = useId();
const reads = computed(() => props.request.calls.filter((call) => call.kind !== 'change'));
// A set that went back at once (refused, or one of several) asks the reader nothing.
const changes = computed(() =>
  props.request.calls.filter((call) => call.kind === 'change' && call.settled === undefined)
);
const readable = computed(() => reads.value.some((call) => !call.unavailable));
const change = computed(
  () => changes.value.find((call) => !call.unavailable && call.data !== null) ?? null
);
const link = computed(() => (change.value?.data as ChangeLink | null)?.link ?? null);
const busy = computed(() => props.request.state !== 'asking');
// Reads and changes each take their own yes: the reads come first, so opening
// the changes never shares data that the reader did not allow. Reads that the
// reader allowed for this chat go without asking; the choice as the card first
// showed holds while it waits.
const allowedBefore = readsAllowedForChat();
const readsAnswer = ref<boolean | null>(allowedBefore ? true : null);
const silent = computed(() =>
  readsGoWithoutCard({
    allowed: allowedBefore,
    loading: props.request.state === 'loading',
    readable: readable.value,
    opensChanges: link.value !== null,
  })
);
let answered = false;
watchEffect(() => {
  if (!silent.value || props.request.state !== 'asking' || answered) return;
  answered = true;
  emit('answer', { reads: true });
});

function answerReads(allow: boolean): void {
  if (allow) allowReadsForChat();
  if (link.value) readsAnswer.value = allow;
  else emit('answer', { reads: allow });
}

// aria-disabled does not stop a link, so a click while the answer goes out opens nothing.
function openChanges(event: MouseEvent): void {
  if (busy.value) {
    event.preventDefault();
    return;
  }
  answerChanges(true);
}

// A middle click opens the link in a new tab through auxclick, not click.
function openChangesAux(event: MouseEvent): void {
  if (event.button === 1) openChanges(event);
}

function answerChanges(open: boolean): void {
  emit('answer', {
    ...(readable.value ? { reads: readsAnswer.value === true } : {}),
    changes: open,
  });
}
</script>

<template>
  <section v-if="!silent" class="reader-request" role="group" :aria-labelledby="headingId">
    <h3 :id="headingId">
      {{
        changes.length > 0
          ? 'Ask AI suggests changes to your layout'
          : 'Ask AI wants to read your saved data'
      }}
    </h3>
    <p v-if="request.state === 'loading'" class="hint">Reading your data in this browser…</p>
    <template v-else>
      <template v-if="changes.length > 0">
        <p v-for="call in changes" :key="call.id" class="title">{{ call.title }}</p>
        <p v-if="link" class="hint">
          They open in the Layout Tool in a new tab. It shows them on your layout, and you apply
          them there. One Undo reverts them.
        </p>
        <p v-else class="unavailable">
          This browser has no layout of yours to change, for example in a private window.
        </p>
      </template>
      <template v-if="reads.length > 0">
        <p class="hint">To answer, it needs this from the Layout Tool in this browser:</p>
        <ul class="calls">
          <li v-for="call in reads" :key="call.id">
            <span class="title">{{ call.title }}</span>
            <span v-if="call.unavailable" class="unavailable">
              This browser could not read it, for example in a private window.
            </span>
            <details v-else-if="call.preview">
              <summary>What it shares</summary>
              <pre>{{ call.preview }}</pre>
            </details>
          </li>
        </ul>
        <p v-if="readable" class="note">
          If you allow it, this goes to Anthropic, which runs the AI model. Later answers in this
          chat use it too, and later reads in this chat go without asking, until you start a new
          chat.
          <a href="/docs/introduction/your-data#ask-ai">Your data and privacy</a>
        </p>
        <p v-if="readable && readsAnswer === false" class="note">Not shared.</p>
      </template>
      <div class="buttons">
        <template v-if="readable && readsAnswer === null">
          <button type="button" class="allow" :disabled="busy" @click="answerReads(true)">
            Allow for this chat
          </button>
          <button type="button" class="deny" :disabled="busy" @click="answerReads(false)">
            Not now
          </button>
        </template>
        <template v-else-if="link">
          <a
            class="allow"
            :href="link"
            target="_blank"
            rel="noopener"
            :aria-disabled="busy"
            @click="openChanges"
            @auxclick="openChangesAux"
          >
            Open in the app
          </a>
          <button type="button" class="deny" :disabled="busy" @click="answerChanges(false)">
            Don't apply
          </button>
        </template>
        <button v-else type="button" class="deny" :disabled="busy" @click="emit('answer', {})">
          Continue without it
        </button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.reader-request {
  margin: 8px 0 12px;
  padding: 12px 14px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-soft);
  font-size: 14px;
}
h3 {
  margin: 0 0 4px;
  font-size: 14px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}
.hint,
.note {
  margin: 4px 0;
  color: var(--vp-c-text-2);
}
.note {
  font-size: 13px;
}
.note a {
  color: var(--vp-c-brand-1);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.calls {
  margin: 8px 0;
  padding: 0;
  list-style: none;
}
.calls li {
  padding: 6px 0;
  border-top: 1px solid var(--vp-c-divider);
}
.calls li:first-child {
  border-top: none;
}
.title {
  display: block;
  font-weight: 500;
  color: var(--vp-c-text-1);
}
.unavailable {
  display: block;
  font-size: 13px;
  color: var(--vp-c-text-2);
}
details summary {
  cursor: pointer;
  font-size: 13px;
  color: var(--vp-c-text-2);
}
pre {
  max-height: 180px;
  margin: 6px 0 0;
  padding: 8px;
  overflow: auto;
  border-radius: 6px;
  background: var(--vp-c-bg);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}
.buttons button,
.buttons a {
  display: inline-flex;
  align-items: center;
  min-height: 34px;
  text-decoration: none;
  padding: 0 14px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 500;
}
.allow {
  background: var(--vp-button-brand-bg);
  color: var(--vp-button-brand-text);
}
.allow:hover:not(:disabled) {
  background: var(--vp-button-brand-hover-bg);
  color: var(--vp-button-brand-hover-text);
}
.deny {
  border: 1px solid var(--vp-c-divider);
  color: var(--vp-c-text-1);
}
.deny:hover:not(:disabled) {
  border-color: var(--vp-c-text-3);
}
.buttons button:disabled {
  opacity: 0.6;
  cursor: default;
}
.buttons button:focus-visible {
  outline: 2px solid var(--vp-c-text-1);
  outline-offset: 2px;
}
</style>
