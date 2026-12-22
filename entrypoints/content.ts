import { defineContentScript } from 'wxt/utils/define-content-script'
import { builtin, readPageSettings, settingsKey } from '../lib/settings'
import { draftTabs } from '../lib/tabs'
import { reviewList } from '../lib/list'
import { detailOverview, reviewShortcut } from '../lib/detail'
import { rememberFilters } from '../lib/filters'
import '../lib/content.css'

function observe(root: Element, selector: string, scan: () => void, signal: AbortSignal) {
  let queued = false
  const observer = new MutationObserver((records) => {
    if (queued) return
    for (const record of records) {
      if (
        record.target instanceof Element &&
        record.target.closest('.rf-bar,.rf-badges,.rf-panel,.rf-group')
      )
        continue
      const changed = [...record.addedNodes, ...record.removedNodes]
      if (
        (record.type === 'attributes' &&
          record.target instanceof Element &&
          record.target.closest(selector)) ||
        changed.some(
          (node) =>
            node instanceof Element &&
            !node.matches('.rf-bar,.rf-badges') &&
            (node.matches(selector) || node.querySelector(selector))
        )
      ) {
        queued = true
        queueMicrotask(() => {
          queued = false
          if (!signal.aborted) scan()
        })
        break
      }
    }
  })
  observer.observe(root, { subtree: true, childList: true, attributeFilter: ['href'] })
  signal.addEventListener('abort', () => {
    observer.disconnect()
  })
  scan()
}

async function assignedIssues(root: Element, signal: AbortSignal) {
  const response = await fetch('/api/v4/user', { signal, redirect: 'error' })
  if (!response.ok) return
  const user: unknown = await response.json()
  if (
    signal.aborted ||
    !user ||
    typeof user !== 'object' ||
    !('username' in user) ||
    typeof user.username !== 'string'
  )
    return
  const username = user.username
  const selector = 'li.issue, .board-card, [data-testid="work-item-row"], [data-testid="issuable-item"]'
  function scan() {
    for (const row of root.querySelectorAll(selector)) {
      const avatars = row.querySelectorAll<HTMLAnchorElement>(
        'a.gl-avatar-link, [data-testid*="assignee"] a, a[data-testid*="assignee"], .board-card-assignee a'
      )
      row.classList.toggle(
        'rf-mine',
        [...avatars].some(
          (a) =>
            a.pathname === '/' + username &&
            !a.closest('.issuable-authored, [data-testid="issuable-author"]')
        )
      )
    }
  }
  observe(root, selector + ', a.gl-avatar-link, [data-testid*="assignee"]', scan, signal)
  signal.addEventListener('abort', () =>
    root.querySelectorAll('.rf-mine').forEach((row) => row.classList.remove('rf-mine'))
  )
}

// GitLab moves pagination parameters to the end after its initial query.
function routeKey(path: string, params: URLSearchParams) {
  const sorted = new URLSearchParams(params)
  sorted.sort()
  return path + '?' + sorted
}

