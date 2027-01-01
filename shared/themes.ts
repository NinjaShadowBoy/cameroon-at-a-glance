/** The themes a visitor can filter by. Every event has exactly one. */
export const THEMES = ['politics', 'economy', 'conflict', 'society', 'science', 'culture', 'sport', 'disaster'] as const
export type Theme = typeof THEMES[number]

const OF: Record<string, Theme> = {
  politics: 'politics', diplomacy: 'politics', colonial: 'politics', justice: 'politics', corruption: 'politics',
  economy: 'economy', infrastructure: 'economy',
  conflict: 'conflict', war: 'conflict', security: 'conflict',
  society: 'society', social: 'society', diaspora: 'society', religion: 'society', education: 'society', health: 'society',
  science: 'science', technology: 'science', environment: 'science',
  culture: 'culture', sport: 'sport', disaster: 'disaster'
}
// prizes carry no subject of their own, only a name
const PRIZE: [Theme, RegExp][] = [
  ['sport', /(gold|silver|bronze) medal$|olympic|pichichi|golden foot|cruijff|champion|chatrier|NBA|marc-vivien|dagestan/i],
  ['culture', /sciences po|goethe medal/i],
  ['science', /african academy of sci|scientific|science|engineering|elsevier|atta-ur|rao prize|merle|bouchet|seligman|royal society|rolex|goldman|whitley|green light|albertus/i],
  ['culture', /litt|liter|livre|goncourt|femina|roman|prix|prize for african poetry|blue metropolis|noma|faulkner|arts|music|jazz|canal 2|victory of the male|goethe|sacd|holberg|henkel|bloch|scholl|broquette|book|miss cameroon|okayafrica|trophies/i],
  ['society', /courage|press|human|menschen|peace|livelihood|bbc 100|time 100|cartier|rhodes|wolf|integrity|claus|linguapax|future africa|fursa|qoboza|germany africa|german africa/i],
  ['society', /order|knight|commander|officer|collar|cross|legion|jubilee|honou?r|valour/i]
]
export function themeOf(e: { category: string, title: { en?: string, fr?: string } }): Theme {
  if (e.category === 'award') { const prize = (e.title.en ?? e.title.fr ?? '').split(/ receives: | reçoit : /).at(-1)!; return PRIZE.find(([, r]) => r.test(prize))?.[0] ?? 'society' }
  return OF[e.category] ?? 'society'
}
