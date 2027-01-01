/** Shared helpers: polite HTTP (robots.txt, retries), text cleaning, JSON files. */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { decode } from 'he'
import { ofetch, FetchError } from 'ofetch'
import robotsParser from 'robots-parser'

export const ROOT = join(import.meta.dirname, '..')
export const DATA = join(ROOT, 'data'), RAW = join(DATA, 'raw')
export const UA = 'Mozilla/5.0 (compatible; timeline-prototype/0.1)'
const AI_AGENTS = ['GPTBot', 'ClaudeBot', 'CCBot', 'Google-Extended', 'anthropic-ai']
const robotsCache = new Map<string, ReturnType<typeof robotsParser>>()

export async function getText(url: string, accept = '*/*', retry = 2): Promise<string> {
  if (new URL(url).protocol !== 'https:') throw new Error('https only')
  const body = await ofetch<string, 'text'>(url, { responseType: 'text', headers: { 'user-agent': UA, accept }, timeout: 40_000, retry, retryDelay: 5000, retryStatusCodes: [429, 502, 503] })
  if (body.length > 6_000_000) throw new Error('response too large')
  return body
}

/** Whether we may fetch this URL, and which AI crawlers the site turns away. */
export async function robots(url: string) {
  const { origin } = new URL(url), file = `${origin}/robots.txt`
  let r = robotsCache.get(origin)
  if (!r) {
    // 404/410 means no rules; any other failure is treated as a refusal
    const txt = await getText(file, 'text/plain', 0).catch((e: unknown) =>
      e instanceof FetchError && [404, 410].includes(e.statusCode ?? 0) ? '' : 'User-agent: *\nDisallow: /')
    robotsCache.set(origin, r = robotsParser(file, txt))
  }
  const ok = r.isAllowed(url, 'timeline-prototype') !== false
  return { ok, ai: ok ? AI_AGENTS.filter(a => r.isAllowed(url, a) === false) : [] }
}

export function clean(s = '', n?: number) {
  const t = decode(decode(s).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
  return !n || t.length <= n ? t : `${t.slice(0, n - 1).replace(/\s\S*$/, '')}…`
}

export const norm = (s: string) => s.replace(/’/g, '\'').replace(/œ/g, 'oe').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

export function safeUrl(u?: string) {
  try {
    const p = new URL((u ?? '').trim())
    return ['http:', 'https:'].includes(p.protocol) ? p.href : null
  } catch { return null }
}

export const hid = (prefix: string, s: string) => prefix + createHash('sha256').update(s).digest('hex').slice(0, 10)
export const load = <T>(file: string, fallback: T): T => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback
export function save(file: string, obj: unknown) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(obj))
  renameSync(`${file}.tmp`, file)
}
