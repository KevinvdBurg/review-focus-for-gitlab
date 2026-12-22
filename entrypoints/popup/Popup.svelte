<script lang="ts">
  import { onMount } from 'svelte'
  import { builtin, defaults, readSettings, settingsKey, type Settings } from '../../lib/settings'
  import { pattern, register, scriptId } from '../../lib/sites'

  const options = [
    ['reviews', 'Review status and filters'],
    ['separateDrafts', 'Separate Drafts tab'],
    ['sidebar', 'Contributors sidebar'],
    ['group', 'Group open MRs by who has to act'],
    ['oneLine', 'One line per merge request'],
    ['approvals', 'Highlight my approvals'],
    ['dimOthers', 'Dim MRs waiting on others'],
    ['dimDrafts', 'Dim draft merge requests'],
    ['mergeStatus', 'Merge status at the top of MRs'],
    ['threads', 'Threads that need your reply'],
    ['shortcuts', 'Shift+J: mark viewed, go to next file'],
    ['issues', 'Highlight issues assigned to me'],
    ['filters', 'Remember list filters']
  ] satisfies [keyof Settings, string][]

  let site = $state('')
  let enabled = $state(false)
  let ready = $state(false)
  let message = $state('')
  let prefs = $state({ ...defaults })

  onMount(() => {
    void initialize().catch(() => (message = 'Could not load site settings.'))
  })

  async function initialize() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (tab?.url && /^https?:/.test(tab.url)) {
      site = new URL(tab.url).origin
      prefs = await readSettings(site)
      enabled =
        builtin.includes(site) ||
        (await chrome.scripting.getRegisteredContentScripts({ ids: [scriptId(site)] })).length > 0
    }
    ready = true
  }

  async function toggleSite() {
    const origins = [pattern(site)]
    const ids = [scriptId(site)]
    try {
      if (enabled) {
        await chrome.scripting.unregisterContentScripts({ ids })
        await chrome.permissions.remove({ origins })
      } else {
        if (!(await chrome.permissions.request({ origins }))) return
        await register(site)
      }
      enabled = !enabled
      message = 'Reload your GitLab tabs to apply site access.'
    } catch {
      message = 'Could not update site access. Check Chrome site permissions.'
    }
  }

  async function change(key: keyof Settings) {
    prefs[key] = !prefs[key]
    try {
      await chrome.storage.local.set({ [settingsKey(site)]: $state.snapshot(prefs) })
      message = ''
    } catch {
      prefs[key] = !prefs[key]
      message = 'Settings could not be saved.'
    }
  }
</script>

<header>
  <img src="/32.png" width="26" height="26" alt="" />
  <div><strong>Review Focus</strong><small>{site ? new URL(site).host : 'GitLab'}</small></div>
</header>
{#if ready && site && enabled}
  {#each options as [key, label]}
    <label>{label}<input type="checkbox" checked={prefs[key]} onchange={() => change(key)} /></label>
  {/each}
  <footer>
    <button
      onclick={async () => {
        prefs = { ...defaults }
        await chrome.storage.local.remove(settingsKey(site))
      }}
    >
      Reset settings
    </button>
    {#if !builtin.includes(site)}<button onclick={toggleSite}>Remove site</button>{/if}
  </footer>
{:else if ready && site}
  <p>Enable only on a GitLab instance you trust.</p>
  <button class="primary" onclick={toggleSite}>Enable on this site</button>
{:else if ready}
  <p>Open a GitLab tab to manage its settings.</p>
{/if}
{#if message}<p role="alert">{message}</p>{/if}

<style>
  :global(body) {
    color-scheme: light dark;
    margin: 0;
    width: 300px;
    padding: 14px 16px;
    background: light-dark(#fff, #212126);
    color: light-dark(#303030, #ececef);
    font:
      14px/1.45 system-ui,
      sans-serif;
  }
  header,
  footer,
  label {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  header {
    padding-bottom: 12px;
    border-bottom: 1px solid #8885;
    margin-bottom: 5px;
  }
  small {
    display: block;
    color: light-dark(#626168, #bfbfc3);
    overflow-wrap: anywhere;
  }
  label,
  footer {
    justify-content: space-between;
  }
  label {
    padding: 8px 0;
    cursor: pointer;
    font-size: 13px;
  }
  input {
    appearance: none;
    flex: none;
    width: 30px;
    height: 18px;
    border-radius: 12px;
    background: #737278;
    cursor: pointer;
    margin: 0;
  }
  input:checked {
    background: #1f75cb;
  }
  input:before {
    content: '';
    display: block;
    margin: 3px;
    background: white;
    width: 12px;
    height: 12px;
    border-radius: 50%;
  }
  input:checked:before {
    transform: translateX(12px);
  }
  footer {
    border-top: 1px solid #8885;
    margin-top: 6px;
    padding-top: 12px;
  }
  button {
    font: inherit;
    font-size: 13px;
    color: inherit;
    cursor: pointer;
    background: transparent;
    border: 1px solid #8888;
    border-radius: 6px;
    padding: 5px 10px;
  }
  button:hover {
    background: #8882;
  }
  .primary {
    color: white;
    background: #1068bf;
  }
</style>
