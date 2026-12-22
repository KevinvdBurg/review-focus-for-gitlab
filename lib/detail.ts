import * as v from 'valibot'
import { parseReviews, reviewFields, type Review } from './reviews.ts'

const discussionPage = v.array(
  v.object({
    notes: v.array(
      v.object({
        id: v.number(),
        resolvable: v.boolean(),
        resolved: v.nullish(v.boolean()),
        system: v.boolean(),
        author: v.object({ username: v.string() })
      })
    )
  })
)

// A thread needs a reply when someone else has the last word in a thread you started or on your own request.
export function unresolved(page: unknown, username: string, own: boolean) {
  return v.parse(discussionPage, page).flatMap(({ notes }) => {
    const first = notes[0]
    if (!first?.resolvable || first.resolved) return []
    const last = notes.filter((note) => !note.system).at(-1)
    const involved = own || first.author.username === username
    return [{ id: first.id, reply: involved && !!last && last.author.username !== username }]
  })
}

const approvalState = v.object({
  approvals_required: v.nullish(v.number()),
  approvals_left: v.nullish(v.number())
})
type Approvals = v.InferOutput<typeof approvalState>

const pipelines: Record<string, [string, string]> = {
  FAILED: ['Pipeline failed', 'Blocked'],
  CANCELED: ['Pipeline canceled', 'Blocked'],
  RUNNING: ['Pipeline running', ''],
  PENDING: ['Pipeline running', ''],
  CREATED: ['Pipeline running', ''],
  PREPARING: ['Pipeline running', ''],
  WAITING_FOR_RESOURCE: ['Pipeline running', '']
}

export function mergeStatus(review: Review, pipeline?: string | null, approvals?: Approvals) {
  if (review.label === 'Merged' || review.label === 'Closed') return []
  const parts: [text: string, tone: string][] = []
  const ci = pipelines[pipeline?.toUpperCase() ?? '']
  if (review.label === 'Draft') parts.push(['Draft', ''])
  // Threads and pipelines have their own, more specific entry.
  const covered =
    (review.reason === 'Unresolved discussions' && review.threads) ||
    (review.reason === 'Pipeline must pass' && ci)
  if (review.reason && !covered) parts.push([review.reason, 'Blocked'])
  if (ci) parts.push(ci)
  const required = approvals?.approvals_required ?? 0
  const left = approvals?.approvals_left ?? 0
  if (left > 0 && required >= left) parts.push([`${required - left} of ${required} approvals`, ''])
  if (review.threads)
    parts.push([review.threads + (review.threads === 1 ? ' open thread' : ' open threads'), ''])
  if (parts.length) return parts
  if (review.label === 'Ready') return [['Ready to merge', 'Ready']] as typeof parts
  if (review.label === 'Checking') return [['Checking merge status', '']] as typeof parts
  return []
}

const statusResponse = v.object({
  data: v.object({
    project: v.object({
      mergeRequests: v.object({
        nodes: v.array(v.object({ headPipeline: v.nullish(v.object({ status: v.string() })) }))
      })
    })
  })
})

async function json(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, redirect: 'error' })
  if (!response.ok) throw new Error('GitLab request failed')
  return response.json()
}

async function requestStatus(project: string, iid: string, signal: AbortSignal) {
  const query = `query ReviewFocusDetail($path: ID!, $ids: [String!]) {
  currentUser { username }
  project(fullPath: $path) { mergeRequests(iids: $ids) { ${reviewFields.replace('iid', 'iid headPipeline { status }')} } }
}`
  const variables = JSON.stringify({ path: project, ids: [iid] })
  const base = '/api/v4/projects/' + encodeURIComponent(project) + '/merge_requests/' + iid
  const [payload, approvals] = await Promise.all([
    json('/api/graphql?' + new URLSearchParams({ query, variables }), signal),
    json(base + '/approvals', signal)
      .then((data) => v.parse(approvalState, data))
      .catch(() => undefined)
  ])
  const review = parseReviews(payload)[0]
  const pipeline = v.parse(statusResponse, payload).data.project.mergeRequests.nodes[0]?.headPipeline
  if (!review) throw new Error('Merge request unavailable')
  return { review, parts: mergeStatus(review, pipeline?.status, approvals) }
}

