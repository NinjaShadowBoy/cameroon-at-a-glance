/** Merge curated history, imports and clustered news into public/data/events.json. Held items go to data/held.json only. */
import { join } from 'node:path'
import type { Article, Dataset, Lane, Link, Photo, TimelineEvent } from '../shared/types'
import { DATA, hid, load, norm, ROOT, save } from './common'
import * as rules from './rules'
import { themeOf, type Theme } from '../shared/themes'

const STOP = new Set('avec dans pour plus sans cette leur leurs entre apres avant sont elle nous vous comme mais tout tous fait etre from with that this have after over into their will says said about more than been were cameroun cameroon camerounais camerounaise cameroonian'.split(' '))
export const tokens = (s: string) => new Set((norm(s).match(/[a-z0-9]{4,}/g) ?? []).filter(w => !STOP.has(w)).map(w => w.slice(0, 7)))

/** Greedy story clustering: rarity-weighted overlap of title words, within three days. */
export function cluster(articles: Article[], threshold = 0.45) {
  const sorted = [...articles].sort((a, b) => a.date.localeCompare(b.date))
  const toks = sorted.map(a => tokens(a.title)), df = new Map<string, number>()
  for (const t of toks) for (const w of t) df.set(w, (df.get(w) ?? 0) + 1)
  const idf = (w: string) => Math.log(1 + sorted.length / (df.get(w) ?? 1))
  const sum = (t: Iterable<string>) => [...t].reduce((n, w) => n + idf(w), 0)
  const groups: { items: number[], last: number }[] = []
  sorted.forEach((a, i) => {
    const t = Date.parse(a.date)
    let best, top = threshold
    for (const g of groups) {
      if (t - g.last > 3 * 864e5) continue
      for (const j of g.items) {
        const shared = [...toks[i]!].filter(w => toks[j]!.has(w))
        if (shared.length < 2) continue
        const s = 2 * sum(shared) / (sum(toks[i]!) + sum(toks[j]!))
        if (s >= top) { top = s; best = g }
      }
    }
    if (best) { best.items.push(i); best.last = t } else groups.push({ items: [i], last: t })
  })
  return groups.map(g => g.items.map(i => sorted[i]!))
}

export function toEvent(c: Article[]): TimelineEvent {
  const first = c[0]!, names = new Set(c.map(a => a.source))
  const votes = c.map(a => rules.lane(a.title)), lanes = new Set(votes.map(v => v.side).filter(s => s !== 'neutral'))
  const side: Lane = lanes.size === 1 ? [...lanes][0]! : 'neutral' // outlets disagree -> neutral
  const hold = [...new Set(c.flatMap(a => rules.holdReasons(a.title, a.lead)))].filter(h => !(h === 'deaths' && names.size >= 2))
  const scope = Math.max(...c.map(a => rules.scope(a.title, a.lead)))
  return {
    id: hid('n-', first.url), date: first.date, precision: 'day', side, category: rules.category(first.title, first.lead),
    score: Math.round(Math.min(names.size === 1 ? 24 : 55, 7 + scope + 11 * Math.log2(names.size) + 2 * Math.log2(c.length))),
    title: { [first.lang]: first.title, ...Object.fromEntries(c.filter(a => a.lang !== first.lang).slice(0, 1).map(a => [a.lang, a.title])) },
    words: [...new Set(votes.flatMap(v => v.words))], origin: 'news',
    sources: c.map(a => ({ name: a.source, url: a.url, lang: a.lang, title: a.title, date: a.date })),
    ...(hold.length ? { hold } : {})
  }
}

export function build() {
  const seed = load<{ events: TimelineEvent[], links: Link[] }>(join(DATA, 'seed.json'), { events: [], links: [] })
  const history = load<TimelineEvent[]>(join(DATA, 'history.json'), [])
  const articles = load<Article[]>(join(DATA, 'articles.json'), [])
  const decisions = load<Record<string, 'approve' | 'reject'>>(join(DATA, 'decisions.json'), {})

  // where keywords got the subject wrong
  const themes = load<Record<string, Theme>>(join(DATA, 'themes.json'), {})
  const photos = load<Record<string, Photo>>(join(DATA, 'photos.json'), {})

  // coverage of an event we already have is attached to it, not turned into a new node
  const rest: Article[] = []
  let irrelevant = 0
  for (const a of articles) {
    const t = norm(`${a.title} ${a.lead}`), day = Date.parse(a.date)
    const known = seed.events.find(e => e.match?.some(w => t.includes(w)) && day >= Date.parse(e.date) && day - Date.parse(e.date) < (e.match_days ?? 14) * 864e5)
    if (known) known.sources.push({ name: a.source, url: a.url, lang: a.lang, title: a.title, date: a.date })
    else if (rules.relevant(a.title, a.lead)) rest.push(a)
    else irrelevant++
  }

  const candidates = [...seed.events, ...history, ...cluster(rest).map(toEvent)]
  const events: TimelineEvent[] = [], held: TimelineEvent[] = []
  const replaced = new Set(seed.events.flatMap(e => e.replaces ?? []))
  for (const e of candidates) {
    if (replaced.has(e.id)) continue
    if (decisions[e.id] === 'reject') continue
    if (e.hold && decisions[e.id] !== 'approve') { held.push(e); continue }
    const { hold, match, match_days, replaces, ...pub } = e
    events.push({ ...pub, theme: themes[e.id] ?? themeOf(e), ...(photos[e.id] ? { photo: photos[e.id] } : {}) })
  }
  events.sort((a, b) => a.date.localeCompare(b.date))

  // conflict months hang off the crisis they belong to
  const parent: Record<string, string> = { 'North-West': 's-2016-10-06', 'South-West': 's-2016-10-06', 'Far North': 's-2015-07-22' }
  const ids = new Set(events.map(e => e.id))
  const links = [...seed.links, ...events.filter(e => e.origin === 'ucdp' && parent[e.region!] && e.date >= parent[e.region!]!.slice(2, 9)).map((e): Link => ({ a: parent[e.region!]!, b: e.id, type: 'part' }))]
    .filter(l => ids.has(l.a) && ids.has(l.b))

  const out: Dataset = { generated: new Date().toISOString(), lastRun: load<{ at: string } | null>(join(DATA, 'last_run.json'), null)?.at ?? null, held: held.length, events, links }
  save(join(ROOT, 'public/data/events.json'), out)
  save(join(DATA, 'held.json'), held)
  const count = (k: 'side' | 'origin') => Object.fromEntries(Object.entries(Object.groupBy(events, e => e[k])).map(([n, v]) => [n, v!.length]))
  console.log(`published ${events.length}`, count('side'), count('origin'), `| held ${held.length} | not about Cameroon ${irrelevant} | links ${links.length}`)
  return out
}

if (import.meta.main) build()
