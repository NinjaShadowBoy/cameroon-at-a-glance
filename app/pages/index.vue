<script setup lang="ts">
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
const event = computed(() => all.value.find(e => e.id === selected.value))

const ICON = { positive: 'i-lucide-sun', negative: 'i-lucide-flame', neutral: 'i-lucide-orbit' } as const
const groups = computed(() => [{ id: 'events', items: all.value.map(e => ({ label: pick(e.title), suffix: date(e), ...(e.photo ? { avatar: { src: `/photos/${e.photo.key}-s.webp`, loading: 'lazy' as const } } : { icon: ICON[e.side] }), onSelect: () => { searching.value = false; selected.value = e.id } })) }])
defineShortcuts({ meta_k: () => { searching.value = !searching.value } })
</script>

<template>
  <div class="fixed inset-0 overflow-hidden bg-[#03040a] text-white">
    <ClientOnly>
      <div v-if="error" class="grid h-full place-items-center p-6"><UEmpty variant="naked" icon="i-lucide-satellite-dish" :title="t('loadError')" :actions="[{ label: t('retry'), onClick: () => refresh() }]" /></div>
      <EventList v-else-if="data && flat" :events="all" />
      <LazySpaceTime v-else-if="data" ref="space" v-model:selected="selected" :events="all" :links="data.links" :now="Date.parse(data.generated)" @failed="flat = true" />
    </ClientOnly>

    <header class="pointer-events-none absolute z-10 inset-x-0 top-0 flex items-center gap-1 px-4 pt-3 sm:px-7 sm:pt-5">
      <h1 class="mr-auto text-xl font-extrabold leading-6 tracking-tight [text-shadow:0_1px_10px_#03040a] sm:text-3xl">{{ t('title') }}</h1>
      <UButton class="pointer-events-auto" icon="i-lucide-search" color="neutral" variant="ghost" size="xl" :aria-label="t('search')" @click="searching = true" />
      <UButton class="pointer-events-auto" icon="i-lucide-info" color="neutral" variant="ghost" size="xl" :aria-label="t('about.title')" @click="about = true" />
      <UButton class="pointer-events-auto" :to="{ path: switchPath(locale === 'fr' ? 'en' : 'fr'), query: route.query }" color="neutral" variant="ghost" size="xl" :label="locale === 'fr' ? 'EN' : 'FR'" :aria-label="locale === 'fr' ? 'English' : 'Français'" />
    </header>

    <div class="pointer-events-none absolute inset-y-0 left-0 hidden w-[62vw] bg-linear-to-r from-[#03040a]/85 via-[#03040a]/55 to-transparent transition-opacity duration-500 sm:block" :class="event ? 'opacity-100' : 'opacity-0'" />
    <Transition mode="out-in" enter-from-class="opacity-0 translate-y-4" enter-active-class="transition duration-500 delay-300 ease-out" leave-to-class="opacity-0" leave-active-class="transition duration-150">
      <div v-if="event && data && !flat" :key="event.id" class="absolute inset-x-0 bottom-0 max-h-[54dvh] overflow-y-auto bg-linear-to-t from-[#03040a] via-[#03040a]/85 to-transparent px-5 pb-4 pt-10 sm:inset-x-auto sm:bottom-auto sm:left-7 sm:top-1/2 sm:max-h-[80dvh] sm:w-[min(27rem,42vw)] sm:-translate-y-1/2 sm:bg-none sm:p-0">
        <EventCaption :event="event" :events="all" :links="data.links" @select="selected = $event" @close="selected = null" @step="space?.step($event)" />
      </div>
    </Transition>

    <UModal v-model:open="searching" :title="t('search')" :description="t('searchHint')">
      <template #content>
        <UCommandPalette :groups="groups" :placeholder="t('searchHint')" :fuse="{ resultLimit: 30, fuseOptions: { ignoreLocation: true, threshold: 0.2, ignoreDiacritics: true } }" class="h-96" close @update:open="searching = $event" />
      </template>
    </UModal>
    <UModal v-model:open="about" :title="t('about.title')" :description="t('about.what')">
      <template #body>
        <div class="space-y-4"><p v-for="k in ['lanes', 'held', 'auto', 'licences']" :key="k">{{ t(`about.${k}`, { held: data?.held ?? 0 }) }}</p></div>
      </template>
    </UModal>
  </div>
</template>
