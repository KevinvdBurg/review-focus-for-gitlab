// Shapes and counts from the last visit, so a page can load without moving. Never request content.
const store = 'review-focus:layout'
const limit = 40

function all(): [string, unknown][] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(store) ?? '[]')
    return Array.isArray(value)
      ? value.filter((entry) => Array.isArray(entry) && entry.length === 2)
      : []
  } catch {
    return []
  }
}

export function recall(key: string) {
  return all().find(([name]) => name === key)?.[1]
}

export function remember(key: string, value: unknown) {
  const entries = all()
  if (JSON.stringify(entries[0]) === JSON.stringify([key, value])) return
  try {
    localStorage.setItem(
      store,
      JSON.stringify([[key, value], ...entries.filter(([name]) => name !== key)].slice(0, limit))
    )
  } catch {
    // Without storage the page uses its default shape.
  }
}
