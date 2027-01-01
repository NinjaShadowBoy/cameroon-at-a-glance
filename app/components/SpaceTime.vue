<script setup lang="ts">
import type { Link, TimelineEvent } from '#shared/types'
import { around, DEPTH, LANES, START } from '~/space/place'
import { World, type Tag } from '~/space/world'

const props = defineProps<{ events: TimelineEvent[], links: Link[], now: number, only: Set<string> | null }>()
const selected = defineModel<string | null>('selected', { required: true })
const emit = defineEmits<{ failed: [] }>()
const { t, locale } = useI18n()
const { pick } = useTimeline()

const root = useTemplateRef('root'), canvas = useTemplateRef('canvas'), tags = useTemplateRef('tags')
const { width, height } = useElementSize(root)
const calm = usePreferredReducedMotion().value === 'reduce'
const year = ref(new Date(props.now).getUTCFullYear()), depth = ref(0), lane = ref(0), touched = ref(false), grabbing = ref(false)
const current = computed(() => ((Math.round(lane.value) % 3) + 3) % 3)
let world: World | undefined

onMounted(async () => {
  try { world = new World(canvas.value!, props.events, props.links, props.now, calm, { tags: drawTags, moved }) } catch (e) { console.error(e); emit('failed'); return }
  await until(() => width.value > 0 && height.value > 0).toBe(true)
  const fit = () => { world!.resize(width.value, height.value); if (selected.value) world!.focus(selected.value) }
  fit()
  watch([width, height], fit)
  marks.value = railMarks()
  world.start()
  if (selected.value) { world.selected = selected.value; touched.value = true }
  else {
    // arrive from the past, decelerating into today
    if (!calm) world.toTime(Date.UTC(1984, 0, 1), true)
    world.toTime(props.now)
  }
  if (props.only) world.filter(props.only)
})
onBeforeUnmount(() => world?.dispose())
useEventListener(document, 'visibilitychange', () => document.hidden ? world?.stop() : world?.start())

watch(selected, (id) => {
  if (!world) return
  if (id) { touched.value = true; world.selected = id; world.focus(id) } else world.blur()
})

watch(() => props.only, ids => { touched.value = true; world?.filter(ids) })

function moved(time: number, deep: number, at: number) {
  const y = new Date(time).getUTCFullYear(), z = Math.round(deep)
  if (y !== year.value) year.value = y
  if (Math.abs(z - depth.value) > 0) depth.value = Math.min(DEPTH, Math.max(0, z))
  if (Math.abs(at - lane.value) > 1e-4) lane.value = at
}

