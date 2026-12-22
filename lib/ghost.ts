import * as v from 'valibot'
import { recall, remember } from './remember.ts'

const shape = v.object({
  side: v.nullish(v.number()),
  // A heading has a label, a row has none.
  blocks: v.array(
    v.object({ height: v.number(), label: v.optional(v.string()), open: v.optional(v.boolean()) })
  )
})
export type Shape = v.InferOutput<typeof shape>

const neutralParams =
  /^(state|sort|draft|scope|page|page_after|page_before|first_page_size|last_page_size)$/
export function isNarrowed(params: URLSearchParams) {
  return [...params.keys()].some((name) => !neutralParams.test(name))
}

function key() {
  const params = new URLSearchParams(location.search)
  return [
    'list',
    location.pathname.replace(/\/$/, ''),
    params.get('state') || 'opened',
    params.get('draft'),
    isNarrowed(params) ? 'filtered' : ''
  ].join('|')
}

const rows = (count: number) => Array.from({ length: count }, () => ({ height: 42 }))
const heading = (label: string, open: boolean) => ({ height: 46, label, open })

export function lastShape(grouped: boolean): Shape {
  const saved = v.safeParse(shape, recall(key()))
  if (saved.success && saved.output.blocks.length) return saved.output
  return {
    blocks: grouped
      ? [
          heading('Your turn', true),
          ...rows(1),
          heading('Open for review', true),
          ...rows(4),
          heading('Waiting on others', false)
        ]
      : rows(12)
  }
}

export function saveShape(value: Shape) {
  remember(key(), value)
}

// One placeholder from the first paint until the statuses arrive, already in the final shape.
export function ghost(value: Shape) {
  const node = document.createElement('div')
  node.className = 'rf-ghost'
  node.setAttribute('aria-hidden', 'true')
  for (const block of value.blocks) {
    const line = document.createElement('div')
    line.style.height = block.height + 'px'
    if (block.label === undefined) line.className = 'rf-ghost-row'
    else {
      line.className = 'rf-group'
      const button = document.createElement('button')
      button.type = 'button'
      button.disabled = true
      button.setAttribute('aria-expanded', String(block.open ?? true))
      button.append(block.label)
      line.append(button)
    }
    node.append(line)
  }
  return node
}
