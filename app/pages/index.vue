<script setup lang="ts">
import { THEMES, type Theme } from '#shared/themes'
const { t, locale } = useI18n()
const switchPath = useSwitchLocalePath()
const route = useRoute(), router = useRouter()
const { data, error, refresh } = useEvents()
const { pick, date } = useTimeline()

const space = useTemplateRef<{ step: (d: 1 | -1) => void }>('space')
const searching = ref(false), about = ref(false), flat = ref(false)
const all = computed(() => data.value?.events ?? [])
const selected = computed({
  get: () => typeof route.query.e === 'string' && all.value.some(e => e.id === route.query.e) ? route.query.e : null,
  set: (id) => { if (id !== selected.value) router.replace({ query: { ...route.query, e: id ?? undefined } }) }
})
const theme = computed({
  get: () => THEMES.find(t => t === route.query.t) ?? null,
  set: (v) => { router.replace({ query: { ...route.query, t: v ?? undefined, e: v && event.value && event.value.theme !== v ? undefined : route.query.e } }) }
})
const only = computed(() => theme.value ? new Set(all.value.filter(e => e.theme === theme.value).map(e => e.id)) : null)
const GLYPH: Record<Theme, string> = { politics: 'i-lucide-landmark', economy: 'i-lucide-coins', conflict: 'i-lucide-shield-alert', society: 'i-lucide-users', science: 'i-lucide-atom', culture: 'i-lucide-drama', sport: 'i-lucide-trophy', disaster: 'i-lucide-triangle-alert' }
const themes = computed(() => [null, ...THEMES].map(v => ({ label: t(`theme.${v ?? 'all'}`), icon: v ? GLYPH[v] : 'i-lucide-sparkles', type: 'checkbox' as const, checked: theme.value === v, onSelect: () => { theme.value = v } })))
/** Following a link or a search result out of the theme lifts the filter. */
function open(id: string) { router.replace({ query: { ...route.query, e: id, t: !only.value || only.value.has(id) ? route.query.t : undefined } }) }
const event = computed(() => all.value.find(e => e.id === selected.value))

const ICON = { positive: 'i-lucide-sun', negative: 'i-lucide-flame', neutral: 'i-lucide-orbit' } as const
const groups = computed(() => [{ id: 'events', items: all.value.map(e => ({ label: pick(e.title), suffix: date(e), ...(e.photo ? { avatar: { src: `/photos/${e.photo.key}-s.webp`, loading: 'lazy' as const } } : { icon: ICON[e.side] }), onSelect: () => { searching.value = false; open(e.id) } })) }])
defineShortcuts({ meta_k: () => { searching.value = !searching.value } })
</script>

<template>
  <div class="fixed inset-0 overflow-hidden bg-[#03040a] text-white">
    <ClientOnly>
      <div v-if="error" class="grid h-full place-items-center p-6"><UEmpty variant="naked" icon="i-lucide-satellite-dish" :title="t('loadError')" :actions="[{ label: t('retry'), onClick: () => refresh() }]" /></div>
      <EventList v-else-if="data && flat" :events="only ? all.filter(e => only!.has(e.id)) : all" />
      <LazySpaceTime v-else-if="data" ref="space" v-model:selected="selected" :events="all" :links="data.links" :only="only" :now="Date.parse(data.generated)" @failed="flat = true" />
    </ClientOnly>

    <header class="pointer-events-none absolute z-10 inset-x-0 top-0 flex items-center gap-1 px-4 pt-3 sm:px-7 sm:pt-5">
      <h1 class="mr-auto text-xl font-extrabold leading-6 tracking-tight [text-shadow:0_1px_10px_#03040a] sm:text-3xl">{{ t('title') }}</h1>
      <UDropdownMenu :items="themes" size="xl" :content="{ align: 'end' }">
        <UButton class="pointer-events-auto" :icon="theme ? GLYPH[theme] : 'i-lucide-list-filter'" color="neutral" :variant="theme ? 'soft' : 'ghost'" size="xl" :label="theme ? t(`theme.${theme}`) : undefined" :ui="{ label: 'max-sm:hidden' }" :aria-label="t('themes')" />
      </UDropdownMenu>
      <UButton class="pointer-events-auto" icon="i-lucide-search" color="neutral" variant="ghost" size="xl" :aria-label="t('search')" @click="searching = true" />
      <UButton class="pointer-events-auto" icon="i-lucide-info" color="neutral" variant="ghost" size="xl" :aria-label="t('about.title')" @click="about = true" />
      <UButton class="pointer-events-auto" :to="{ path: switchPath(locale === 'fr' ? 'en' : 'fr'), query: route.query }" color="neutral" variant="ghost" size="xl" :label="locale === 'fr' ? 'EN' : 'FR'" :aria-label="locale === 'fr' ? 'English' : 'Français'" />
    </header>

    <div class="pointer-events-none absolute inset-y-0 left-0 hidden w-[62vw] bg-linear-to-r from-[#03040a]/85 via-[#03040a]/55 to-transparent transition-opacity duration-500 sm:block" :class="event ? 'opacity-100' : 'opacity-0'" />
    <Transition mode="out-in" enter-from-class="opacity-0 translate-y-4" enter-active-class="transition duration-500 delay-300 ease-out" leave-to-class="opacity-0" leave-active-class="transition duration-150">
      <div v-if="event && data && !flat" :key="event.id" class="absolute inset-x-0 bottom-0 max-h-[54dvh] overflow-y-auto bg-linear-to-t from-[#03040a] via-[#03040a]/85 to-transparent px-5 pb-4 pt-10 sm:inset-x-auto sm:bottom-auto sm:left-7 sm:top-1/2 sm:max-h-[80dvh] sm:w-[min(27rem,42vw)] sm:-translate-y-1/2 sm:bg-none sm:p-0">
        <EventCaption :event="event" :events="all" :links="data.links" @select="open" @close="selected = null" @step="space?.step($event)" />
      </div>
    </Transition>

    <UModal v-model:open="searching" :title="t('search')" :description="t('searchHint')">
      <template #content>
        <UCommandPalette :groups="groups" :placeholder="t('searchHint')" :fuse="{ resultLimit: 30, fuseOptions: { ignoreLocation: true, threshold: 0.2, ignoreDiacritics: true } }" class="h-96" close @update:open="searching = $event" />
      </template>
    </UModal>
    <UModal v-model:open="about" :title="t('title')" :description="t('about.stars')" :ui="{ description: 'text-base text-white/80' }">
      <template #body><p class="text-lg text-balance">{{ t('about.future') }}</p></template>
    </UModal>
  </div>
</template>