// ---- names: a fixed pool of elements moved directly, so flying never re-renders the page
const POOL = 14
const pen = document.createElement('canvas').getContext('2d')!
const widths = new Map<string, number>()
watch(locale, () => { widths.clear(); shown.fill('') })
const shown: string[] = Array.from({ length: POOL }, () => '')
function drawTags(all: Tag[]) {
  const els = tags.value?.children as HTMLCollectionOf<HTMLElement> | undefined
  if (!els) return
  const boxes: [number, number, number, number][] = [], small = width.value < 640, max = selected.value ? 0 : small ? 7 : POOL
  const said = new Set<string>(), planets = all.filter(g => g.star.e.photo && g.r > 12 && g.alpha > 0.3)
  let n = 0
  for (const g of all) {
    if (n >= max) break
    if (g.alpha < 0.3 || g.r < (small ? 7 : 8) || g.r > height.value * 0.45) continue
    // small stars stay anonymous until they are close or pointed at
    if ((!props.only && (g.star.e.origin === 'openalex' || (g.star.e.score < 38 && !g.star.e.photo && g.r < 26))) && g.star.e.id !== world?.hot) continue
    const size = g.r > 46 ? 17 : g.r > 20 ? 15 : 13
    let s = pick(g.star.e.short ?? g.star.e.title)
    if (s.length > 34) s = `${s.slice(0, 33).trimEnd()}…`
    if (said.has(s)) continue
    const key = `${size}${s}`
    let w = widths.get(key)
    if (!w) { pen.font = `600 ${size}px Archivo, sans-serif`; w = pen.measureText(s).width + 6; widths.set(key, w) }
    const x = g.x - w / 2, y = g.y + g.r + 7, b: typeof boxes[0] = [x, y, x + w, y + size + 6]
    if (x < 4 || x + w > width.value - (small ? 52 : 90) || y < 60 || y > height.value - 96 || boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue
    if (planets.some(o => o !== g && Math.hypot(Math.max(b[0], Math.min(o.x, b[2])) - o.x, Math.max(b[1], Math.min(o.y, b[3])) - o.y) < o.r)) continue
    boxes.push(b); said.add(s)
    const el = els[n]!
    if (shown[n] !== key) { shown[n] = key; el.textContent = s; el.style.fontSize = `${size}px` }
    el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`
    el.style.opacity = String(Math.min(1, g.alpha * 1.15))
    n++
  }
  for (; n < POOL; n++) if (els[n]!.style.opacity !== '0') els[n]!.style.opacity = '0'
}

// ---- gestures: up and down is time, sideways is another timeline
const fingers = new Map<number, { x: number, y: number }>()
let mode: '' | 'time' | 'lane' | 'pinch' = '', origin = { x: 0, y: 0 }, speed = 0, stamp = 0, gap = 0, travelled = 0
function down(ev: PointerEvent) {
  if (!world || ev.button) return
  root.value!.setPointerCapture(ev.pointerId)
  fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })
  if (fingers.size === 1) { mode = ''; origin = { x: ev.clientX, y: ev.clientY }; speed = 0; travelled = 0; stamp = ev.timeStamp; grabbing.value = true }
  else { mode = 'pinch'; const [a, b] = [...fingers.values()]; gap = Math.hypot(a!.x - b!.x, a!.y - b!.y) }
}
function move(ev: PointerEvent) {
  if (!world) return
  const box = root.value!.getBoundingClientRect(), f = fingers.get(ev.pointerId)
  if (!f) {
    if (ev.pointerType === 'mouse') { world.point(ev.clientX - box.left, ev.clientY - box.top); world.hot = world.hit(ev.clientX - box.left, ev.clientY - box.top, 6); root.value!.style.cursor = world.hot ? 'pointer' : '' }
    return
  }
  const dx = ev.clientX - f.x, dy = ev.clientY - f.y, dt = Math.max(1, ev.timeStamp - stamp)
  f.x = ev.clientX; f.y = ev.clientY; stamp = ev.timeStamp
  if (mode === 'pinch') {
    const [a, b] = [...fingers.values()]
    if (a && b) { const g = Math.hypot(a.x - b.x, a.y - b.y); world.slide((g - gap) * 0.25); gap = g }
    return
  }
  travelled = Math.max(travelled, Math.hypot(ev.clientX - origin.x, ev.clientY - origin.y))
  if (!mode) {
    if (travelled < 8) return
    mode = Math.abs(ev.clientX - origin.x) > Math.abs(ev.clientY - origin.y) ? 'lane' : 'time'
    touched.value = true; selected.value = null
  }
  const v = (mode === 'lane' ? dx : dy) / dt
  speed = speed * 0.6 + v * 0.4
  if (mode === 'lane') world.drag(-dx / width.value)
  else world.slide(-dy * 0.13)
}
function up(ev: PointerEvent) {
  if (!world || !fingers.delete(ev.pointerId)) return
  if (fingers.size) return
  grabbing.value = false
  const idle = ev.timeStamp - stamp > 90
  if (mode === 'lane') { const off = world.at.lane - Math.round(world.at.lane); world.settle(!idle && Math.abs(speed) > 0.25 ? -Math.sign(speed) : Math.abs(off) > 0.22 ? Math.sign(off) : 0) }
  else if (mode === 'time' && !idle) world.push(-speed * 130)
  else if (!mode) {
    const b = root.value!.getBoundingClientRect()
    selected.value = world.hit(ev.clientX - b.left, ev.clientY - b.top, ev.pointerType === 'mouse' ? 8 : 20)
  }
  mode = ''
}
let side = 0, rest = 0
function wheel(ev: WheelEvent) {
  if (!world) return
  const unit = ev.deltaMode ? 16 : 1, dx = (ev.shiftKey ? ev.deltaY : ev.deltaX) * unit, dy = ev.shiftKey ? 0 : ev.deltaY * unit
  touched.value = true
  if (Math.abs(dx) > Math.abs(dy) * 1.2) {
    if (ev.timeStamp - rest < 650) { if (Math.abs(dx) > 4) rest = Math.max(rest, ev.timeStamp - 500); return }
    side += dx
    if (Math.abs(side) > 50) { turn(Math.sign(side)); side = 0; rest = ev.timeStamp }
  } else if (dy) { side = 0; selected.value = null; world.push(dy * 0.32) }
}
function turn(d: number) { touched.value = true; selected.value = null; world?.turn(d) }
function step(d: 1 | -1) { const id = world?.step(d); if (id) selected.value = id }
useEventListener('keydown', (ev: KeyboardEvent) => {
  if (ev.defaultPrevented || ev.metaKey || ev.ctrlKey || ev.altKey || (ev.target as HTMLElement).closest?.('input,textarea,[role=dialog]')) return
  const act: Record<string, () => void> = { ArrowRight: () => turn(1), ArrowLeft: () => turn(-1), ArrowDown: () => step(1), ArrowUp: () => step(-1), Escape: () => { selected.value = null }, Home: () => world?.toTime(props.now), End: () => world?.toTime(START) }
  if (act[ev.key]) { ev.preventDefault(); act[ev.key]!() }
})
defineExpose({ step })

// ---- time rail
const marks = ref<{ y: number, at: number }[]>([])
const railMarks = () => {
  const out: { y: number, at: number }[] = []
  for (const y of [1884, 2020, 2010, 2000, 1990, 1980, 1960, 1940, 1920, 1900, 1970, 1950]) {
    const at = world!.depthOf(Date.UTC(y, 0, 1)) / DEPTH
    if (out.every(o => Math.abs(o.at - at) > 0.055) && at > 0.03) out.push({ y, at })
  }
  return out
}
const rail = (ev: Event) => { touched.value = true; selected.value = null; world?.toTime(world.timeAt(Number((ev.target as HTMLInputElement).value) - 13), true) }
const offset = (i: number) => around(i, lane.value)
</script>

<template>
  <div
    ref="root" class="absolute inset-0 touch-none overflow-hidden select-none" :class="grabbing ? 'cursor-grabbing' : 'cursor-grab'"
    @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @wheel.prevent="wheel"
  >
    <canvas ref="canvas" class="block size-full" :aria-label="t('sky')" role="img" />
    <div ref="tags" aria-hidden="true" class="pointer-events-none absolute inset-0">
      <span v-for="i in POOL" :key="i" class="absolute left-0 top-0 whitespace-nowrap font-semibold leading-none text-white opacity-0 [text-shadow:0_1px_8px_#03040a,0_0_2px_#03040a]" />
    </div>
  </div>

  <!-- time -->
  <div class="absolute bottom-28 right-0 top-20 w-14 sm:w-20" :class="selected ? 'max-sm:hidden' : ''">
    <div class="pointer-events-none absolute inset-y-0 right-3 w-px bg-white/25 sm:right-5" />
    <span v-for="m in marks" :key="m.y" class="pointer-events-none absolute right-5 -translate-y-1/2 text-[13px] tabular-nums text-white/45 transition-opacity sm:right-8" :class="Math.abs(m.at - depth / DEPTH) < 0.05 ? 'opacity-0' : ''" :style="{ top: `${m.at * 100}%` }">{{ m.y }}</span>
    <div class="pointer-events-none absolute right-3 flex -translate-y-1/2 translate-x-1/2 items-center sm:right-5" :style="{ top: `${depth / DEPTH * 100}%` }">
      <span class="absolute right-5 text-xl font-bold tabular-nums text-white [text-shadow:0_1px_8px_#03040a] sm:text-2xl">{{ year }}</span>
      <span class="size-3 rounded-full bg-white shadow-[0_0_14px_3px_rgb(255_255_255/.6)]" />
    </div>
    <input type="range" min="0" :max="DEPTH" :value="depth" :aria-label="t('time')" :aria-valuetext="String(year)" class="absolute inset-0 m-0 size-full cursor-ns-resize opacity-0 [writing-mode:vertical-lr]" @input="rail">
  </div>

  <!-- timelines -->
  <nav class="pointer-events-none absolute inset-x-0 bottom-0 h-20 overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_15%,#000_85%,transparent)]" :class="selected ? 'max-sm:hidden' : ''" :aria-label="t('timelines')">
    <button
      v-for="(l, i) in LANES" :key="l" type="button" class="pointer-events-auto absolute left-1/2 top-3 h-12 cursor-pointer px-4 text-xl font-bold text-white outline-none focus-visible:underline sm:text-2xl"
      :aria-current="i === current" :style="{ transform: `translateX(calc(-50% + ${offset(i) * Math.min(width * 0.36, 260)}px)) scale(${1 - Math.min(1, Math.abs(offset(i))) * 0.28})`, opacity: Math.max(0, 1 - Math.abs(offset(i)) * 0.55) }"
      @click="turn(Math.round(offset(i)))"
    >{{ t(`lane.${l}`) }}</button>
  </nav>

  <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition-opacity duration-700 delay-1000" leave-active-class="transition-opacity duration-300">
    <p v-if="!touched" class="pointer-events-none absolute inset-x-16 bottom-20 text-center text-balance text-white/75">{{ t(width < 720 ? 'hint.touch' : 'hint.mouse') }}</p>
  </Transition>
</template>
