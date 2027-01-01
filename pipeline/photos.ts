/** Free-licence photos from Wikimedia for events about a person or place. Writes public/photos and data/photos.json. */
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { FetchError, ofetch } from 'ofetch'
import sharp from 'sharp'
import type { Dataset, Photo, Text, TimelineEvent } from '../shared/types'
import { clean, DATA, hid, load, ROOT, save, UA } from './common'

const DIR = join(ROOT, 'public/photos'), FILE = join(DATA, 'photos.json')
const headers = { 'user-agent': UA }
/** Wikimedia answers "too many requests" with how long to wait: wait that long, then go on. */
async function patient<T>(call: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 1; ; i++) try { return await call() } catch (e) {
    if (!(e instanceof FetchError) || ![429, 503].includes(e.statusCode!) || i >= tries) throw e
    const s = Math.min(70, Number(e.response?.headers.get('retry-after')) || 15)
    console.log(`asked to wait ${s}s`); await Bun.sleep(s * 1000 + 500)
  }
}
const api = (host: string, q: Record<string, string>) => patient(() => ofetch<any>(`https://${host}/w/api.php`, { query: { format: 'json', formatversion: '2', maxlag: '5', ...q }, headers, retry: 0 }))
const chunks = <T>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))
const FREE = /^(cc[ -]?by|cc0|public domain|pd|attribution|no restrictions|gfdl|fal)/i

const events = load<TimelineEvent[]>(join(DATA, 'history.json'), [])
const articles = load<Record<string, string[]>>(join(DATA, 'photo_articles.json'), {})
const skip = new Set(load<string[]>(join(DATA, 'photo_skip.json'), []))
const done = load<Record<string, Photo>>(FILE, {})
const want = new Map<string, string>() // event id -> Commons file name

// lead image of a named article; pilicense=free leaves out non-free uploads
const titles = [...new Set(Object.values(articles).flat())], lead = new Map<string, string>()
for (const c of chunks(titles, 40)) {
  const { query } = await api('en.wikipedia.org', { action: 'query', prop: 'pageimages', piprop: 'name', pilicense: 'free', redirects: '1', titles: c.join('|') })
  const to = new Map<string, string>([...(query.normalized ?? []), ...(query.redirects ?? [])].map((r: any) => [r.from, r.to]))
  const img = new Map<string, string>(query.pages.filter((p: any) => p.pageimage).map((p: any) => [p.title, p.pageimage]))
  for (const t of c) { let k = t; for (let i = 0; i < 3 && to.has(k); i++) k = to.get(k)!; if (img.has(k)) lead.set(t, img.get(k)!) }
}
for (const [id, list] of Object.entries(articles)) { const t = list.find(t => lead.has(t)); if (t) want.set(id, lead.get(t)!) }

// portrait stored on the person's Wikidata entry
const people = new Map<string, string[]>()
for (const e of events) { const q = e.category === 'award' && e.sources[0]?.url.match(/Q\d+$/)?.[0]; if (q) people.set(q, [...people.get(q) ?? [], e.id]) }
for (const c of chunks([...people.keys()], 50)) {
  const { entities } = await api('www.wikidata.org', { action: 'wbgetentities', props: 'claims', ids: c.join('|') })
  for (const q of c) { const f = entities[q]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value; if (f) for (const id of people.get(q)!) want.set(id, f) }
}

for (const id of skip) want.delete(id)

