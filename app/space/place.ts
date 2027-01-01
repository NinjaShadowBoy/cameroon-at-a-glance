import { scaleLinear } from 'd3-scale'
import type { Lane, TimelineEvent } from '#shared/types'

/** Order on the ring: swiping always reaches another timeline. */
export const LANES: Lane[] = ['positive', 'negative', 'neutral']
/** Length of the whole journey and distance between neighbouring timelines, in scene units. */
export const DEPTH = 1500, SPAN = 150
export const START = Date.UTC(1884, 0, 1)

export interface Star { e: TimelineEvent, lane: number, t: number, x: number, y: number, z: number, r: number }

/** Middle of the stated period, so a year-only event does not pretend to be 1 January. */
export function timeOf(e: Pick<TimelineEvent, 'date' | 'precision'>) {
  if (e.date.length > 10) return Date.parse(e.date)
  const [y, m, d] = e.date.split('-').map(Number) as [number, number?, number?]
  return e.precision === 'year' ? Date.UTC(y, 6, 1) : e.precision === 'month' ? Date.UTC(y, (m ?? 1) - 1, 15) : Date.UTC(y, (m ?? 1) - 1, d ?? 1, 12)
}

/**
 * Time to distance from today: 0 is now, DEPTH is 1884. Busy years get more room
 * (square root of their event count); order is kept and dates stay exact within a year.
 */
export function depthScale(events: TimelineEvent[], now: number) {
  const first = new Date(START).getUTCFullYear(), last = new Date(now).getUTCFullYear(), count = new Map<number, number>()
  for (const e of events) { const y = new Date(timeOf(e)).getUTCFullYear(); count.set(y, (count.get(y) ?? 0) + 1) }
  const domain = [START], range = [0]
  for (let y = first; y <= last; y++) {
    const from = Date.UTC(y, 0, 1), to = Math.min(Date.UTC(y + 1, 0, 1), now)
    if (to <= from) break
    domain.push(to)
    range.push(range.at(-1)! + (1 + 0.9 * Math.sqrt(count.get(y) ?? 0)) * Math.max((to - from) / 31_536e6, 0.02))
  }
  const total = range.at(-1)!
  return scaleLinear().domain(domain).range(range.map(r => DEPTH * (1 - r / total))).clamp(true)
}

export const sizeOf = (score: number) => 0.3 + 3.3 * (score / 100) ** 2

/**
 * Puts every event at the depth of its date, around the flight path and never on it.
 * Big events sit close in; small ones drift outwards until they have room. Same input, same sky.
 */
export function place(events: TimelineEvent[], depth: (t: number) => number, portrait: boolean): Star[] {
  const out: Star[] = [], grid = new Map<string, Star[]>(), CELL = 8
  // a picture needs room to be recognised, so photo nodes have a minimum size
  const sx = portrait ? 0.62 : 1.35, sy = portrait ? 1.15 : 0.72
  const sorted = [...events].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  sorted.forEach((e, i) => {
    const t = timeOf(e), z = depth(t), r = e.photo ? Math.max(1.25, sizeOf(e.score) * 1.15) : sizeOf(e.score), lane = LANES.indexOf(e.side), cell = Math.floor(z / CELL)
    const near = [-1, 0, 1].flatMap(d => grid.get(`${lane}:${cell + d}`) ?? [])
    for (let n = 0; ; n++) {
      // golden angle: consecutive tries land far apart
      const a = i * 2.39996 + n * 2.39996, d = r + 3.4 + (1 - e.score / 100) * 3 + n * 0.16
      const s: Star = { e, lane, t, x: Math.cos(a) * d * sx, y: Math.sin(a) * d * sy + 0.6, z, r }
      // stay clear of the grid below, except when there is no other room
      if ((s.y - r < -7.5 && n < 400) || near.some(o => Math.hypot(o.x - s.x, o.y - s.y, o.z - s.z) < o.r + r + 0.35)) continue
      out.push(s)
      const k = `${lane}:${cell}`
      grid.set(k, [...grid.get(k) ?? [], s])
      return
    }
  })
  return out
}

/** Shortest way round the ring, in [-1.5, 1.5). */
export const around = (lane: number, at: number) => { const n = LANES.length; return ((lane - at + n / 2) % n + n) % n - n / 2 }
