import type { Dataset, Text, TimelineEvent } from '#shared/types'

/** Downloads the events. Call it once, in the page: every call starts a new download. */
export const useEvents = () => useFetch<Dataset>('/data/events.json', { key: 'events', server: false, lazy: true })

/** Wording helpers, safe to use in any component. */
export function useTimeline() {
  const { locale } = useI18n()
  const pick = (x?: Text) => (locale.value === 'fr' ? x?.fr ?? x?.en : x?.en ?? x?.fr) ?? ''
  /** Language actually shown, when it is not the one asked for. */
  const other = (x: Text) => x[locale.value as 'en' | 'fr'] ? null : locale.value === 'fr' ? 'en' : 'fr'
  const date = (e: TimelineEvent) => {
    if (e.precision === 'year') return e.date.slice(0, 4)
    const d = new Date(e.date.length > 10 ? e.date : e.precision === 'month' ? `${e.date.slice(0, 7)}-15` : `${e.date}T12:00:00Z`)
    return new Intl.DateTimeFormat(locale.value, { timeZone: 'UTC', year: 'numeric', month: 'long', ...(e.precision === 'day' ? { day: 'numeric' } : {}) }).format(d)
  }
  return { pick, other, date }
}
