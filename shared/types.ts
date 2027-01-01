import type { Theme } from './themes'

export type Lane = 'positive' | 'neutral' | 'negative'
export type Precision = 'day' | 'month' | 'year'
export type Text = { en?: string, fr?: string }
export interface Source { name: string, url: string, lang: 'en' | 'fr', title?: string, date?: string }
/** Free-licence image: /photos/<key>-s.webp (256 px square) and /photos/<key>.webp. Credit must be shown. */
/** `of`: what it shows, when that is not the event itself. */
export interface Photo { key: string, by: string, licence: string, url: string, of?: Text }
export interface TimelineEvent {
  id: string
  date: string
  precision: Precision
  side: Lane
  /** 0-100, drives node size. Impact and coverage, never guilt. */
  score: number
  category: string
  theme?: Theme
  title: Text
  short?: Text
  note?: Text
  reason?: Text
  /** Keywords that decided the lane, for automatically sorted items. */
  words?: string[]
  photo?: Photo
  sources: Source[]
  origin: 'seed' | 'wikipedia' | 'wikidata' | 'worldbank' | 'openalex' | 'ucdp' | 'news'
  region?: string
  match?: string[]
  match_days?: number
  hold?: string[]
  /** Ids of imported events that say the same thing and are left out. */
  replaces?: string[]
}
export interface Link { a: string, b: string, type: 'follow' | 'part' | 'background' | 'actor' | 'series' }
export interface Dataset { generated: string, lastRun: string | null, held: number, events: TimelineEvent[], links: Link[] }
export interface Article { url: string, title: string, lead: string, date: string, source: string, lang: 'en' | 'fr' }
