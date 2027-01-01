/** Owner's review queue: bun run review | approve <id> | reject <id> */
import { join } from 'node:path'
import type { TimelineEvent } from '../shared/types'
import { build } from './build'
import { DATA, load, save } from './common'

const [cmd, id] = process.argv.slice(2), file = join(DATA, 'decisions.json')
const held = load<TimelineEvent[]>(join(DATA, 'held.json'), [])
if (cmd === 'approve' || cmd === 'reject') {
  if (!held.some(e => e.id === id)) { console.error(`no held item ${id}`); process.exit(1) }
  save(file, { ...load<Record<string, string>>(file, {}), [id!]: cmd })
  build()
} else {
  for (const e of held) console.log(`${e.id}  ${e.date.slice(0, 10)}  [${e.hold!.join(', ')}]  ${[...new Set(e.sources.map(s => s.name))].join(', ')}\n    ${e.title.fr ?? e.title.en}`)
  console.log(`\n${held.length} waiting. bun run review approve <id> | reject <id>`)
}
