/** One-off historical import: Wikipedia year pages, Wikidata, World Bank, OpenAlex, UCDP. Writes data/history.json. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import Papa from 'papaparse'
import wtf from 'wtf_wikipedia'
import type { Source, TimelineEvent } from '../shared/types'
import { clean, DATA, getText, hid, RAW, save } from './common'
import * as rules from './rules'

const TODAY = new Date().toISOString().slice(0, 10)
const MONTHS = 'January February March April May June July August September October November December'.split(' ')
const log10 = Math.log10

async function cached(name: string, url: string, accept = 'application/json', pause = 3000, retry = 2) {
  const p = join(RAW, name)
  if (!existsSync(p)) {
    mkdirSync(RAW, { recursive: true })
    writeFileSync(p, await getText(url, accept, retry))
    await Bun.sleep(pause)
  }
  return readFileSync(p, 'utf8')
}

type Draft = Omit<TimelineEvent, 'sources' | 'precision'> & { source: Source, precision?: TimelineEvent['precision'] }
const ev = ({ source, ...e }: Draft): TimelineEvent => ({ precision: 'day', ...e, score: Math.round(e.score), sources: [source] })
const src = (name: string, url: string): Source => ({ name, url, lang: 'en' })

/** Wikipedia entries are already human-edited and referenced, so only these topics are held. */
const WIKI_HOLD = ['accusation or crime', 'sexual offence or minors', 'president\'s health or family', 'ethnic or religious tension', 'private life']

async function wikipedia() {
  const out: TimelineEvent[] = []
  for (const y of [1985, 1986, 1991, 1992, 1993, 1994, 1995, 2006, 2010, 2012, ...Array.from({ length: 13 }, (_, i) => 2014 + i)]) {
    const page = `https://en.wikipedia.org/wiki/${y}_in_Cameroon`
    const doc = wtf(await cached(`wp_${y}.txt`, `${page}?action=raw`, 'text/plain'))
    for (const s of doc.sections()) {
      const path = [s.title(), (s.parent() as any)?.title?.() ?? ''].join(' ')
      if (/death|birth|holiday|sport/i.test(path)) continue
      for (const line of s.lists().flatMap(l => l.lines()).map(l => l.text())) {
        const m = line.match(new RegExp(`^(\\d{1,2}) (${MONTHS.join('|')})\\s*[-–—:]\\s*(.+)`, 's'))
        if (!m) continue
        const date = `${y}-${String(MONTHS.indexOf(m[2]!) + 1).padStart(2, '0')}-${m[1]!.padStart(2, '0')}`, text = clean(m[3])
        if (text.length < 15 || date > TODAY || Number.isNaN(Date.parse(date))) continue
        const hold = rules.holdReasons(text).filter(h => WIKI_HOLD.includes(h))
        out.push(ev({ id: hid('w-', date + text), date, ...rules.lane(text), score: Math.min(38, 20 + rules.scope(text)), category: rules.category(text),
          title: { en: clean(text, 260) }, source: src(`Wikipedia, ${y} in Cameroon`, page), origin: 'wikipedia', ...(hold.length ? { hold } : {}) }))
      }
    }
  }
  return out
}

/** The query service currently allows one request a minute. */
async function sparql(name: string, query: string): Promise<Record<string, string>[]> {
  const j = JSON.parse(await cached(name, `https://query.wikidata.org/sparql?${new URLSearchParams({ query, format: 'json' })}`, undefined, 65_000, 0))
  return j.results.bindings.map((b: any) => Object.fromEntries(Object.entries<any>(b).map(([k, v]) => [k, v.value])))
}
const unlabelled = (s = '') => /^Q\d+$/.test(s)
const label = 'SERVICE wikibase:label { bd:serviceParam wikibase:language "en,fr". }'