type Thread = ReturnType<typeof unresolved>[number]

function threadNav(label: string, title: string) {
  const node = document.createElement('div')
  node.className = 'rf-nav'
  node.setAttribute('role', 'group')
  node.setAttribute('aria-label', label)
  node.title = title
  const text = document.createElement('span')
  text.setAttribute('role', 'status')
  node.append(text)
  let items: Thread[] = []
  let current: number | undefined
  function jump(step: number) {
    const index = items.findIndex((item) => item.id === current)
    const next = index < 0 ? (step > 0 ? 0 : items.length - 1) : index + step
    const position = (next + items.length) % items.length
    const item = items[position]
    if (!item) return
    current = item.id
    const id = 'note_' + item.id
    const target = document.getElementById(id)
    if (target) target.scrollIntoView({ block: 'center' })
    else location.hash = id
    text.textContent = label + ' ' + (position + 1) + ' of ' + items.length
  }
  for (const [step, name] of [
    [-1, 'Previous'],
    [1, 'Next']
  ] as const) {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.step = name
    button.setAttribute('aria-label', name + ': ' + label.toLowerCase())
    button.onclick = () => jump(step)
    node.append(button)
  }
  return {
    node,
    update(list: Thread[]) {
      items = list
      node.hidden = !list.length
      const index = list.findIndex((item) => item.id === current)
      text.textContent = label + ' ' + (index < 0 ? list.length : index + 1 + ' of ' + list.length)
    }
  }
}

export function detailOverview(
  project: string,
  type: 'merge_requests' | 'issues',
  iid: string,
  prefs: { threads: boolean; mergeStatus: boolean },
  signal: AbortSignal
) {
  const request = type === 'merge_requests'
  const replies = threadNav(
    'Needs your reply',
    request
      ? 'Open threads where someone else had the last word: yours, and all threads on your own merge requests'
      : 'Open threads you started where someone else had the last word'
  )
  // GitLab only has its own open thread navigation on merge requests.
  const open = request ? undefined : threadNav('Unresolved', 'Unresolved threads')
  const threads = document.createElement('div')
  threads.className = 'rf-threads'
  threads.append(...(open ? [open.node] : []), replies.node)
  threads.hidden = true
  const status = document.createElement('button')
  status.type = 'button'
  status.className = 'rf-status'
  status.title = 'Go to the merge section'
  status.hidden = true
  status.onclick = () =>
    document
      .querySelector('.mr-state-widget, [data-testid="mr-widget-app"]')
      ?.scrollIntoView({ block: 'start' })

  async function loadThreads(username: string, own: boolean) {
    const items: Thread[] = []
    const endpoint = '/api/v4/projects/' + encodeURIComponent(project) + '/' + type + '/' + iid
    for (let page = 1; ; page++) {
      const data = await json(endpoint + '/discussions?per_page=100&page=' + page, signal)
      items.push(...unresolved(data, username, own))
      if (!Array.isArray(data) || data.length < 100) break
    }
    open?.update(items)
    const waiting = items.filter((item) => item.reply)
    replies.update(waiting)
    threads.hidden = !(open ? items.length : waiting.length)
  }

  let running = false
  let again = false
  async function load() {
    if (signal.aborted) return
    if (running) {
      again = true
      return
    }
    running = true
    try {
      let username: string
      let own = false
      if (request) {
        const { review, parts } = await requestStatus(project, iid, signal)
        ;({ username, mine: own } = review)
        status.replaceChildren(
          ...parts.map(([text, tone]) => {
            const part = document.createElement('span')
            part.textContent = text
            part.dataset.tone = tone
            return part
          })
        )
        status.hidden = !prefs.mergeStatus || !parts.length
      } else {
        const user = await json('/api/v4/user', signal)
        username = v.parse(v.object({ username: v.string() }), user).username
      }
      if (prefs.threads)
        await loadThreads(username, own).catch(() => {
          threads.hidden = true
        })
    } catch {
      // Wrong counts are worse than none. GitLab's own controls stay available.
      status.hidden = true
      threads.hidden = true
    } finally {
      running = false
      if (again) {
        again = false
        void load()
      }
    }
  }

  // GitLab renders replies, resolutions and approvals as notes, so those tell when to load again.
  function signature() {
    const notes = document.querySelectorAll('#notes [id^="note_"], .notes [id^="note_"]').length
    const counter = document.querySelector('[data-testid="discussions-counter-text"] .gl-sr-only')
    return notes + ':' + (counter?.textContent?.trim() ?? '')
  }
  let seen = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  const observer = new MutationObserver(() => {
    timer ??= setTimeout(() => {
      timer = undefined
      const next = signature()
      if (next === seen) return
      seen = next
      void load()
    }, 1500)
  })
  let hiddenAt = 0
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) hiddenAt = Date.now()
      else if (Date.now() - hiddenAt > 30000) void load()
    },
    { signal }
  )
  signal.addEventListener('abort', () => {
    observer.disconnect()
    clearTimeout(timer)
    status.remove()
    threads.remove()
  })

  let started = false
  return () => {
    const actions = document.querySelector('.merge-request-tabs-actions')
    const header = document.querySelector(
      request
        ? '.merge-request-sticky-header-wrapper, .merge-request-tabs-container'
        : '.issue-details .detail-page-header, .work-item-view h1, main h1, #content-body h1'
    )
    if (!header) return
    if (request && !status.isConnected) {
      // Reserve the line on open requests so the page doesn't jump when the status arrives.
      if (!started)
        status.hidden =
          !prefs.mergeStatus || !document.querySelector('.merge-request-details .badge-success')
      header.after(status)
    }
    if (!threads.isConnected) {
      if (request && actions) actions.prepend(threads)
      else (status.isConnected ? status : header).after(threads)
    }
    if (started) return
    started = true
    seen = signature()
    observer.observe(document.querySelector('main, #content-body') ?? document.body, {
      subtree: true,
      childList: true,
      characterData: true
    })
    void load()
  }
}

