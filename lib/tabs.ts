import { recall, remember } from './remember'
import { followListLink, listArguments, namespace, states, stateUrl, type State } from './navigation'

async function counts(href: string, signal: AbortSignal) {
  const scope = namespace(href)
  if (!scope) return
  const filters = listArguments(href)
  const fields = states.map((state) => {
    const args = [filters]
    if (state !== 'all') args.push('state:' + (state === 'drafts' ? 'opened' : state))
    if (state === 'drafts' || state === 'opened') args.push('draft:' + (state === 'drafts'))
    const options = args.filter(Boolean).join(',')
    return state + ':mergeRequests' + (options ? '(' + options + ')' : '') + '{count}'
  })
  const query = 'query ReviewFocusTabs { scope:' + scope + '{' + fields.join(' ') + '} }'
  const response = await fetch('/api/graphql?' + new URLSearchParams({ query }), {
    signal,
    redirect: 'error'
  })
  if (!response.ok) return
  const result = await response.json()
  const values = new Map<State, number>()
  for (const state of states) {
    const value = result?.data?.scope?.[state]?.count
    if (typeof value === 'number') values.set(state, value)
  }
  return values
}

export function draftTabs(signal: AbortSignal) {
  let tab: HTMLElement | undefined
  let original: HTMLAnchorElement | undefined
  let totals: Map<State, number> | undefined
  let filterKey: string | undefined
  let remembered = new Map<string, number>()
  const memory = () =>
    'tabs|' + location.pathname.replace(/\/$/, '') + '|' + listArguments(location.href)
  let request = 0
  const restore: (() => void)[] = []
  const observer = new MutationObserver(paint)
  function cleanup() {
    observer.disconnect()
    tab?.remove()
    original
      ?.closest('ul')
      ?.querySelectorAll('.rf-remembered')
      .forEach((node) => node.remove())
    for (const undo of restore.splice(0)) undo()
  }
  signal.addEventListener('abort', cleanup)

  function paint() {
    if (!original?.isConnected || !tab || signal.aborted) return
    const list = original.closest('ul')
    if (!list) return
    const params = new URLSearchParams(location.search)
    const state = params.get('state') || 'opened'
    const selected = state === 'opened' && params.get('draft') === 'yes' ? 'drafts' : state
    for (const key of states) {
      const link = list.querySelector('[data-testid="' + key + '-issuables-tab"]')?.closest('a')
      if (!link) continue
      const href = stateUrl(location.href, key)
      if (link.href !== href) link.href = href
      const active = selected === key
      link.classList.toggle('active', active)
      link.classList.toggle('gl-tab-nav-item-active', active)
      if (link.getAttribute('aria-selected') !== String(active))
        link.setAttribute('aria-selected', String(active))
      link.tabIndex = active || key === 'drafts' || key === 'opened' ? 0 : -1
      const own = link.querySelector<HTMLElement>('.rf-remembered')
      let badge = link.querySelector<HTMLElement>('.gl-tab-counter-badge:not(.rf-remembered)')
      const value = totals?.get(key)
      // Hold the width of a counter until the real one is there, or the other tabs slide aside.
      const last = value ?? remembered.get(key)
      if (own && (badge || (value !== undefined && key === 'drafts'))) own.remove()
      else if (!badge && last !== undefined && !(value !== undefined && key === 'drafts')) {
        const node = own ?? document.createElement('span')
        if (!own) {
          node.className = 'gl-badge badge badge-pill badge-neutral gl-tab-counter-badge rf-remembered'
          link.append(node)
        }
        const text = last > 999 ? '999+' : String(last)
        if (node.textContent !== text) node.textContent = text
      }
      if (value === undefined) continue
      // GitLab mounts its own counters asynchronously. Only Drafts belongs to us.
      if (!badge) {
        if (key !== 'drafts') continue
        badge = document.createElement('span')
        badge.className = 'gl-badge badge badge-pill badge-neutral gl-tab-counter-badge'
        link.append(badge)
      }
      const node = badge.querySelector('.gl-badge-content') ?? badge
      const text = value > 999 ? '999+' : String(value)
      if (node.textContent?.trim() !== text) node.textContent = text
    }
  }

  return () => {
    const open = document.querySelector('[data-testid="opened-issuables-tab"]')?.closest('a')
    const item = open?.closest('li')
    const list = item?.closest('ul')
    if (!open || !item || !list) return
    const filters = listArguments(location.href)
    if (filters !== filterKey) {
      filterKey = filters
      totals = undefined
      const saved = recall(memory())
      remembered = new Map(
        (Array.isArray(saved) ? saved : []).filter(
          (entry): entry is [string, number] => Array.isArray(entry) && typeof entry[1] === 'number'
        )
      )
      const id = ++request
      void counts(location.href, signal)
        .then((values) => {
          if (id !== request) return
          totals = values
          if (values) remember(memory(), [...values])
          paint()
        })
        .catch(() => {
          if (id === request) filterKey = undefined
        })
    }
    if (tab?.isConnected && open === original) {
      paint()
      return
    }
    cleanup()
    original = open
    tab = document.createElement('li')
    tab.className = item.className
    tab.setAttribute('role', 'presentation')
    const link = document.createElement('a')
    link.className = 'nav-link gl-tab-nav-item'
    link.setAttribute('role', 'tab')
    const label = document.createElement('span')
    label.dataset.testid = 'drafts-issuables-tab'
    label.textContent = 'Drafts'
    link.append(label, document.createTextNode(' '))
    tab.append(link)
    item.after(tab)
    for (const [index, key] of states.entries()) {
      const anchor = list.querySelector('[data-testid="' + key + '-issuables-tab"]')?.closest('a')
      if (!anchor) continue
      const attrs = ['href', 'aria-posinset', 'aria-setsize', 'tabindex', 'aria-selected', 'class'].map(
        (name) => [name, anchor.getAttribute(name)] as const
      )
      const badge = anchor.querySelector('.gl-badge-content')
      const previous = badge?.textContent
      const navigate = (event: MouseEvent) => {
        event.stopImmediatePropagation()
        followListLink(event, anchor)
      }
      anchor.addEventListener('click', navigate, true)
      restore.push(() => {
        anchor.removeEventListener('click', navigate, true)
        for (const [name, value] of attrs)
          if (value === null) anchor.removeAttribute(name)
          else anchor.setAttribute(name, value)
        if (badge && previous) badge.textContent = previous
      })
      anchor.setAttribute('aria-posinset', String(index + 1))
      anchor.setAttribute('aria-setsize', String(states.length))
    }
    paint()
    observer.observe(list, {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: ['aria-selected']
    })
  }
}
