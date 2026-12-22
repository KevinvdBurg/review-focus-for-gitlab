import { listArguments, namespace, reviewUrl, type Mode } from './navigation.ts'
import { parseReviews, reviewFields, type Review } from './reviews.ts'

export function summarize(items: Review[], mode: Mode) {
  const groups = new Map<
    string,
    {
      name: string
      username: string
      avatar?: string | null
      items: Review[]
      counts: Map<string, number>
      idle: number
    }
  >()
  for (const item of items) {
    const people = mode === 'author' ? [item.creator] : item.people
    for (const person of people) {
      if (!person) continue
      const { username, name, avatarUrl } = person
      let group = groups.get(username)
      if (!group) {
        group = {
          username,
          name: name || username,
          avatar: avatarUrl,
          items: [],
          counts: new Map(),
          idle: 0
        }
        groups.set(username, group)
      }
      group.items.push(item)
      group.counts.set(item.label, (group.counts.get(item.label) ?? 0) + 1)
      if (item.updatedAt)
        group.idle = Math.max(
          group.idle,
          Math.floor((Date.now() - Date.parse(item.updatedAt)) / 86400000)
        )
    }
  }
  return [...groups.values()].sort(
    (a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name)
  )
}

// Keep the whole contributor list available when a person is selected.
export async function overview(href: string, mode: Mode, username: string, signal: AbortSignal) {
  const scope = namespace(href)
  if (!scope) return
  const url = new URL(href)
  const params = url.searchParams
  const state = params.get('state') || 'opened'
  if (!['opened', 'merged', 'closed', 'all'].includes(state)) return
  const draft = params.get('draft')
  const split = draft === 'yes' || draft === 'no' ? 'draft:' + (draft === 'yes') : ''
  params.delete(mode + '_username')
  const filters = [state === 'all' ? '' : 'state:' + state, split, listArguments(url.href)].filter(
    Boolean
  )
  const results: Review[] = []
  let total = 0
  let cursor = ''
  let reviewed: number | undefined
  let remaining: number | undefined
  for (let page = 0; page < 5; page++) {
    const args = ['first:100', ...filters]
    if (cursor) args.push('after:' + JSON.stringify(cursor))
    const count = (kind: 'reviewed' | 'not-reviewed') =>
      ['state:opened', split, listArguments(reviewUrl(href, username, kind))].filter(Boolean).join(',')
    const totals =
      page === 0 && username && state === 'opened'
        ? 'reviewed:mergeRequests(' +
          count('reviewed') +
          '){count} remaining:mergeRequests(' +
          count('not-reviewed') +
          '){count}'
        : ''
    const query =
      'query ReviewFocusContributors {currentUser {username} project:' +
      scope +
      '{' +
      totals +
      ' mergeRequests(' +
      args.join(',') +
      '){count pageInfo{hasNextPage endCursor} ' +
      reviewFields +
      '}}}'
    const response = await fetch('/api/graphql?' + new URLSearchParams({ query }), {
      signal,
      redirect: 'error'
    })
    if (!response.ok) throw new Error('Contributor data unavailable')
    const payload = await response.json()
    results.push(...parseReviews(payload))
    const project = payload.data.project
    const list = project.mergeRequests
    total = Number(list.count)
    if (page === 0) {
      reviewed = project.reviewed?.count
      remaining = project.remaining?.count
    }
    if (!list.pageInfo?.hasNextPage || !list.pageInfo.endCursor) break
    cursor = list.pageInfo.endCursor
  }
  return { items: results, total, reviewed, remaining }
}