async function wikidata() {
  const out: TimelineEvent[] = [], seen = new Set<string>()
  for (const r of await sparql('wd_awards.json', `SELECT ?p ?pLabel ?a ?aLabel ?d ?n WHERE { ?p wdt:P31 wd:Q5; wdt:P27 wd:Q1009; p:P166 ?s; wikibase:sitelinks ?n. ?s ps:P166 ?a; pq:P585 ?d. ${label} }`)) {
    const y = r.d!.slice(0, 4), k = r.p! + r.a! + y
    if (seen.has(k) || !/^\d{4}$/.test(y) || unlabelled(r.pLabel) || unlabelled(r.aLabel)) continue
    seen.add(k)
    out.push(ev({ id: hid('a-', k), date: y, precision: 'year', side: 'positive', score: 12 + 6 * log10(1 + +r.n!), category: 'award',
      short: { en: r.pLabel, fr: r.pLabel }, title: { en: `${r.pLabel} receives: ${r.aLabel}`, fr: `${r.pLabel} reçoit : ${r.aLabel}` }, source: src('Wikidata', r.p!.replace('http:', 'https:')), origin: 'wikidata' }))
  }
  for (const r of await sparql('wd_elections.json', `SELECT DISTINCT ?e ?eLabel ?fr ?d WHERE { VALUES ?t {wd:Q858439 wd:Q1076105 wd:Q43109 wd:Q40231 wd:Q15283424} ?e wdt:P17 wd:Q1009; wdt:P31/wdt:P279? ?t; wdt:P585 ?d. OPTIONAL{?e rdfs:label ?fr FILTER(LANG(?fr)="fr")} ${label} }`)) {
    const date = r.d!.slice(0, 10)
    if (seen.has(r.e!) || date > TODAY || ['1972-05-20', '1992-10-11'].includes(date) || unlabelled(r.eLabel)) continue
    seen.add(r.e!)
    out.push(ev({ id: hid('e-', r.e!), date, side: 'neutral', score: 42, category: 'politics', title: { en: r.eLabel, fr: r.fr }, source: src('Wikidata', r.e!.replace('http:', 'https:')), origin: 'wikidata',
      reason: { en: 'Holding a vote is neutral in itself; documented fraud or violence are separate events.', fr: 'La tenue d\'un vote est neutre en soi ; fraudes ou violences documentées sont des événements distincts.' } }))
  }
  return out
}

async function worldbank() {
  const j = JSON.parse(await cached('worldbank.json', 'https://search.worldbank.org/api/v3/projects?format=json&countrycode_exact=CM&rows=400&fl=id,project_name,boardapprovaldate,totalamt,status'))
  return Object.values<any>(j.projects).flatMap((p) => {
    const date = (p.boardapprovaldate ?? '').slice(0, 10), m = Number(String(p.totalamt ?? 0).replaceAll(',', '')) / 1e6
    if (!date || date > TODAY || p.status === 'Dropped' || !(m > 0)) return []
    const n = Math.round(m).toLocaleString('en'), name = clean(p.project_name, 120)
    return [ev({ id: `b-${p.id}`, date, side: 'neutral', score: Math.min(36, 8 + 10 * log10(1 + m)), category: 'economy',
      title: { en: `World Bank approves $${n} million: ${name}`, fr: `La Banque mondiale approuve ${n} millions $ : ${name}` },
      source: src('World Bank', `https://projects.worldbank.org/en/projects-operations/project-detail/${p.id}`), origin: 'worldbank',
      reason: { en: 'A loan or grant approval; its effect depends on what was delivered.', fr: 'Une approbation de prêt ou de don ; l\'effet dépend des résultats réels.' } })]
  })
}

