import * as v from 'valibot'

const user = v.object({
  username: v.string(),
  name: v.optional(v.string()),
  avatarUrl: v.nullish(v.string())
})
const people = v.object({ nodes: v.array(user) })
const request = v.object({
  iid: v.string(),
  title: v.optional(v.string()),
  webUrl: v.optional(v.string()),
  updatedAt: v.optional(v.string()),
  state: v.string(),
  draft: v.boolean(),
  detailedMergeStatus: v.nullable(v.string()),
  conflicts: v.nullable(v.boolean()),
  author: v.nullable(user),
  reviewers: people,
  approvedBy: people,
  resolvableDiscussionsCount: v.nullable(v.number()),
  resolvedDiscussionsCount: v.nullable(v.number())
})
const response = v.object({
  data: v.object({
    currentUser: user,
    project: v.object({ mergeRequests: v.object({ nodes: v.array(request) }) })
  })
})

export const reviewFields = `nodes {
        iid title webUrl updatedAt state draft detailedMergeStatus conflicts
        resolvableDiscussionsCount resolvedDiscussionsCount
        author { username name avatarUrl }
        reviewers { nodes { username name avatarUrl } }
        approvedBy { nodes { username } }
      }`

export const query = `query ReviewFocus($path: ID!, $ids: [String!]) {
  currentUser { username }
  project(fullPath: $path) {
    mergeRequests(iids: $ids, first: 100) {
      ${reviewFields}
    }
  }
}`

const blockers = new Map([
  ['CONFLICT', 'Merge conflicts'],
  ['CI_MUST_PASS', 'Pipeline must pass'],
  ['DISCUSSIONS_NOT_RESOLVED', 'Unresolved discussions'],
  ['NEED_REBASE', 'Rebase required'],
  ['BLOCKED_STATUS', 'Blocked by another merge request'],
  ['COMMITS_STATUS', 'No commits'],
  ['MERGE_REQUEST_BLOCKED', 'Blocked by another merge request'],
  ['LOCKED_LFS_FILES', 'Locked files'],
  ['LOCKED_PATHS', 'Locked paths'],
  ['STATUS_CHECKS_MUST_PASS', 'Status checks must pass'],
  ['TITLE_REGEX', 'Title does not match the required format'],
  ['JIRA_ASSOCIATION_MISSING', 'Missing Jira reference'],
  ['SECURITY_POLICY_VIOLATIONS', 'Security policy violations'],
  ['REQUESTED_CHANGES', 'Changes requested'],
  ['EXTERNAL_STATUS_CHECKS', 'External checks pending']
])

export function describe(mr: v.InferOutput<typeof request>, username: string) {
  const author = mr.author?.username
  const mine = author === username
  const reviewers = mr.reviewers.nodes.map((person) => person.username)
  const approved = mr.approvedBy.nodes.some((person) => person.username === username)
  const open = mr.state.toLowerCase() === 'opened'
  const code = mr.detailedMergeStatus?.toUpperCase() ?? ''
  const reason = mr.conflicts ? 'Merge conflicts' : blockers.get(code)
  const threads = Math.max(0, (mr.resolvableDiscussionsCount ?? 0) - (mr.resolvedDiscussionsCount ?? 0))
  function status() {
    if (!open) return mr.state.toLowerCase() === 'merged' ? 'Merged' : 'Closed'
    if (mr.draft || code === 'DRAFT_STATUS') return 'Draft'
    if (reason) return 'Blocked'
    if (code === 'CI_STILL_RUNNING') return 'Pipeline running'
    if (code === 'MERGEABLE') return 'Ready'
    if (code === 'CHECKING' || code === 'PREPARING' || code === 'UNCHECKED') return 'Checking'
    return 'In review'
  }
  const label = status()
  const turn =
    open &&
    label !== 'Draft' &&
    (mine ? label === 'Ready' || label === 'Blocked' : reviewers.includes(username) && !approved)
  return {
    author,
    mine,
    reviewers,
    approved,
    label,
    turn,
    reason,
    threads,
    username,
    creator: mr.author,
    people: mr.reviewers.nodes,
    title: mr.title,
    url: mr.webUrl,
    updatedAt: mr.updatedAt,
    iid: mr.iid
  }
}
export type Review = ReturnType<typeof describe>
export type Group = 'turn' | 'review' | 'waiting'

export function groupOf(item: Review): Group {
  if (item.turn) return 'turn'
  const reviewable = ['In review', 'Pipeline running', 'Checking'].includes(item.label)
  return reviewable && !item.mine && !item.approved && !item.threads ? 'review' : 'waiting'
}

// The next thing that has to happen, used to summarize the waiting group.
export function waitingFor(item: Review) {
  if (item.reason) return item.reason
  if (item.threads) return 'Unresolved discussions'
  if (item.label === 'Ready') return 'Ready to merge'
  return item.mine ? 'Your requests in review' : 'Approved by you'
}

export function parseReviews(payload: unknown) {
  const { data } = v.parse(response, payload)
  return data.project.mergeRequests.nodes.map((mr) => describe(mr, data.currentUser.username))
}

export async function fetchReviews(path: string, ids: string[], signal: AbortSignal) {
  const params = new URLSearchParams({ query, variables: JSON.stringify({ path, ids }) })
  const result = await fetch('/api/graphql?' + params, { signal, redirect: 'error' })
  if (!result.ok) throw new Error('Review data unavailable')
  return parseReviews(await result.json()).map((review) => ({
    key: path + '!' + review.iid,
    review
  }))
}

export function reference(path: string) {
  const match = /^\/(.+?)\/-\/merge_requests\/(\d+)\/?$/.exec(path)
  if (!match?.[1] || !match[2]) return
  const project = match[1]
  return { project, iid: match[2], key: project + '!' + match[2] }
}
