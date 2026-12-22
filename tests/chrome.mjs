import { chromium } from 'playwright'
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'

// Chrome shows a dialog before granting access to a site, which a test can't answer. Grant the
// self-managed site in a copy of the build. Its content script still has to be registered at install.
const dir = await realpath(await mkdtemp(join(tmpdir(), 'review-focus-')))
await cp(resolve('.output/chrome-mv3'), dir, { recursive: true })
const manifestPath = join(dir, 'manifest.json')
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
assert.deepEqual(manifest.content_scripts[0].matches, ['https://gitlab.com/*'])
manifest.host_permissions = ['https://gitlab.example.com/*']
await writeFile(manifestPath, JSON.stringify(manifest))
const id = [...createHash('sha256').update(dir).digest('hex').slice(0, 32)]
  .map((x) => String.fromCharCode(97 + parseInt(x, 16)))
  .join('')
const browser = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir]
})
try {
  const site = 'https://gitlab.example.com'
  const url = site + '/team/tool/-/merge_requests'
  const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker'))
  await assert.doesNotReject(async () => {
    for (let i = 0; i < 50; i++) {
      const scripts = await worker.evaluate(() => chrome.scripting.getRegisteredContentScripts())
      if (scripts.length) return assert.deepEqual(scripts[0].matches, ['https://gitlab.example.com/*'])
      await new Promise((done) => setTimeout(done, 100))
    }
    throw new Error('The granted site was not registered at install')
  })
  const page = await browser.newPage()
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const row = (iid) =>
    '<li class="issue !gl-flex gl-flex-col merge-request"><a href="/team/tool/-/merge_requests/' +
    iid +
    '">Fix ' +
    iid +
    '</a></li>'
  const html =
    '<main><h1>Merge requests</h1><ul class="issuable-list" style="margin:0">' +
    row(1) +
    row(2) +
    '</ul></main>'
  const calls = []
  let fail = false
  let replied = false
  let failThreads = false
  let hold = Promise.resolve()
  let splitDocuments = 0
  await browser.route('**/*', async (route) => {
    const target = new URL(route.request().url())
    if (target.protocol === 'chrome-extension:') return route.continue()
    if (target.origin !== site && target.origin !== 'https://gitlab.com') return route.abort()
    if (target.pathname === '/api/graphql') {
      if (target.searchParams.get('query').includes('ReviewFocusTabs')) {
        return route.fulfill({
          json: {
            data: {
              scope: {
                opened: { count: 1 },
                drafts: { count: 1 },
                merged: { count: 3 },
                closed: { count: 2 },
                all: { count: 7 }
              }
            }
          }
        })
      }
      const { ids } = JSON.parse(target.searchParams.get('variables'))
      calls.push(ids)
      await hold
      if (fail) return route.fulfill({ status: 403 })
      const currentUser = { username: 'jo' }
      const nodes = ids.map((iid) => ({
        iid,
        state: 'opened',
        draft: iid === '2',
        author: { username: 'alex' },
        detailedMergeStatus: 'NOT_APPROVED',
        conflicts: false,
        reviewers: { nodes: [currentUser] },
        approvedBy: { nodes: [] },
        resolvableDiscussionsCount: 1,
        resolvedDiscussionsCount: 0
      }))
      return route.fulfill({ json: { data: { currentUser, project: { mergeRequests: { nodes } } } } })
    }
    if (target.pathname === '/api/v4/user') return route.fulfill({ json: { id: 5, username: 'jo' } })
    if (failThreads && target.pathname.endsWith('/discussions')) return route.fulfill({ status: 500 })
    if (target.pathname.endsWith('/discussions'))
      return route.fulfill({
        json: [
          {
            notes: (replied ? ['jo', 'alex', 'jo'] : ['jo', 'alex']).map((username, index) => ({
              id: 5 + index,
              author: { username },
              system: false,
              resolved: false,
              resolvable: true
            }))
          },
          {
            // The user already answered this one.
            notes: ['alex', 'jo'].map((username, index) => ({
              id: 15 + index,
              author: { username },
              system: false,
              resolved: false,
              resolvable: true
            }))
          }
        ]
      })
    if (target.pathname.endsWith('/approvals'))
      return route.fulfill({ json: { approvals_required: 2, approvals_left: 1 } })
    if (target.pathname.endsWith('/merge_requests/1'))
      return route.fulfill({
        contentType: 'text/html',
        body: '<main><h1>Fix 1</h1><div class="merge-request-sticky-header-wrapper"><div class="merge-request-tabs-container"><div class="merge-request-tabs-actions"></div></div></div><div id="notes"></div><div class="mr-state-widget" style="margin-top:3000px">Merge</div></main>'
      })
    if (target.pathname.endsWith('/merge_requests/2/diffs'))
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<main>' +
          [1, 2, 3]
            .map(
              (id) =>
                '<diff-file style="display:block;height:900px"><input type="checkbox" data-viewed-checkbox id="file' +
                id +
                '"></diff-file>'
            )
            .join('') +
          '</main>'
      })
    if (target.pathname === '/team/split/-/merge_requests') {
      splitDocuments++
      const tabs = ['opened', 'merged', 'closed', 'all']
        .map(
          (state) =>
            '<li class="nav-item"><a href="#" role="tab"><span data-testid="' +
            state +
            '-issuables-tab">' +
            state +
            '</span></a></li>'
        )
        .join('')
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<main><div class="issuable-state-filters"><ul role="tablist">' +
          tabs +
          '</ul></div><div class="issuable-list-container"><ul class="issuable-list">' +
          row(target.searchParams.get('draft') === 'yes' ? 2 : 1) +
          '</ul></div></main>' +
          `<script>
            window.addEventListener('popstate', () => {
              const params = new URLSearchParams(location.search)
              const iid = params.get('draft') === 'yes' ? 2 : params.get('state') === 'merged' ? 3 : 1
              document.querySelector('.issuable-list').innerHTML = [null,${JSON.stringify(row(1))},${JSON.stringify(row(2))},${JSON.stringify(row(3))}][iid]
            })
          </script>`
      })
    }
    const body = target.pathname.endsWith('/diffs')
      ? '<div class="diff-files-holder"><div class="file-actions"><input type="checkbox"></div><div class="gl-pagination"><button data-testid="nextButton" onclick="this.textContent=\'Next clicked\'">Next</button></div><textarea></textarea></div>'
      : target.pathname.endsWith('/issues')
        ? '<main><li class="issue"><a href="/jo" class="gl-avatar-link">Jo</a></li></main>'
        : html
    return route.fulfill({ contentType: 'text/html', body })
  })
  await page.goto(url + '?sort=closed_at_desc&state=opened&first_page_size=100')
  await page.locator('.rf-badges').nth(1).waitFor({ state: 'attached' })
  // GitLab's utility stylesheet can load after the extension's CSS.
  await page.addStyleTag({
    content: String.raw` .\!gl-flex { display: flex !important } svg { fill: currentColor }`
  })
  assert.deepEqual(calls, [['1', '2']])
  const panel = page.getByRole('complementary', { name: 'Contributors' })
  assert.equal(await panel.locator('.icon rect').evaluate((node) => getComputedStyle(node).fill), 'none')
  assert.equal(await page.locator('.rf-bar').count(), 0)
  assert.equal(await page.locator('.rf-chips').isVisible(), false)
  // Request 2 is a draft, so it waits on its author while request 1 needs this user.
  const waiting = page.getByRole('button', { name: /^Waiting on others/ })
  await page.getByRole('button', { name: /^Your turn 1/, expanded: true }).waitFor()
  assert.equal(await waiting.getAttribute('aria-expanded'), 'false')
  assert.equal(await page.locator('li.merge-request:visible a').innerText(), 'Fix 1')
  // Select all in bulk edit also checks hidden rows, so nothing may stay hidden.
  await page
    .locator('li.merge-request')
    .first()
    .evaluate((node) => {
      const input = document.createElement('input')
      input.type = 'checkbox'
      node.prepend(input)
    })
  await page.locator('.rf-group').first().waitFor({ state: 'detached' })
  assert.equal(await page.locator('li.merge-request:visible').count(), 2)
  await page.locator('li.merge-request input').evaluate((node) => node.remove())
  await waiting.click()
  assert.equal(await page.locator('li.merge-request:visible').count(), 2)
  await panel.getByRole('button', { name: 'Reviewers' }).click()
  assert.match(await panel.locator('.name').getAttribute('href'), /reviewer_username=jo/)
  await panel.locator('.name').hover()
  assert.equal(await page.locator('.rf-hover').count(), 2)
  await panel.getByRole('button', { name: 'Authors' }).click()
  assert.match(await panel.locator('.name').getAttribute('href'), /author_username=alex/)
  await panel.getByRole('button', { name: 'Draft 1' }).click()
  assert.equal(await page.locator('li.merge-request:visible a').innerText(), 'Fix 2')
  await panel.getByRole('button', { name: 'Draft 1' }).click()
  await panel.getByRole('button', { name: 'Hide contributors' }).click()
  await panel.getByRole('button', { name: 'Show contributors' }).click()
  await panel.getByRole('button', { name: 'Your turn 1' }).click()
  assert.equal(await page.locator('li.merge-request:visible').count(), 1)
  await page.locator('ul').evaluate((ul, markup) => ul.insertAdjacentHTML('beforeend', markup), row(3))
  await panel.getByRole('button', { name: 'Your turn 2' }).waitFor()
  assert.equal(await page.locator('li.merge-request:visible').count(), 2)
  assert.deepEqual(calls[1], ['3'])
  await panel.getByRole('button', { name: 'Draft 1' }).click()
  assert.match(await page.locator('.rf-chips').innerText(), /No matches on this page/)
  await panel.getByRole('button', { name: 'Hide contributors' }).click()
  await page.getByRole('button', { name: 'Remove Your turn filter' }).click()
  assert.equal(await page.locator('li.merge-request:visible a').innerText(), 'Fix 2')
  await page.getByRole('button', { name: 'Remove Draft filter' }).click()
  assert.equal(await page.locator('.rf-chips').isVisible(), false)
  await panel.getByRole('button', { name: 'Show contributors' }).click()
  fail = true
  await panel.getByRole('button', { name: 'Refresh contributors' }).click()
  await page.getByText(/3 unavailable/).waitFor()
  assert.equal(await page.locator('li.merge-request:visible').count(), 3)
  fail = false
  const popup = await browser.newPage()
  await popup.goto('chrome-extension://' + id + '/popup.html')
  await page.bringToFront()
  // Opening popup.html in a tab does not grant Chrome's toolbar-only activeTab permission.
  await popup.addInitScript((url) => {
    chrome.tabs.query = async () => [{ url }]
  }, url)
  await popup.reload()
  await popup.getByText('Group open MRs by who has to act').click({ timeout: 3000 })
  await page.locator('.rf-group').first().waitFor({ state: 'detached' })
  await popup.getByText('Reset settings').click()
  await page.locator('.rf-group').first().waitFor()
  const save = (prefs) =>
    popup.evaluate(
      (prefs) => chrome.storage.local.set({ 'settings:https://gitlab.example.com': prefs }),
      prefs
    )
  await save({ reviews: false })
  await page.locator('.rf-panel').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.rf-badges').count(), 0)
  await save({ reviews: true, filters: true })
  await page.locator('.rf-badges').nth(2).waitFor({ state: 'attached' })
  await page.goto(url + '?label_name[]=frontend')
  await page.locator('.rf-badges').nth(1).waitFor({ state: 'attached' })
  await page.goto(url)
  await page.getByText('Restore last filters').click()
  await page.waitForURL(/frontend/)
  await page.evaluate(() => history.pushState({}, '', '/team/tool/-/pipelines'))
  await page.locator('.rf-badges').first().waitFor({ state: 'detached' })
  await page.evaluate(() => history.back())
  await page.locator('.rf-badges').nth(1).waitFor({ state: 'attached' })
  await page.goto(url + '/1')
  await page.getByText('Needs your reply 1').waitFor()
  assert.equal(
    await page
      .locator('.rf-status')
      .evaluate((node) => [...node.children].map((x) => x.textContent).join()),
    '1 of 2 approvals,1 open thread'
  )
  await page.getByRole('button', { name: 'Next: needs your reply' }).click()
  assert.equal(new URL(page.url()).hash, '#note_5')
  await page.locator('.rf-status').click()
  assert.ok(await page.evaluate(() => scrollY > 1000), 'the status must lead to the merge section')
  // Answering in GitLab adds a note, which must update the count without a manual refresh.
  replied = true
  await page.locator('#notes').evaluate((node) => (node.innerHTML = '<div id="note_99"></div>'))
  await page.locator('.rf-threads').waitFor({ state: 'hidden' })
  failThreads = true
  await page.reload()
  await page.locator('.rf-status').waitFor()
  assert.equal(await page.locator('.rf-threads').isVisible(), false)
  await page.goto(url + '/2/diffs')
  await page.keyboard.press('Shift+J')
  await page.waitForFunction(() => scrollY >= 900)
  assert.deepEqual(await page.locator('input').evaluateAll((boxes) => boxes.map((box) => box.checked)), [
    true,
    false,
    false
  ])
  await page.keyboard.press('v')
  assert.equal(await page.locator('input:checked').count(), 1, 'GitLab handles V in this view')
  await page.goto(url + '/1/diffs')
  await page.keyboard.press('v')
  assert.equal(await page.locator('input').isChecked(), true)
  await page.keyboard.press('Shift+J')
  assert.equal(await page.locator('input').isChecked(), true)
  await page.getByText('Next clicked').waitFor()
  await page.locator('textarea').press('v')
  assert.equal(await page.locator('input').isChecked(), true)
  await page.goto(site + '/team/tool/-/issues')
  await page.locator('.issue.rf-mine').waitFor()
  // Until the first statuses arrive, neither the full list nor a wrong count may flash by.
  let release
  hold = new Promise((resolve) => (release = resolve))
  await page.goto(url)
  await page.locator('.rf-ghost').waitFor()
  assert.equal(await page.locator('li.merge-request a:visible').count(), 0)
  const tops = (selector) =>
    page.locator(selector).evaluateAll((nodes) =>
      nodes
        .filter((node) => node.offsetHeight)
        .map((node) => Math.round(node.getBoundingClientRect().top))
        .sort((a, b) => a - b)
    )
  const held = await tops('.rf-ghost > *')
  assert.equal((await panel.locator('.turn').innerText()).trim(), 'Your turn')
  release()
  await page.locator('.rf-group').first().waitFor()
  assert.equal(await page.locator('.rf-ghost').count(), 0)
  assert.deepEqual(await tops('.issuable-list > *'), held, 'loading must not move anything')
  assert.equal(await page.locator('li.merge-request a:visible').count(), 1)
  await page.goto('https://gitlab.com/team/tool/-/merge_requests')
  await page.locator('.rf-badges').nth(1).waitFor({ state: 'attached' })
  await page.goto(
    site +
      '/team/split/-/merge_requests?state=opened&sort=closed_at_desc&first_page_size=100&label_name[]=web'
  )
  await page.waitForURL(/draft=no/)
  await page.getByRole('tab', { name: /Drafts.*1/ }).waitFor()
  assert.equal(splitDocuments, 1, 'opening the list must load only one document')
  // GitLab can render or replace its counters after our count request finishes.
  async function renderNativeCounters() {
    await page.evaluate(() => {
      for (const tab of document.querySelectorAll('[role=tab]')) {
        if (tab.querySelector('[data-testid="drafts-issuables-tab"]')) continue
        tab.querySelector('[data-native]')?.remove()
        const badge = document.createElement('span')
        badge.className = 'gl-tab-counter-badge'
        badge.dataset.native = 'true'
        badge.innerHTML = '<span class="gl-badge-content">0</span>'
        tab.append(badge)
      }
    })
    const counts = await page
      .getByRole('tab')
      .evaluateAll((tabs) =>
        tabs.map((tab) =>
          [...tab.querySelectorAll('.gl-tab-counter-badge')].map((b) => b.textContent.trim())
        )
      )
    assert.deepEqual(counts, [['1'], ['1'], ['3'], ['2'], ['7']])
    assert.equal(await page.locator('[data-native]').count(), 4)
  }
  await renderNativeCounters()
  const sidebar = await page.locator('.rf-panel').elementHandle()
  await page.evaluate(() => {
    const url = new URL(location.href)
    url.searchParams.sort()
    history.replaceState(history.state, '', url)
  })
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  )
  assert.equal(
    await sidebar.evaluate((node) => node.isConnected),
    true,
    'query normalization must not remount the sidebar'
  )
  // GitLab's router adds a trailing slash after the links have been rendered.
  await page.evaluate(() =>
    history.replaceState(history.state, '', location.pathname + '/' + location.search)
  )
  await page.getByRole('tab', { name: /Drafts.*1/ }).click()
  assert.equal(splitDocuments, 1, 'the list URL may gain a trailing slash')
  await page.waitForURL(/draft=yes/)
  await renderNativeCounters()
  await page.locator('li.rf-draft').waitFor()
  assert.equal(await page.getByRole('tab', { name: /Drafts/ }).getAttribute('aria-selected'), 'true')
  assert.equal(new URL(page.url()).searchParams.get('label_name[]'), 'web')
  await page.getByRole('tab', { name: /merged.*3/ }).click()
  await page.waitForURL(/state=merged/)
  assert.equal(new URL(page.url()).searchParams.has('draft'), false)
  await page.getByText('Fix 3').waitFor()
  assert.equal(splitDocuments, 1, 'state tabs must switch without reloading GitLab')
  await page.goBack()
  await page.locator('li.rf-draft').waitFor()
  await page.goForward()
  await page.getByText('Fix 3').waitFor()
  await page.getByRole('tab', { name: /opened/i }).click()
  await page.getByText('Fix 1').waitFor()
  assert.equal(await sidebar.evaluate((node) => node.isConnected), true)
  assert.equal(splitDocuments, 1)
  assert.deepEqual(errors, [])
  console.log('Passed Chromium extension checks on both host fixtures')
} finally {
  await browser.close()
  await rm(dir, { recursive: true, force: true })
}
