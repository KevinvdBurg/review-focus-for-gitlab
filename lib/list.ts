import { mount, unmount } from 'svelte'
import Contributors from './Contributors.svelte'
import { ghost, isNarrowed, lastShape, saveShape, type Shape } from './ghost'
import { followListLink, type Mode } from './navigation'
import { fetchReviews, groupOf, reference, waitingFor, type Group, type Review } from './reviews'
import type { Settings, PageSettings } from './settings'

const rows = 'li.merge-request, [data-testid="merge-request"], [data-testid="merge-request-row"]'
const title = 'a[href*="/-/merge_requests/"]'

function identify(row: HTMLElement) {
  for (const link of row.querySelectorAll<HTMLAnchorElement>(title)) {
    if (link.origin !== location.origin) continue
    const ref = reference(link.pathname)
    if (ref) return ref
  }
}

function badge(text: string, tone = '') {
  const node = document.createElement('span')
  node.className = 'rf-badge'
  node.dataset.tone = tone
  node.textContent = text
  return node
}

const headings: [Group | 'unknown', string][] = [
  ['turn', 'Your turn'],
  ['review', 'Open for review'],
  ['unknown', 'Status unavailable'],
  ['waiting', 'Waiting on others']
]

function badges(item: Review, grouped: boolean) {
  const threads = item.threads + (item.threads === 1 ? ' unresolved thread' : ' unresolved threads')
  const nodes: HTMLElement[] = []
  // Only a blocker you can act on deserves an alarming color.
  if (item.reason) {
    const text = item.reason === 'Unresolved discussions' && item.threads ? threads : item.reason
    nodes.push(badge(text, item.mine ? 'Blocked' : ''))
  } else if (item.label === 'Ready') nodes.push(badge('Ready to merge', 'Ready'))
  else if (!grouped || item.label === 'Pipeline running') nodes.push(badge(item.label))
  if (item.turn && !grouped) nodes.push(badge('Your turn', 'turn'))
  if (item.approved) nodes.push(badge('Approved by you', 'Ready'))
  if (item.threads && item.reason !== 'Unresolved discussions') nodes.push(badge(threads))
  return nodes
}

function decorate(row: HTMLElement, item: Review, prefs: Settings, grouped: boolean) {
  row.classList.toggle('rf-mine', item.mine)
  row.classList.toggle('rf-draft', prefs.dimDrafts && item.label === 'Draft')
  row.classList.toggle('rf-approved', prefs.approvals && item.approved)
  // One-line rows can cut the title off.
  const link = row.querySelector<HTMLElement>('.issue-title-text')
  if (link) link.title = link.textContent?.trim() ?? ''
  const nodes = badges(item, grouped)
  const key = nodes.map((node) => node.dataset.tone + ':' + node.textContent).join('|')
  const existing = row.querySelector<HTMLElement>('.rf-badges')
  if (existing) {
    if (existing.dataset.key !== key) existing.replaceChildren(...nodes)
    existing.dataset.key = key
    return
  }
  const anchor =
    row.querySelector('.issuable-reference, [data-testid="issuable-reference"]') ??
    row.querySelector(title)
  if (!anchor) return
  const group = document.createElement('span')
  group.className = 'rf-badges'
  group.dataset.key = key
  group.append(...nodes)
  const info = anchor.closest('.issuable-info')
  if (info) info.append(group)
  else anchor.after(group)
}

function clean(row: HTMLElement) {
  row.classList.remove(
    'rf-mine',
    'rf-draft',
    'rf-hidden',
    'rf-approved',
    'rf-waiting',
    'rf-hover',
    'rf-faded'
  )
  row.style.removeProperty('order')
  row.querySelector('.issue-title-text')?.removeAttribute('title')
  row.querySelector('.rf-badges')?.remove()
}

