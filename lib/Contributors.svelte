<script lang="ts">
  import { untrack } from 'svelte'
  import { overview, summarize } from './contributors'
  import { personUrl, reviewFilter, reviewUrl, type Mode } from './navigation'
  import type { Review } from './reviews'

  let {
    initial,
    host,
    refresh,
    toggleTurn,
    highlight,
    choose
  }: {
    initial: { collapsed: boolean; reviewers: boolean }
    host: HTMLElement
    refresh: () => void
    toggleTurn: () => void
    highlight: (mode: Mode, name: string) => void
    choose: (label: string) => void
  } = $props()
  let href = $state(location.href)
  let params = $derived(new URL(href).searchParams)
  const key = 'contributors:' + location.origin
  let isOpen = $derived((params.get('state') || 'opened') === 'opened')
  const saved = untrack(() => initial)
  let mode = $state<Mode>(
    untrack(() => params.has('reviewer_username') || (saved.reviewers && !params.has('author_username')))
      ? 'reviewer'
      : 'author'
  )
  let collapsed = $state(saved.collapsed)
  let page = $state.raw<Review[]>([])
  let loading = $state(false)
  let status = $state('')
  let yourTurn = $state(false)
  let unavailable = $state(0)
  let turnCount = $derived(page.filter((item) => item.turn).length)
  let revision = $state(0)
  let extra = $state.raw<Awaited<ReturnType<typeof overview>>>()
  let selected = $derived(params.get(mode + '_username'))
  let username = $derived(page[0]?.username ?? '')
  let active = $derived(reviewFilter(href, username))
  let items = $derived(extra?.items ?? page)
  let reviewedCount = $derived(extra?.reviewed ?? page.filter((i) => i.approved).length)
  let remainingCount = $derived(extra?.remaining ?? page.filter((i) => !i.mine && !i.approved).length)
  let groups = $derived(summarize(items, mode))
  let max = $derived(groups[0]?.items.length || 1)
  let totals = $derived.by(() => {
    const counts = new Map<string, number>()
    for (const item of page) counts.set(item.label, (counts.get(item.label) ?? 0) + 1)
    return [...counts]
  })

  const colors: Record<string, string> = {
    Ready: '#2da160',
    'In review': '#428fdc',
    Blocked: '#de6a4c',
    'Pipeline running': '#1c9b95',
    Checking: '#9897a0',
    Draft: '#9897a0',
    Merged: '#9068d8',
    Closed: '#ba4646'
  }
  function save() {
    document.documentElement.dataset.rfSidebar = collapsed ? 'closed' : 'open'
    void chrome.storage.local.set({ [key]: { mode, collapsed } })
  }
  $effect(() => {
    host.classList.toggle('rf-folded', collapsed)
    if (collapsed) highlight(mode, '')
  })
  $effect(() => {
    revision
    const name = username
    const current = mode
    extra = undefined
    if (
      collapsed ||
      !name ||
      (!selected &&
        !active &&
        !document.querySelector('.gl-pagination, [data-testid="pagination"], .gl-keyset-pagination'))
    )
      return
    const controller = new AbortController()
    void overview(href, current, name, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) extra = result
      })
      .catch(() => {})
    return () => controller.abort()
  })
  export function navigate(url: string) {
    href = url
  }
  export function update(
    list: Review[],
    busy: boolean,
    category: string,
    turn: boolean,
    missing: number
  ) {
    page = list
    loading = busy
    status = category
    yourTurn = turn
    unavailable = missing
  }

  function safeLink(value?: string | null) {
    if (!value) return undefined
    try {
      const url = new URL(value, location.origin)
      if (url.origin === location.origin) return url.href
    } catch {}
  }
</script>

