<script setup lang="ts">
const props = defineProps<{ id: string; alt: string }>();

// Inlined rather than linked, so the lines take the page's text color in either theme.
const files = import.meta.glob<string>('../../../diagrams/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const svg = files[`../../../diagrams/${props.id}.svg`];
if (svg === undefined)
  throw new Error(`<Diagram id="${props.id}"> has no diagrams/${props.id}.svg`);
</script>

<template>
  <figure class="docs-diagram" role="img" :aria-label="alt" v-html="svg" />
</template>