export function reviewList(settings: PageSettings, signal: AbortSignal) {
  const { prefs } = settings
  const cache = new Map<string, Review>()
  let href = location.href
  const requested = new Set<string>()
  const tracked = new Map<HTMLElement, string>()
  let yourTurn = false
  let status = ''
  let slow: ReturnType<typeof setTimeout> | undefined
  let tooSlow = false
  let container: Element | null = null
  let area: Element | null = null
  let placeholder: HTMLElement | undefined
  let frame = 0
  const toggled = new Map<string, boolean>()
  const headers = new Map(
    headings.map(([name, label]) => {
      const node = document.createElement('li')
      node.className = 'rf-group'
      node.dataset.group = name
      const button = document.createElement('button')
      button.type = 'button'
      button.onclick = () => {
        toggled.set(name, button.getAttribute('aria-expanded') !== 'true')
        render()
      }
      const count = document.createElement('b')
      const summary = document.createElement('span')
      button.append(label, count, summary)
      node.append(button)
      return [name, { node, button, count, summary }] as const
    })
  )
  function ungroup() {
    for (const { node } of headers.values()) node.remove()
    container?.classList.remove('rf-grouped', 'rf-lines')
  }
  function hold(waiting: boolean) {
    const target = waiting ? area : null
    if (placeholder && placeholder.parentElement !== target) {
      placeholder.parentElement?.classList.remove('rf-loading')
      placeholder.remove()
      placeholder = undefined
    }
    if (!target || placeholder) return
    const params = new URLSearchParams(location.search)
    const shape = lastShape(
      prefs.group && (params.get('state') || 'opened') === 'opened' && params.get('draft') !== 'yes'
    )
    if (shape.side) panel.style.setProperty('--rf-side', shape.side + 'px')
    placeholder = ghost(shape)
    target.classList.add('rf-loading')
    target.append(placeholder)
  }
  function measure() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (!container?.isConnected || placeholder || pending) return
      const blocks: (Shape['blocks'][number] & { top: number })[] = []
      for (const node of container.querySelectorAll<HTMLElement>(':scope > *')) {
        const { top, height } = node.getBoundingClientRect()
        if (!height) continue
        const button = node.matches('.rf-group') ? node.querySelector('button') : null
        blocks.push({
          top,
          height: Math.round(height * 10) / 10,
          ...(button && {
            label: button.firstChild?.textContent ?? '',
            open: button.getAttribute('aria-expanded') === 'true'
          })
        })
      }
      blocks.sort((a, b) => a.top - b.top)
      const start = panel.querySelector('.categories')?.getBoundingClientRect().top
      const end = panel.querySelector('aside > :last-child')?.getBoundingClientRect().bottom
      saveShape({
        // The empty status row above the placeholder still takes its 10px of padding.
        side: start && end ? Math.round((end - start - 10) * 10) / 10 : undefined,
        blocks: blocks.map(({ top: _, ...block }) => block)
      })
    })
  }
  const chips = document.createElement('div')
  chips.className = 'rf-chips'
  function chip(label: string, remove: () => void) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label + ' ×'
    button.setAttribute('aria-label', 'Remove ' + label + ' filter')
    button.onclick = () => {
      remove()
      render()
    }
    chips.append(button)
  }
  function refresh() {
    // Keep the current groups in place until the new data arrives.
    requested.clear()
    scan()
  }
  const panel = document.createElement('div')
  panel.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null
    if (link instanceof HTMLAnchorElement) followListLink(event, link)
  })
  panel.className = settings.collapsed ? 'rf-panel rf-folded' : 'rf-panel'
  function highlight(mode: Mode, name: string) {
    for (const [row, key] of tracked) {
      const item = cache.get(key)
      const match = mode === 'author' ? item?.author === name : item?.reviewers.includes(name)
      row.classList.toggle('rf-hover', !!name && !!match)
      row.classList.toggle('rf-faded', !!name && !match)
    }
  }
  const sidebar = prefs.sidebar
    ? mount(Contributors, {
        target: panel,
        props: {
          initial: settings,
          host: panel,
          refresh,
          toggleTurn: () => {
            yourTurn = !yourTurn
            render()
          },
          highlight,
          choose: (name: string) => {
            status = name
            render()
          }
        }
      })
    : null
  function detach() {
    panel.parentElement?.classList.remove('rf-docked')
    panel.remove()
  }

  function render() {
    if (signal.aborted) return
    const items: Review[] = []
    for (const key of tracked.values()) {
      const item = cache.get(key)
      if (item) items.push(item)
    }
    sidebar?.update(items, pending > 0, status, yourTurn, tracked.size - items.length)
    chips.replaceChildren()
    if (yourTurn)
      chip('Your turn', () => {
        yourTurn = false
      })
    if (status)
      chip(status, () => {
        status = ''
      })
    const bulk = [...tracked.keys()].some((row) => row.querySelector('input[type="checkbox"]'))
    const params = new URLSearchParams(location.search)
    // Bulk edit selects hidden rows too, so everything it can change has to stay visible.
    const groupable =
      prefs.group &&
      !bulk &&
      !yourTurn &&
      !status &&
      (params.get('state') || 'opened') === 'opened' &&
      params.get('draft') !== 'yes' &&
      [...tracked.keys()].every((row) => row.parentElement === container)
    const grouped = groupable && items.length > 0
    // Rows change shape once their status is known, so hold them back while the first data is due.
    const waiting =
      (prefs.group || prefs.oneLine) &&
      !bulk &&
      !items.length &&
      pending > 0 &&
      !tooSlow &&
      container?.parentElement === area
    hold(waiting)
    if (!waiting) {
      clearTimeout(slow)
      slow = undefined
      if (!pending) tooSlow = false
    } else
      slow ??= setTimeout(() => {
        tooSlow = true
        render()
      }, 4000)
    const groups = new Map<string, Review[]>()
    const sizes = new Map<string, number>()
    for (const key of grouped ? tracked.values() : []) {
      const item = cache.get(key)
      const name = item ? groupOf(item) : 'unknown'
      sizes.set(name, (sizes.get(name) ?? 0) + 1)
      if (item) groups.set(name, [...(groups.get(name) ?? []), item])
    }
    // A search or a list with nothing else to show should not look empty.
    const narrowed = isNarrowed(params)
    const only = narrowed || sizes.size === 1
    const isOpen = (name: string) => toggled.get(name) ?? (name !== 'waiting' || only)
    if (!grouped) for (const { node } of headers.values()) node.remove()
    container?.classList.toggle('rf-grouped', grouped)
    container?.classList.toggle('rf-lines', prefs.oneLine && !bulk)
    for (const [index, [name]] of grouped ? headings.entries() : []) {
      const header = headers.get(name)
      if (!header) continue
      const size = sizes.get(name)
      if (!size) {
        header.node.remove()
        continue
      }
      header.node.style.order = String(index * 2)
      header.button.setAttribute('aria-expanded', String(isOpen(name)))
      header.count.textContent = String(size)
      const reasons = new Map<string, number>()
      if (name === 'waiting')
        for (const item of groups.get(name) ?? []) {
          const reason = waitingFor(item)
          reasons.set(reason, (reasons.get(reason) ?? 0) + 1)
        }
      header.summary.textContent =
        name === 'unknown' && pending
          ? 'Loading…'
          : [...reasons]
              .sort((a, b) => b[1] - a[1])
              .map(([reason, count]) => reason + ' ' + count)
              .join(' · ')
      if (header.node.parentElement !== container) container?.append(header.node)
    }
    const dim = prefs.dimOthers && items.some((item) => item.turn)
    let visible = 0
    for (const [row, key] of tracked) {
      const item = cache.get(key)
      if (item) decorate(row, item, prefs, grouped)
      const name = item ? groupOf(item) : 'unknown'
      if (grouped) row.style.order = String(headings.findIndex(([group]) => group === name) * 2 + 1)
      else row.style.removeProperty('order')
      row.classList.toggle('rf-waiting', dim && !!item && !item.turn)
      const filtered = !!item && ((yourTurn && !item.turn) || (!!status && item.label !== status))
      const hide = !bulk && (filtered || (grouped && !isOpen(name)))
      row.classList.toggle('rf-hidden', hide)
      if (!hide) visible++
    }
    if (yourTurn || status) {
      if (bulk) chips.append('Filters are paused during bulk edit')
      else if (!visible && tracked.size) chips.append('No matches on this page')
    } else if (items.length && !pending && !bulk) measure()
  }

  const queue: { project: string; ids: string[] }[] = []
  function dispatch() {
    while (pending < 4 && queue.length && !signal.aborted) {
      const batch = queue.shift()
      if (batch) void load(batch.project, batch.ids)
    }
  }
  let pending = 0
  async function load(project: string, ids: string[]) {
    pending++
    try {
      for (const { key, review } of await fetchReviews(project, ids, signal)) cache.set(key, review)
    } catch {
      // Keep native rows visible when GitLab refuses or interrupts a request.
      for (const iid of ids) cache.delete(project + '!' + iid)
    } finally {
      pending--
      dispatch()
      render()
    }
  }

  function scan() {
    if (signal.aborted) return
    if (location.href !== href) {
      href = location.href
      yourTurn = false
      status = ''
      toggled.clear()
      highlight('author', '')
      sidebar?.navigate(href)
    }
    const projects = new Map<string, string[]>()
    const previous = new Map(tracked)
    tracked.clear()
    for (const row of document.querySelectorAll<HTMLElement>(rows)) {
      if (row.parentElement?.closest(rows)) continue
      const ref = identify(row)
      if (!ref) continue
      if (previous.get(row) !== ref.key) clean(row)
      previous.delete(row)
      tracked.set(row, ref.key)
      if (requested.has(ref.key)) continue
      requested.add(ref.key)
      const ids = projects.get(ref.project) ?? []
      ids.push(ref.iid)
      projects.set(ref.project, ids)
    }
    for (const row of previous.keys()) clean(row)
    const first = tracked.keys().next().value
    const list =
      first?.closest('.issuable-list, [role="table"], [role="grid"], ul, ol') ??
      first?.parentElement ??
      document.querySelector('.issuable-list-container .issuable-list')
    if (container !== list) ungroup()
    container = list
    area =
      list?.closest('.issuable-list-container') ??
      list?.parentElement ??
      document.querySelector('.issuable-list-container') ??
      null
    if (sidebar && area && area !== document.body && panel.parentElement !== area) {
      detach()
      area.classList.add('rf-docked')
      area.prepend(panel)
    }
    if (!list) {
      chips.remove()
      hold((prefs.group || prefs.oneLine) && !!area?.querySelector('.gl-skeleton-loader'))
      if (area) sidebar?.update([], !area.querySelector('.gl-empty-state'), '', false, 0)
      else detach()
      return
    }
    if (sidebar && list.previousElementSibling !== chips) list.before(chips)
    for (const [project, ids] of projects) {
      for (let i = 0; i < ids.length; i += 100) queue.push({ project, ids: ids.slice(i, i + 100) })
    }
    dispatch()
    render()
  }
  signal.addEventListener('abort', () => {
    clearTimeout(slow)
    cancelAnimationFrame(frame)
    hold(false)
    ungroup()
    chips.remove()
    detach()
    if (sidebar) void unmount(sidebar)
    for (const row of tracked.keys()) clean(row)
  })
  return scan
}
