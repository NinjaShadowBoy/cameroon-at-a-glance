/** Free-licence photos from Wikimedia for events about a person or place. Writes public/photos and data/photos.json. */
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { FetchError, ofetch } from 'ofetch'
import sharp from 'sharp'
import type { Photo, TimelineEvent } from '../shared/types'
import { clean, DATA, hid, load, ROOT, save, UA } from './common'

const DIR = join(ROOT, 'public/photos'), FILE = join(DATA, 'photos.json')
const headers = { 'user-agent': UA }
const api = (host: string, q: Record<string, string>) => ofetch<any>(`https://${host}/w/api.php`, { query: { format: 'json', formatversion: '2', maxlag: '5', ...q }, headers, retry: 3, retryDelay: 6000, retryStatusCodes: [429, 503] })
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

const files = [...new Set([...want].filter(([id]) => !skip.has(id)).map(([, f]) => f.replaceAll('_', ' ')))]
console.log(`${want.size} events can have a photo, ${files.length} distinct files`)
mkdirSync(DIR, { recursive: true })
const info = new Map<string, Photo>()
let refused = 0, missing = 0 // three refusals in a run: Wikimedia wants us to stop
for (const c of chunks(files, 40)) {
  const { query } = await api('commons.wikimedia.org', { action: 'query', prop: 'imageinfo', iiprop: 'url|extmetadata|mime', iiurlwidth: '960', titles: c.map(f => `File:${f}`).join('|') })
  for (const p of query.pages) {
    const i = p.imageinfo?.[0], m = i?.extmetadata
    if (!i || !FREE.test(m?.LicenseShortName?.value ?? '')) { console.log('skipped', p.title, m?.LicenseShortName?.value ?? 'not on Commons'); continue }
    const name = p.title.replace(/^File:/, ''), key = hid('', name)
    try {
      if (!existsSync(join(DIR, `${key}.webp`))) {
        if (refused >= 3) { missing++; continue }
        const buf = Buffer.from(await ofetch(i.thumburl, { responseType: 'arrayBuffer', headers, retry: 0 }))
        await sharp(buf).resize(900, 900, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 76 }).toFile(join(DIR, `${key}.webp`))
        await Bun.sleep(1200)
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
for (const [id, f] of want) { const p = info.get(f.replaceAll('_', ' ')); if (p && !skip.has(id)) done[id] = p; else delete done[id] }
save(FILE, done)
console.log(`${Object.keys(done).length} events have a photo${missing ? `, ${missing} pictures left: run again later` : ''}`)
