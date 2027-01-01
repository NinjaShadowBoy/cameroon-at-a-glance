/** Fetch the news feeds and add new articles to data/articles.json. Safe to run as often as you like. */
import { join } from 'node:path'
import { XMLParser } from 'fast-xml-parser'
import { parseFeed } from 'feedsmith'
import type { Article } from '../shared/types'
import { clean, DATA, getText, load, robots, safeUrl, save } from './common'
import sources from './sources.json'

type Item = { title?: string, url?: string, lead?: string, date?: string }

export function parse(body: string): Item[] {
  if (/<!ENTITY/i.test(body.slice(0, 5000))) throw new Error('entity declarations refused')
  if (/<urlset/i.test(body.slice(0, 2000))) {
    const x = new XMLParser({ removeNSPrefix: true, parseTagValue: false }).parse(body)
    return [x.urlset.url ?? []].flat().map((u: any) => ({ title: u.news?.title, url: u.loc, date: u.news?.publication_date }))
  }
  const { feed } = parseFeed(body) as { feed: any }
  return (feed.items ?? feed.entries ?? []).map((i: any) => ({
    title: typeof i.title === 'string' ? i.title : i.title?.value,
    url: i.link ?? i.links?.[0]?.href,
    lead: i.description ?? i.summary?.value ?? i.summary,
    date: i.pubDate ?? i.published ?? i.updated ?? i.dc?.date ?? i.dc?.dates?.[0]
  }))
}

async function main() {
  const store = load<Article[]>(join(DATA, 'articles.json'), [])
  const seen = new Set(store.map(a => a.url))
  const now = Date.now()
  const report = []
  for (const s of sources) {
    const row = { source: s.name, ok: false, items: 0, new: 0, error: '' }
    try {
      const { ok, ai } = await robots(s.url)
      if (!ok) row.error = 'robots.txt refuses us'
      else if (ai.length) row.error = `refuses AI crawlers: ${ai.join(', ')}`
      else {
        const items = parse(await getText(s.url))
        Object.assign(row, { ok: true, items: items.length })
        for (const i of items) {
          const url = safeUrl(i.url), t = Date.parse(i.date ?? ''), title = clean(i.title, 220)
          if (!url || !title || Number.isNaN(t) || seen.has(url) || t > now + 72e5) continue
          seen.add(url); row.new++
          store.push({ url, title, lead: clean(i.lead, 300), date: new Date(t).toISOString(), source: s.name, lang: s.lang as 'en' | 'fr' })
        }
      }
    } catch (e) { row.error = String(e).slice(0, 160) } // one broken feed must not stop the others
    report.push(row)
    console.log(`${row.ok ? 'ok  ' : 'SKIP'} ${s.name.padEnd(30)} ${String(row.items).padStart(4)} items ${String(row.new).padStart(4)} new  ${row.error}`)
  }
  save(join(DATA, 'articles.json'), store)
  save(join(DATA, 'last_run.json'), { at: new Date(now).toISOString(), sources: report })
  console.log(`total stored: ${store.length}`)
  if (!report.some(r => r.ok)) { console.error('every source failed'); process.exit(1) }
}

if (import.meta.main) await main()
