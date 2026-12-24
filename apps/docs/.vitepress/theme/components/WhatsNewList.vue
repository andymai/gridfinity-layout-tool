<script setup lang="ts">
import { KIND_LABELS } from '../../whatsNew';
import { data as months } from '../whatsNew.data';

function displayDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
}
</script>

<template>
  <section v-for="month in months" :key="month.id" class="docs-whats-new-month">
    <h2 :id="month.id" tabindex="-1">{{ month.label }}</h2>
    <article v-for="entry in month.entries" :key="entry.id" class="docs-whats-new-entry">
      <h3 :id="entry.id" tabindex="-1">{{ entry.title }}</h3>
      <p class="docs-whats-new-meta">
        <time :datetime="entry.date">{{ displayDate(entry.date) }}</time>
        <span v-if="entry.kind" class="docs-whats-new-kind">{{ KIND_LABELS[entry.kind] }}</span>
      </p>
      <p v-if="entry.body">{{ entry.body }}</p>
    </article>
  </section>
</template>

<style scoped>
.docs-whats-new-meta {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  margin-top: 0.25rem;
  color: var(--vp-c-text-2);
  font-size: 0.875rem;
}

.docs-whats-new-kind {
  padding: 0 0.5rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
}
</style>
