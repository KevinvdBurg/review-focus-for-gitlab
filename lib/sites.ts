import { builtin } from './settings.ts'

export function pattern(origin: string) {
  const { protocol, hostname } = new URL(origin)
  return protocol + '//' + hostname + '/*'
}

export function scriptId(origin: string) {
  const { protocol, hostname } = new URL(origin)
  return 'review-' + protocol + hostname
}

export async function register(origin: string) {
  const script = chrome.runtime.getManifest().content_scripts?.[0]
  if (!script?.js) throw new Error('Missing content script')
  await chrome.scripting.registerContentScripts([
    {
      id: scriptId(origin),
      matches: [pattern(origin)],
      js: script.js,
      css: script.css,
      runAt: 'document_start'
    }
  ])
}

// Chrome drops registered scripts when an extension updates, but keeps the access you granted.
export async function restore() {
  const { origins = [] } = await chrome.permissions.getAll()
  const known = new Set((await chrome.scripting.getRegisteredContentScripts()).map(({ id }) => id))
  for (const granted of origins) {
    if (!/^https?:\/\/[^*/]+\/\*$/.test(granted)) continue
    const { origin } = new URL(granted.slice(0, -1))
    if (builtin.includes(origin) || known.has(scriptId(origin))) continue
    await register(origin)
  }
}