export default defineContentScript({
  matches: builtin.map((site) => site + '/*'),
  runAt: 'document_start',
  main(ctx) {
    let controller: AbortController | undefined
    let route = ''
    let generation = 0
    let currentList: { path: string; root: Element; update: () => void } | undefined
    async function start(force = false) {
      const path = location.pathname.replace(/\/$/, '')
      const next = routeKey(path, new URLSearchParams(location.search))
      if (!force && next === route) return
      route = next
      const current = ++generation
      if (!force && currentList?.path === path && currentList.root.isConnected) {
        currentList.update()
        return
      }
      currentList = undefined
      const list =
        /\/(?:-\/|dashboard\/)(merge_requests|issues|work_items|boards(?:\/\d+)?|pipelines)$/.exec(
          path
        )?.[1]
      const detail = /^\/(.+?)\/-\/(merge_requests|issues|work_items)\/(\d+)(?:\/(diffs))?$/.exec(path)
      if (!list && !detail) {
        controller?.abort()
        return
      }
      const settings = await readPageSettings(location.origin)
      if (current !== generation || ctx.signal.aborted) return
      // Replace the UI in one turn so it never paints at full width between routes.
      controller?.abort()
      controller = new AbortController()
      const { signal } = controller
      const { prefs, collapsed } = settings
      if (list === 'merge_requests') {
        const url = new URL(location.href)
        const params = url.searchParams
        if (
          prefs.separateDrafts &&
          (params.get('state') || 'opened') === 'opened' &&
          !params.has('draft')
        ) {
          // Set the filter before GitLab reads the URL. Later SPA changes need a router notification.
          params.set('draft', 'no')
          route = routeKey(path, params)
          history.replaceState(history.state, '', url)
          if (document.readyState !== 'loading') {
            window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }))
            if (current !== generation) return
          }
        }
        if (prefs.reviews && prefs.sidebar) {
          document.documentElement.dataset.rfSidebar = collapsed ? 'closed' : 'open'
          signal.addEventListener('abort', () => {
            delete document.documentElement.dataset.rfSidebar
          })
        }
      }
      if (document.readyState === 'loading') {
        await new Promise<void>((resolve) =>
          document.addEventListener('DOMContentLoaded', () => resolve(), { once: true })
        )
      }
      if (signal.aborted) return
      const root = document.querySelector('main, #content-body, .content-wrapper') ?? document.body
      if (list === 'merge_requests') {
        const tabs = prefs.separateDrafts ? draftTabs(signal) : undefined
        const rows = prefs.reviews ? reviewList(settings, signal) : undefined
        let filters: AbortController | undefined
        function saveFilters() {
          if (!prefs.filters) return
          filters?.abort()
          filters = new AbortController()
          void rememberFilters(filters.signal)
        }
        signal.addEventListener('abort', () => filters?.abort())
        saveFilters()
        if (tabs)
          observe(root, '.issuable-state-filters, [data-testid="opened-issuables-tab"]', tabs, signal)
        if (rows)
          observe(
            root,
            '.issuable-list-container, .issuable-list, .gl-empty-state, .gl-skeleton-loader, input[type="checkbox"], li.merge-request, [data-testid="merge-request"], [data-testid="merge-request-row"], a[href*="/-/merge_requests/"]',
            rows,
            signal
          )
        currentList = {
          path,
          root,
          update() {
            saveFilters()
            tabs?.()
            rows?.()
          }
        }
        return
      }
      if (list && prefs.filters) void rememberFilters(signal)
      if (list && /^(issues|boards|work_items)/.test(list) && prefs.issues) {
        void assignedIssues(root, signal).catch(() => undefined)
      }
      if (!detail?.[1] || !detail[2] || !detail[3]) return
      if (detail[2] === 'merge_requests' && prefs.shortcuts) {
        window.addEventListener('keydown', reviewShortcut, { capture: true, signal })
      }
      if ((prefs.threads || prefs.mergeStatus) && !detail[4] && !detail[1].startsWith('groups/')) {
        const type = detail[2] === 'merge_requests' ? detail[2] : 'issues'
        observe(
          root,
          'h1, .merge-request-tabs-container, .merge-request-tabs-actions, .detail-page-header',
          detailOverview(detail[1], type, detail[3], prefs, signal),
          signal
        )
      }
    }
    const change = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && changes[settingsKey(location.origin)]) void start(true)
    }
    chrome.storage.onChanged.addListener(change)
    // The navigate event fires before history updates location. Read the committed URL.
    if ('navigation' in window && window.navigation instanceof EventTarget) {
      window.navigation.addEventListener('currententrychange', () => void start(), {
        signal: ctx.signal
      })
    } else {
      ctx.addEventListener(window, 'wxt:locationchange', () => void start())
    }
    ctx.addEventListener(document, 'turbo:load', () => void start(true))
    ctx.onInvalidated(() => {
      controller?.abort()
      chrome.storage.onChanged.removeListener(change)
    })
    void start()
  }
})