<aside aria-label="Contributors">
  <header>
    {#if !collapsed}
      <strong>Contributors</strong>
      <button
        class="icon"
        title="Refresh contributors"
        aria-label="Refresh contributors"
        disabled={loading}
        onclick={() => {
          revision++
          refresh()
        }}
      >
        ↻
      </button>
    {/if}
    <button
      class="icon"
      title={collapsed ? 'Show contributors' : 'Hide contributors'}
      aria-label={collapsed ? 'Show contributors' : 'Hide contributors'}
      aria-expanded={!collapsed}
      onclick={() => {
        collapsed = !collapsed
        save()
      }}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        aria-hidden="true"
      >
        <rect x="1.5" y="2" width="13" height="12" rx="2" /><path d="M9.5 2v12" />
      </svg>
    </button>
  </header>
  {#if !collapsed}
    {#if !loading && unavailable}
      <p role="status">{unavailable} unavailable · shown unfiltered</p>
    {/if}
    {#if isOpen}
      {#if params.get('draft') !== 'yes'}
        <button
          type="button"
          class="turn"
          aria-pressed={yourTurn}
          onclick={toggleTurn}
          title="Filter this page to merge requests waiting on you"
          disabled={!yourTurn && !turnCount}
        >
          Your turn {#if page.length || !loading}<b>{turnCount}</b>{/if}
        </button>
      {/if}
      <div class="reviews" style:visibility={username ? 'visible' : 'hidden'}>
        <a
          class={{ chosen: active === 'reviewed' }}
          href={reviewUrl(href, username, active === 'reviewed' ? undefined : 'reviewed')}
        >
          Reviewed <b>{reviewedCount}</b>
        </a>
        <a
          class={{ chosen: active === 'not-reviewed' }}
          href={reviewUrl(href, username, active === 'not-reviewed' ? undefined : 'not-reviewed')}
        >
          Not reviewed <b>{remainingCount}</b>
        </a>
      </div>
    {/if}
    <div class="modes">
      {#each ['author', 'reviewer'] as role}
        <button
          aria-pressed={mode === role}
          onclick={() => {
            mode = role === 'author' ? 'author' : 'reviewer'
            save()
            highlight(mode, '')
          }}
        >
          {role === 'author' ? 'Authors' : 'Reviewers'}
        </button>
      {/each}
    </div>
    <div class="categories">
      {#each totals as [label, count]}
        <button
          aria-pressed={status === label}
          title={'Filter this page by ' + label}
          onclick={() => choose(status === label ? '' : label)}
        >
          <i style:background={colors[label]}></i>{label}
          {count}
        </button>
      {/each}
    </div>
    {#if selected}
      <a class="clear" href={personUrl(href, mode, selected)}>Clear @{selected} ×</a>
    {/if}
    {#each groups as group (group.username)}
      <div class={{ person: true, chosen: selected === group.username }}>
        <a
          class="name"
          href={personUrl(href, mode, group.username)}
          title={(selected === group.username ? 'Clear filter for ' : 'Filter by ') + group.username}
          onmouseenter={() => highlight(mode, group.username)}
          onmouseleave={() => highlight(mode, '')}
          onfocus={() => highlight(mode, group.username)}
          onblur={() => highlight(mode, '')}
        >
          {#if safeLink(group.avatar)}
            <img src={safeLink(group.avatar)} alt="" loading="lazy" width="24" height="24" />
          {:else}<span class="avatar">{group.name[0]}</span>{/if}
          <span class="details">
            <span class="username">{group.name}</span>
            <span class="bar" style:width={(group.items.length / max) * 100 + '%'}>
              {#each group.counts as [label, count]}<span
                  style:background={colors[label]}
                  style:flex-grow={count}
                ></span>{/each}
            </span>
          </span>
          <b>{group.items.length}</b>
        </a>
        <div class="meta">
          {#each group.counts as [label, count]}
            <span><i style:background={colors[label]}></i>{count} {label.toLowerCase()}</span>
          {/each}
          {#if group.idle >= 7}<span class="idle" title="Longest time since an update">
              {group.idle}d idle
            </span>{/if}
        </div>
        {#if group.counts.has('Blocked')}
          <details>
            <summary>Why blocked?</summary>
            {#each group.items.filter((i) => i.label === 'Blocked') as item}
              <a href={safeLink(item.url)} title={item.title}>!{item.iid} · {item.reason}</a>
            {/each}
          </details>
        {/if}
      </div>
    {:else}
      {#if loading}
        <p class="placeholder" role="status"><span>Loading contributors…</span></p>
      {:else}
        <p>No matching contributors</p>
      {/if}
    {/each}
    {#if extra && extra.total > items.length}<p>
        Showing {items.length} of {extra.total} merge requests
      </p>{/if}
  {/if}
</aside>

<style>
  .placeholder {
    height: var(--rf-side, 50vh);
    margin: 0;
    background: repeating-linear-gradient(
      var(--gl-background-color-subtle, #8882) 0 28px,
      transparent 28px 62px
    );
  }
  .placeholder span {
    position: absolute;
    clip-path: inset(50%);
  }
  aside {
    font-size: 13px;
    color: var(--gl-text-color-default, inherit);
    padding: 0 12px 12px;
  }
  header,
  .name,
  .modes,
  .reviews,
  .meta,
  .categories {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  header {
    height: 42px;
  }
  header strong {
    font-size: 14px;
    margin-right: auto;
  }
  a,
  button {
    font: inherit;
    color: inherit;
    cursor: pointer;
    background: transparent;
    border: 0;
    border-radius: 6px;
    text-decoration: none;
  }
  button:hover,
  a:hover,
  .person:hover {
    background: var(--gl-background-color-subtle, #8882);
    text-decoration: none;
  }
  .icon {
    display: grid;
    place-items: center;
    min-width: 28px;
    height: 28px;
    font-size: 19px;
  }
  /* GitLab's stylesheet fills SVGs, which overrides the fill attribute. */
  .icon svg {
    fill: none;
  }
  .modes,
  .reviews {
    margin: 6px 0 10px;
  }
  .modes {
    background: var(--gl-background-color-subtle, #8882);
    padding: 3px;
    border-radius: 8px;
    gap: 2px;
  }
  .modes button,
  .reviews a {
    flex: 1;
    text-align: center;
    padding: 5px 0;
    white-space: nowrap;
  }
  .turn {
    width: 100%;
    padding: 5px 0;
  }
  .turn:disabled {
    opacity: 0.65;
    cursor: default;
  }
  .turn,
  .reviews a {
    border: 1px solid var(--gl-border-color-default, #8885);
  }
  .modes button[aria-pressed='true'] {
    background: var(--gl-background-color-default, Canvas);
    box-shadow: 0 1px 3px #0002;
    font-weight: 600;
  }
  .categories,
  .meta {
    flex-wrap: wrap;
    font-size: 12px;
    gap: 3px 6px;
    color: var(--gl-text-color-subtle, inherit);
  }
  .categories {
    padding-bottom: 10px;
  }
  .categories button {
    padding: 3px;
  }
  .turn[aria-pressed='true'],
  .categories [aria-pressed='true'],
  .chosen {
    background: var(--gl-background-color-info-subtle, #1f75cb22);
    color: var(--gl-text-color-link, #1f75cb);
  }
  i {
    display: inline-block;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    margin-right: 4px;
    vertical-align: 1px;
  }
  .person {
    border-top: 1px solid var(--gl-border-color-default, #8885);
    padding: 7px 4px;
  }
  .name {
    display: flex;
    padding: 4px 0;
    gap: 8px;
  }
  .details {
    min-width: 0;
    flex: 1;
  }
  .username {
    display: block;
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
    font-weight: 600;
  }
  img,
  .avatar {
    border-radius: 50%;
    width: 24px;
    height: 24px;
  }
  .avatar {
    background: #8883;
    display: grid;
    place-items: center;
  }
  .bar {
    margin-top: 5px;
    height: 4px;
    border-radius: 2px;
    display: flex;
    overflow: hidden;
  }
  .idle {
    color: var(--gl-text-color-warning, #c17d10);
  }
  details,
  .meta {
    margin-left: 32px;
  }
  details,
  .clear {
    font-size: 12px;
    margin-top: 3px;
  }
  .clear,
  details a {
    display: block;
    padding: 4px;
  }
  summary,
  .clear,
  details a {
    cursor: pointer;
    color: var(--gl-text-color-link, #1f75cb);
  }
</style>
