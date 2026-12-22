export type Mode = 'author' | 'reviewer'
export type ReviewFilter = 'reviewed' | 'not-reviewed'
export const states = ['opened', 'drafts', 'merged', 'closed', 'all'] as const
export type State = (typeof states)[number]

function freshPage(href: string) {
  const url = new URL(href)
  for (const key of ['page', 'page_after', 'page_before', 'cursor', 'last_page_size'])
    url.searchParams.delete(key)
  url.hash = ''
  return url
}

export function stateUrl(href: string, state: State) {
  const url = freshPage(href)
  url.searchParams.set('state', state === 'drafts' ? 'opened' : state)
  if (state === 'drafts' || state === 'opened')
    url.searchParams.set('draft', state === 'drafts' ? 'yes' : 'no')
  else url.searchParams.delete('draft')
  return url.href
}

export function personUrl(href: string, mode: Mode, name: string) {
  const url = freshPage(href)
  const key = mode + '_username'
  if (url.searchParams.get(key) === name) url.searchParams.delete(key)
  else url.searchParams.set(key, name)
  return url.href
}

const positive = 'approved_by_usernames[]'
const negative = 'not[approved_by_usernames][]'
const excludeAuthor = 'not[author_username][]'

export function reviewFilter(href: string, username: string) {
  const params = new URL(href).searchParams
  if (params.has(positive, username)) return 'reviewed'
  if (params.has(negative, username)) return 'not-reviewed'
}

export function reviewUrl(href: string, username: string, mode?: ReviewFilter) {
  const url = freshPage(href)
  const params = url.searchParams
  if (params.has(negative, username)) params.delete(excludeAuthor, username)
  params.delete(positive, username)
  params.delete(negative, username)
  if (mode) {
    params.set('state', 'opened')
    params.append(mode === 'reviewed' ? positive : negative, username)
    if (mode === 'not-reviewed' && !params.has(excludeAuthor, username))
      params.append(excludeAuthor, username)
  }
  return url.href
}

// GitLab's list URL and its GraphQL API use different names for these filters.
export function listArguments(href: string) {
  const params = new URL(href).searchParams
  const fields: Record<string, string> = {
    author_username: 'authorUsername',
    reviewer_username: 'reviewerUsername',
    search: 'search',
    milestone_title: 'milestoneTitle',
    'label_name[]': 'labelName',
    'assignee_username[]': 'assigneeUsernames',
    'approved_by_usernames[]': 'approvedBy',
    source_branch: 'sourceBranches',
    target_branch: 'targetBranches'
  }
  const args: string[] = []
  const not: string[] = []
  for (const [key, field] of Object.entries(fields)) {
    const array = key.endsWith('[]') || field.endsWith('Branches')
    const values = params.getAll(key)
    if (values.length) args.push(field + ':' + JSON.stringify(array ? values : values[0]))
    const excluded = params.getAll('not[' + key.replace('[]', '') + '][]')
    if (excluded.length) not.push(field + ':' + JSON.stringify(array ? excluded : excluded[0]))
  }
  if (not.length) args.push('not:{' + not.join(',') + '}')
  return args.join(',')
}

export function namespace(href: string) {
  const match = new URL(href).pathname.match(/^\/(groups\/)?(.+?)\/-\/merge_requests\/?$/)
  if (!match?.[2]) return
  return (
    (match[1] ? 'group' : 'project') + '(fullPath:' + JSON.stringify(decodeURIComponent(match[2])) + ')'
  )
}

// GitLab's Vue list listens for history traversal. Keep ordinary links for
// server-rendered pages, modified clicks and destinations outside this list.
export function followListLink(event: MouseEvent, anchor: HTMLAnchorElement) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    anchor.origin !== location.origin ||
    anchor.pathname.replace(/\/$/, '') !== location.pathname.replace(/\/$/, '') ||
    !document.querySelector('.issuable-state-filters [data-testid="opened-issuables-tab"]')
  )
    return

  event.preventDefault()
  const target = new URL(anchor.href)
  const current = new URL(location.href)
  target.pathname = current.pathname
  target.searchParams.sort()
  current.searchParams.sort()
  if (target.href === current.href) return
  history.pushState(history.state, '', anchor.href)
  window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }))
}
