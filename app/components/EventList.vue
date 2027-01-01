<script setup lang="ts">
import type { TimelineEvent } from '#shared/types'

/** Plain list for browsers without 3D graphics. */
const props = defineProps<{ events: TimelineEvent[] }>()
const { t } = useI18n()
const { pick, date } = useTimeline()
const SIZE = 40, page = ref(1)
const rows = computed(() => props.events.toReversed().slice((page.value - 1) * SIZE, page.value * SIZE))
</script>

<template>
  <div class="absolute inset-0 overflow-y-auto pt-20">
    <ol class="mx-auto max-w-2xl px-5">
      <li v-for="e in rows" :key="e.id" class="py-3">
        <p class="text-sm text-white/60">{{ date(e) }} · {{ t(`lane.${e.side}`) }}</p>
        <a :href="e.sources[0]?.url" target="_blank" rel="noopener noreferrer nofollow" class="hover:underline" :class="e.score >= 55 ? 'text-xl font-bold' : ''">{{ pick(e.title) }}</a>
      </li>
    </ol>
    <UPagination v-model:page="page" :total="events.length" :items-per-page="SIZE" class="flex justify-center py-6" />
  </div>
</template>
