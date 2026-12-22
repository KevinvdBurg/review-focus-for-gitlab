export const builtin = ['https://gitlab.com']
export const defaults = {
  reviews: true,
  separateDrafts: true,
  sidebar: true,
  group: true,
  oneLine: true,
  dimOthers: false,
  approvals: true,
  dimDrafts: true,
  threads: true,
  mergeStatus: true,
  shortcuts: true,
  issues: true,
  filters: false
}
export type Settings = typeof defaults
export function settingsKey(origin: string) {
  return 'settings:' + origin
}
export async function readSettings(origin: string) {
  return (await readPageSettings(origin)).prefs
}

export async function readPageSettings(origin: string) {
  const key = settingsKey(origin)
  const sidebar = 'contributors:' + origin
  const values = await chrome.storage.local.get([key, sidebar])
  const stored = values[sidebar]
  const panel = stored && typeof stored === 'object' ? stored : {}
  return {
    prefs: parseSettings(values[key]),
    collapsed: 'collapsed' in panel && panel.collapsed === true,
    reviewers: 'mode' in panel && panel.mode === 'reviewer'
  }
}

export type PageSettings = Awaited<ReturnType<typeof readPageSettings>>

function parseSettings(stored: unknown): Settings {
  const result = { ...defaults }
  if (!stored || typeof stored !== 'object') return result
  for (const [name, value] of Object.entries(stored)) {
    if (isSetting(name) && typeof value === 'boolean') result[name] = value
  }
  return result
}

function isSetting(key: string): key is keyof Settings {
  return Object.hasOwn(defaults, key)
}