// everything else: a picture of the place, person or subject, always captioned with what it really shows
type Topics = { files: Record<string, { file: string, of: Text }>, events: Record<string, string>, topics: { match: string, show: string[], conflict?: boolean, from?: string }[] }
const topics = load<Topics>(join(DATA, 'photo_topics.json'), { files: {}, events: {}, topics: [] })
const shown = new Map<string, number[]>(), of = new Map<string, Text>()
const give = (e: { id: string, date: string }, k: string) => { const f = topics.files[k]!; want.set(e.id, f.file); of.set(e.id, f.of); shown.set(k, [...shown.get(k) ?? [], Date.parse(e.date)]) }
const site = load<Dataset>(join(ROOT, 'public/data/events.json'), { generated: '', lastRun: null, held: 0, events: [], links: [] }).events
for (const e of site) if (topics.events[e.id]) give(e, topics.events[e.id]!)
const rules = topics.topics.map(t => ({ ...t, re: new RegExp(t.match, 'i') }))
// deaths and attacks only ever get a picture of that conflict, never a cheerful or unrelated one; studies never get a conflict picture
const GRAVE = /kill|dead|death|\bdies?\b|attack|bomb|crash|massacre|tué|mort\b|morts\b|attentat|bakassi/i
for (const e of [...site].sort((a, b) => b.score - a.score)) {
  if (want.has(e.id) || e.category === 'award' || e.origin === 'seed' || e.origin === 'ucdp') continue
  const text = [e.title.fr, e.title.en, e.region].filter(Boolean).join(' | '), t = Date.parse(e.date), grave = GRAVE.test(text)
  const rule = rules.find(r => r.re.test(text) && (!grave || r.conflict) && !(r.conflict && e.origin === 'openalex') && e.date >= (r.from ?? ''))
  if (!rule) continue
  // the same picture never twice in a row: days for news, a year for the rest
  const gap = (e.origin === 'news' ? 6 : 360) * 864e5, free = rule.show.filter(k => (shown.get(k) ?? []).every(s => Math.abs(s - t) >= gap))
  if (free.length) give(e, free.sort((a, b) => (shown.get(a)?.length ?? 0) - (shown.get(b)?.length ?? 0))[0]!)
}

const files = [...new Set([...want].map(([, f]) => f.replaceAll('_', ' ')))]
console.log(`${want.size} events can have a photo, ${files.length} distinct files`)
mkdirSync(DIR, { recursive: true })
const info = new Map<string, Photo>()
let refused = 0, missing = 0 // three refusals in a run: Wikimedia wants us to stop
for (const c of chunks(files, 40)) {
  const ask = (width: number, names: string[]) => api('commons.wikimedia.org', { action: 'query', prop: 'imageinfo', iiprop: 'url|size|extmetadata|mime', iiurlwidth: String(width), titles: names.map(f => `File:${f.replace(/^File:/, '')}`).join('|') })
  const { query } = await ask(960, c)
  // originals are rationed, resized copies are not: for a small picture take the next standard size below its own
  for (const [width, below] of [[500, 961], [330, 501], [250, 331]] as const) {
    const small = query.pages.filter((p: any) => p.imageinfo?.[0] && p.imageinfo[0].width > width && p.imageinfo[0].width < below)
    if (small.length) for (const q of (await ask(width, small.map((p: any) => p.title))).query.pages) small.find((p: any) => p.title === q.title).imageinfo[0].thumburl = q.imageinfo[0].thumburl
  }
  for (const p of query.pages) {
    const i = p.imageinfo?.[0], m = i?.extmetadata
    if (!i || !FREE.test(m?.LicenseShortName?.value ?? '')) { console.log('skipped', p.title, m?.LicenseShortName?.value ?? 'not on Commons'); continue }
    const name = p.title.replace(/^File:/, ''), key = hid('', name)
    try {
      if (!existsSync(join(DIR, `${key}.webp`))) {
        if (refused >= 3) { missing++; continue }
        const buf = Buffer.from(await patient(() => ofetch(i.thumburl, { responseType: 'arrayBuffer', headers, retry: 0 }), 2))
        await sharp(buf).resize(900, 900, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 76 }).toFile(join(DIR, `${key}.webp`))
        await Bun.sleep(600)
      }
      const big = sharp(join(DIR, `${key}.webp`)), { width = 1, height = 1 } = await big.metadata()
      // upright pictures are mostly people: keep the head
      await big.resize(384, 384, { fit: 'cover', position: height > width * 1.05 ? 'top' : 'attention' }).webp({ quality: 76 }).toFile(join(DIR, `${key}-s.webp`))
      info.set(name, { key, by: clean(m.Artist?.value, 80) || 'Wikimedia Commons', licence: m.LicenseShortName.value, url: i.descriptionurl })
    } catch (e) {
      missing++
      if (e instanceof FetchError && e.statusCode === 429) refused++ // asked to slow down: stop here, resume on the next run
      console.log('failed', name, e instanceof FetchError ? e.statusCode : String(e).slice(0, 100))
    }
  }
}
for (const id in done) if (typeof done[id]!.of === 'object') delete done[id] // illustrations are chosen afresh each time
for (const [id, f] of want) { const p = info.get(f.replaceAll('_', ' ')); if (p) done[id] = of.has(id) ? { ...p, of: of.get(id) } : p; else delete done[id] }
save(FILE, done)
console.log(`${Object.keys(done).length} events have a photo${missing ? `, ${missing} pictures left: run again later` : ''}`)