async function openalex() {
  const out: TimelineEvent[] = []
  for (const [a, b] of [[1960, 1999], [2000, 2009], [2010, 2014], [2015, 2018], [2019, 2021], [2022, 2024], [2025, 2026]]) {
    const q = new URLSearchParams({ 'filter': `institutions.country_code:CM,publication_year:${a}-${b},authors_count:<15,type:article`, 'sort': 'cited_by_count:desc', 'per-page': '100', 'select': 'id,doi,title,publication_date,cited_by_count,authorships' })
    let n = 0
    for (const w of JSON.parse(await cached(`oa_${a}.json`, `https://api.openalex.org/works?${q}`)).results) {
      // "led from Cameroon" = the first author has a Cameroonian institution
      const inst = w.authorships[0]?.institutions.find((i: any) => i.country_code === 'CM')
      if (!inst || !w.title || w.publication_date > TODAY || n >= 25) continue
      n++
      const t = clean(w.title, 170), c = w.cited_by_count, yearOnly = w.publication_date.endsWith('-01-01')
      out.push(ev({ id: hid('o-', w.id), date: yearOnly ? w.publication_date.slice(0, 4) : w.publication_date, precision: yearOnly ? 'year' : 'day', side: 'positive', score: Math.min(38, 10 + 8 * log10(1 + c)), category: 'science',
        title: { en: `Research led from ${inst.display_name}: “${t}” (${c} citations)`, fr: `Recherche menée depuis ${inst.display_name} : « ${t} » (${c} citations)` }, source: src('OpenAlex', w.doi ?? w.id), origin: 'openalex' }))
    }
  }
  return out
}

const REGION_FR: Record<string, string> = { 'Far North': 'Extrême-Nord', 'North-West': 'Nord-Ouest', 'South-West': 'Sud-Ouest', 'North': 'Nord', 'West': 'Ouest', 'East': 'Est', 'Adamawa': 'Adamaoua', 'South': 'Sud' }

/** Grouped by month and region, otherwise thousands of incidents would swamp the other lanes. */
function ucdp() {
  const file = join(RAW, 'ucdp_ged_cameroon.csv')
  if (!existsSync(file)) { console.log('ucdp file missing, skipped'); return [] }
  const groups = new Map<string, [number, number]>()
  let bad = 0
  for (const r of Papa.parse<string[]>(readFileSync(file, 'utf8')).data) {
    if (r.length !== 49 || r[33] !== 'Cameroon' || !/^\d{4}-\d\d/.test(r[38]!) || !r[27] || !/^\d+$/.test(r[45]!)) { bad++; continue }
    const k = `${r[38]!.slice(0, 7)}|${r[27].replace(/ (province|region|state)$/, '')}`, g = groups.get(k) ?? [0, 0]
    groups.set(k, [g[0] + 1, g[1] + +r[45]!])
  }
  console.log('ucdp rows skipped (malformed or no region):', bad)
  return [...groups].filter(([, [, d]]) => d >= 15).sort().map(([k, [n, d]]) => {
    const [date, region] = k.split('|') as [string, string], s = n > 1 ? 's' : ''
    return ev({ id: `u-${date}-${region.toLowerCase().replace(/[^a-z]/g, '')}`, date, precision: 'month', side: 'negative', score: Math.min(60, 12 + 17 * log10(d)), category: 'conflict', region,
      short: { en: `Armed violence, ${region}`, fr: `Violences armées, ${REGION_FR[region] ?? region}` },
      title: { en: `Armed violence, ${region}: about ${d} deaths in ${n} recorded incident${s} this month`, fr: `Violences armées, ${REGION_FR[region] ?? region} : environ ${d} morts en ${n} incident${s} recensé${s} ce mois-ci` },
      source: src('UCDP GED 26.1 (CC BY 4.0)', 'https://ucdp.uu.se/country/471'), origin: 'ucdp' })
  })
}

const all: TimelineEvent[] = []
let failed = 0
for (const f of [wikipedia, worldbank, openalex, ucdp, wikidata]) {
  try {
    const r = await f()
    console.log(f.name, r.length, 'held:', r.filter(e => e.hold).length)
    all.push(...r)
  } catch (e) { failed++; console.log(f.name, 'FAILED', String(e).slice(0, 200)) }
}
save(join(DATA, 'history.json'), all)
if (failed) console.error(`${failed} source(s) failed: run again later, finished downloads are kept in data/raw`)
