import { describe, expect, test } from 'bun:test'
import { around, DEPTH, depthScale, LANES, place, START, timeOf } from '../app/space/place'
import { cluster, toEvent } from '../pipeline/build'
import { parse } from '../pipeline/collect'
import { clean, safeUrl } from '../pipeline/common'
import { holdReasons, lane } from '../pipeline/rules'
import { THEMES, themeOf } from '../shared/themes'
import type { Article, TimelineEvent } from '../shared/types'

const art = (title: string, source = 'A', date = '2026-12-20T10:00:00Z', lead = ''): Article => ({ url: `https://x.test/${encodeURIComponent(title + source)}`, title, lead, date, source, lang: 'fr' })

describe('sorting rules', () => {
  test('clear cases', () => {
    expect(lane('Le Cameroun remporte la finale').side).toBe('positive')
    expect(lane('Incendie au marché central de Yaoundé').side).toBe('negative')
  })
  test('mixed, silent and questioning headlines are neutral', () => {
    expect(lane('Inauguration du pont après un accident').side).toBe('neutral')
    expect(lane('Le ministre rencontre la presse').side).toBe('neutral')
    expect(lane('Le Cameroun va-t-il remporter la finale ?').side).toBe('neutral')
  })
  test('accusations are always held, however many outlets repeat them', () => {
    expect(holdReasons('Un directeur accusé de détournement')).toContain('accusation or crime')
    expect(toEvent([art('Un directeur accusé de détournement'), art('Un directeur accusé de détournement', 'B')]).hold).toBeDefined()
  })
  test('deaths need two outlets', () => {
    const t = 'Éboulement à Bafoussam : trois morts'
    expect(toEvent([art(t)]).hold).toEqual(['deaths'])
    expect(toEvent([art(t), art(t, 'A', '2026-12-20T12:00:00Z')]).hold).toEqual(['deaths'])
    expect(toEvent([art(t), art(t, 'B')]).hold).toBeUndefined()
  })
})

describe('clustering', () => {
  test('same story merges, different or older story does not', () => {
    const g = cluster([art('Grand incendie au marché Mokolo de Yaoundé'), art('Incendie au marché Mokolo : les commerçants sinistrés', 'B', '2026-12-21T10:00:00Z'), art('Ouverture du port de Kribi aux navires géants', 'C'), art('Grand incendie au marché Mokolo de Yaoundé', 'D', '2026-10-01T10:00:00Z')])
    expect(g.map(c => c.length).sort()).toEqual([1, 1, 2])
  })
})

describe('untrusted input', () => {
  test('links and markup', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull()
    expect(clean('<b>A</b> &lt;script&gt;x&lt;/script&gt; &amp; B')).toBe('A x & B')
    expect(() => parse('<?xml version="1.0"?><!DOCTYPE a [<!ENTITY b "c">]><rss/>')).toThrow()
  })
  test('rss items', () => {
    const [i] = parse('<rss version="2.0"><channel><title>t</title><item><title>Hi</title><link>https://a.test/1</link><pubDate>Fri, 01 Jan 2027 08:00:00 GMT</pubDate></item></channel></rss>')
    expect([i!.title, i!.url, new Date(i!.date!).getUTCFullYear()]).toEqual(['Hi', 'https://a.test/1', 2027])
  })
})

describe('space', async () => {
  const data = await Bun.file(new URL('../public/data/events.json', import.meta.url)).json()
  const events: TimelineEvent[] = data.events, now = Date.parse(data.generated), depth = depthScale(events, now)
  test('deeper is older, from today to 1884', () => {
    const z = events.map(timeOf).sort((a, b) => b - a).map(t => depth(t))
    expect(z.every((v, i) => !i || v >= z[i - 1]!)).toBe(true)
    expect([depth(now), depth(START)]).toEqual([0, DEPTH])
  })
  for (const portrait of [false, true]) test(`every event has its own place off the flight path (${portrait ? 'phone' : 'desktop'})`, () => {
    const s = place(events, t => depth(t), portrait)
    expect(s.length).toBe(events.length)
    for (let i = 0; i < s.length; i++) {
      const a = s[i]!
      expect(Math.hypot(a.x, a.y)).toBeGreaterThan(a.r * 0.6)
      for (let j = i + 1; j < s.length; j++) { const b = s[j]!; if (a.lane === b.lane && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < a.r + b.r) throw new Error(`${a.e.id} overlaps ${b.e.id}`) }
    }
    expect(Math.max(...s.map(v => Math.hypot(v.x, v.y)))).toBeLessThan(75)
  })
  test('same input, same sky', () => expect(place(events, t => depth(t), false)).toEqual(place(events, t => depth(t), false)))
  test('swiping goes round the ring both ways', () => {
    expect(LANES.map((_, i) => around(i, 0))).toEqual([0, 1, -1])
    expect(LANES.map((_, i) => around(i, 1))).toEqual([-1, 0, 1])
    expect(around(0, 3)).toBe(0)
    expect(around(2, -1)).toBe(0)
  })
  test('photos are free-licence, credited and on disk', async () => {
    const p = events.filter(e => e.photo)
    expect(p.length).toBeGreaterThan(20)
    for (const e of p) { expect(e.photo!.licence && e.photo!.by && e.photo!.url).toBeTruthy(); expect(await Bun.file(new URL(`../public/photos/${e.photo!.key}-s.webp`, import.meta.url)).exists()).toBe(true) }
  })
})

describe('themes', () => {
  const award = (en: string) => themeOf({ category: 'award', title: { en: `Someone receives: ${en}` } })
  test('prizes are filed by what they reward', () => {
    expect(award('gold medal')).toBe('sport')
    expect(award('Prix Goncourt des Lycéens')).toBe('culture')
    expect(award('Fellow of the African Academy of Sciences')).toBe('science')
    expect(award('International Women of Courage Award')).toBe('society')
  })
  test('every published event has a theme, and every theme has events', async () => {
    const { events } = await Bun.file(new URL('../public/data/events.json', import.meta.url)).json() as { events: TimelineEvent[] }
    expect(events.every(e => THEMES.includes(e.theme!))).toBe(true)
    expect(THEMES.every(t => events.some(e => e.theme === t))).toBe(true)
  })
  test('illustrations say what they show in both languages, and point to real files', async () => {
    const t = await Bun.file(new URL('../data/photo_topics.json', import.meta.url)).json() as { files: Record<string, { file: string, of: { en: string, fr: string } }>, events: Record<string, string>, topics: { match: string, show: string[] }[] }
    for (const f of Object.values(t.files)) expect(f.file && f.of.en && f.of.fr).toBeTruthy()
    for (const k of [...Object.values(t.events), ...t.topics.flatMap(x => x.show)]) expect(t.files[k]).toBeTruthy()
    for (const x of t.topics) expect(() => new RegExp(x.match, 'i')).not.toThrow()
  })
})
