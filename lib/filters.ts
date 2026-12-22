const allowed =
  /^(state|scope|sort|search|draft|milestone_title|iteration_id|weight|author_username|assignee_username|reviewer_username|label_name|target_branch|source_branch|status|type|ref)(\[\])?$/

export function filterQuery(search: string) {
  const saved = new URLSearchParams()
  for (const [name, value] of new URLSearchParams(search)) {
    if (allowed.test(name)) saved.append(name, value)
  }
  return saved.toString()
}

export async function rememberFilters(signal: AbortSignal) {
  const key = 'filters:' + location.origin + location.pathname
  const query = filterQuery(location.search)
  if (query && query !== 'draft=no') {
    await chrome.storage.local.set({ [key]: query })
    return
  }
  const saved = (await chrome.storage.local.get(key))[key]
  if (signal.aborted || typeof saved !== 'string' || !filterQuery(saved)) return
  const header = document.querySelector('main h1, #content-body h1, .page-title')
  if (!header) return
  const bar = document.createElement('div')
  bar.className = 'rf-bar'
  const link = document.createElement('a')
  link.textContent = 'Restore last filters'
  link.href = '?' + filterQuery(saved)
  link.title = [...new URLSearchParams(saved)].map(([key, value]) => key + ' = ' + value).join(', ')
  const forget = document.createElement('button')
  forget.type = 'button'
  forget.textContent = 'Forget'
  forget.onclick = () => {
    void chrome.storage.local.remove(key)
    bar.remove()
  }
  bar.append(link, forget)
  header.after(bar)
  signal.addEventListener('abort', () => bar.remove())
}
