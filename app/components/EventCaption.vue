<script setup lang="ts">
import type { Link, TimelineEvent } from '#shared/types'

const props = defineProps<{ event: TimelineEvent, events: TimelineEvent[], links: Link[] }>()
defineEmits<{ select: [id: string], close: [], step: [d: 1 | -1] }>()
const { t } = useI18n()
const { pick, other, date } = useTimeline()

const outlets = computed(() => [...new Map(props.event.sources.filter(s => /^https?:\/\//.test(s.url)).map(s => [s.name, s])).values()].slice(0, 5))
const note = computed(() => pick(props.event.note ?? (props.event.origin === 'seed' ? props.event.reason : undefined)))
const related = computed(() => {
  const by = new Map(props.events.map(e => [e.id, e]))
  return props.links.flatMap(l => l.a === props.event.id ? [l.b] : l.b === props.event.id ? [l.a] : []).map(i => by.get(i)).filter(e => !!e).sort((a, b) => b.score - a.score).slice(0, 3)
})
</script>

<template>
  <article class="text-white" aria-live="polite">
    <p class="text-white/70">{{ date(event) }}<span v-if="event.origin === 'seed' && !outlets.length" class="text-white/50"> · {{ t('ai') }}</span></p>
    <h2 class="mt-1 text-2xl font-bold leading-tight text-balance sm:text-4xl" :class="pick(event.title).length > 90 ? 'sm:text-2xl!' : ''" :lang="other(event.title) ?? undefined">{{ pick(event.title) }}</h2>
    <p v-if="note" class="mt-3 max-w-prose text-white/80">{{ note }}</p>

    <ul v-if="related.length" class="mt-4">
      <li v-for="r in related" :key="r.id">
        <button type="button" class="flex min-h-11 w-full cursor-pointer items-center gap-2.5 text-left font-semibold hover:underline" @click="$emit('select', r.id)">
          <UIcon name="i-lucide-zap" class="size-4 flex-none text-sky-200" /><span class="line-clamp-2">{{ pick(r.short ?? r.title) }}</span>
        </button>
      </li>
    </ul>

    <p class="mt-4 flex flex-wrap gap-x-4 gap-y-1">
      <a v-for="s in outlets" :key="s.url" :href="s.url" target="_blank" rel="noopener noreferrer nofollow" class="inline-flex min-h-8 items-center underline decoration-white/40 underline-offset-4 hover:decoration-white">{{ s.name.replace(/^\w+\.wikipedia\.org$/, 'Wikipedia') }}</a>
    </p>
    <p v-if="event.photo" class="mt-2 text-[13px] text-white/50"><a :href="event.photo.url" target="_blank" rel="noopener noreferrer" class="hover:underline">{{ event.photo.of ? `${pick(event.photo.of)}. ` : '' }}{{ t('photo') }} {{ event.photo.by }}, {{ event.photo.licence }}</a></p>

    <div class="-ml-2 mt-3 flex gap-1">
      <UButton icon="i-lucide-arrow-up" color="neutral" variant="ghost" size="xl" :aria-label="t('later')" @click="$emit('step', -1)" />
      <UButton icon="i-lucide-arrow-down" color="neutral" variant="ghost" size="xl" :aria-label="t('earlier')" @click="$emit('step', 1)" />
      <UButton icon="i-lucide-x" color="neutral" variant="ghost" size="xl" :aria-label="t('close')" @click="$emit('close')" />
    </div>
  </article>
</template>