function currentFile(files: HTMLElement[]) {
  // The sticky header covers the top, so skip a file that only peeks out from under it.
  const header = document.querySelector('.merge-request-sticky-header')
  const top = Math.max(0, header?.getBoundingClientRect().bottom ?? 0) + 60
  return files.findIndex((file) => file.getBoundingClientRect().bottom > top)
}

// GitLab's current diff view shows all files and has its own V shortcut.
function viewAndAdvance(files: HTMLElement[]) {
  const index = currentFile(files)
  const file = files[index]
  const box = file?.querySelector<HTMLInputElement>('input[data-viewed-checkbox]')
  if (!box || box.disabled) return false
  if (!box.checked) box.click()
  // Viewing a file collapses it, so wait for the new layout before scrolling.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => files[index + 1]?.scrollIntoView({ block: 'start' }))
  )
  return true
}

export function reviewShortcut(event: KeyboardEvent) {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  )
    return
  const next = event.shiftKey && event.key.toLowerCase() === 'j'
  if (!next && (event.shiftKey || event.key !== 'v')) return
  const target = event.composedPath()[0]
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest('input,textarea,select,[role="textbox"],[role="dialog"],.monaco-editor'))
  )
    return
  const files = [...document.querySelectorAll<HTMLElement>('diff-file')]
  if (files.length) {
    if (!next || !viewAndAdvance(files)) return
    event.preventDefault()
    event.stopPropagation()
    return
  }
  const boxes = document.querySelectorAll<HTMLInputElement>(
    '.diff-files-holder .file-actions input[type="checkbox"], [data-testid="file-header"] input[type="checkbox"][id*="viewed"]'
  )
  const box = boxes[0]
  if (!box || boxes.length !== 1 || box.disabled || box.closest('.vue-recycle-scroller')) return
  event.preventDefault()
  event.stopPropagation()
  if (!next || !box.checked) box.click()
  if (next && box.checked)
    document
      .querySelector<HTMLElement>(
        '.diff-files-holder .gl-pagination [data-testid="nextButton"]:not([disabled])'
      )
      ?.click()
}
