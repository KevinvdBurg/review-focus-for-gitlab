# Review Focus for GitLab

See which GitLab merge requests need you, what blocks the rest and which threads need your reply.

GitLab lists open merge requests in one long list, whether they need you or not. This Chrome extension changes that on the pages you already use:

- The merge request list is grouped by who has to act, with your turn at the top.
- A merge request shows what is left before it can merge: conflicts, pipeline, approvals and open threads.
- You can jump between the threads that need your reply.
- Shift+J marks a file as viewed and goes to the next one.

It works on GitLab.com and self-managed GitLab, and uses your existing GitLab session, so there is no access token to set up.

## Install

1. Unzip the release archive, or run `npm ci` and `npm run build` with Node.js 22.18 or newer.
2. Open `chrome://extensions` in Chrome and turn on Developer mode.
3. Click **Load unpacked** and select the directory containing `manifest.json`. For a local build, select `.output/chrome-mv3`.
4. Reload your GitLab tabs. Disable the previous UX Enhancer extension to avoid duplicate controls and keyboard shortcuts.

GitLab.com is enabled by default. For a self-managed instance, open that site, click the extension and choose **Enable on this site**. Chrome asks for access to that host. Reload the tab after granting access. The site stays enabled when the extension updates. The extension expects GitLab at the root of the host.

## Review a merge request

Open merge requests are grouped by who has to act:

- **Your turn** needs your review, or is your own blocked or ready request.
- **Open for review** has no blockers or unresolved threads, and you haven't approved it.
- **Waiting on others** is collapsed and lists the reasons: unresolved threads, conflicts, pipelines or requests that are ready to merge. It opens by default when you search or filter.

Groups cover the current page and keep GitLab's sort order inside each group. Bulk edit shows the ungrouped list, because GitLab's "select all" also selects hidden rows. Each request takes one line. Hover over it for the reviewers and the full title. Both options can be turned off in the popup.

Use GitLab's search to narrow results across pages. In the Contributors sidebar, select **Your turn** or a status to filter the current page. Remove either filter with the × on its chip above the list, even when the sidebar is collapsed. Use the sidebar refresh button to fetch new data. If GitLab can't return a row's status, the row stays visible and the sidebar reports it.

- The **Your turn** filter shows requests where you're a reviewer and haven't approved yet, plus your own blocked or ready requests. It excludes drafts and closed or merged requests.
- **Drafts** sits beside **Open**. Both tabs use GitLab filters across pages. Switching tabs keeps the search, sort and page size. Merged, Closed and All remove the draft filter.
- **Contributors** ranks authors and reviewers by merge request count. Hover over a person to highlight their rows. Click a name to filter across pages or click it again to clear. The sidebar remembers the selected role and whether it was collapsed.
- **Reviewed** and **Not reviewed** filter across pages. Status buttons filter the current page. Expand **Why blocked?** to see reasons and links. The sidebar marks the oldest inactivity per person once it reaches seven days.
- A purple edge marks your own requests and issues assigned to you. Blue highlights requests you approved. The popup lets you dim requests waiting on others.
- On an open merge request, a line above the description lists what is left before it can merge: conflicts, pipeline, approvals and open threads. Click it to go to the merge section.
- **Needs your reply** counts open threads where someone else had the last word. It covers threads you started, and all threads on your own merge requests. Use its arrows to move between them. Counts update after a reply, a resolved thread or an approval. Issues show the same counter for threads you started, plus one for all unresolved threads.
- In the diff view, **Shift+J** marks the current file as viewed and goes to the next one. GitLab's own **V** toggles Viewed. In GitLab's older single-file view, the extension adds **V** too.

Open the extension popup to change settings for the current site. **Remember list filters** is off by default. When enabled, it saves supported filters per list and offers **Restore last filters** on a later visit. **Forget** removes the saved query for that list.

## Scope and data

The popup and contributor sidebar use Svelte. The content script uses TypeScript and native browser APIs. It reads merge requests in batches of up to 100 per project and limits concurrent batches to four. It fetches discussions only on detail pages. The contributor summary covers up to 500 requests on paginated lists. Status and contributor data stay in memory for the current page.

Settings and saved filters, including search text, use local Chrome extension storage. To keep the page still while it loads, the extension also keeps row heights, group names and tab counts of recent lists in the site's local storage. That includes no request titles. The extension sends API requests only to the current GitLab origin. It has no telemetry, background polling or personal access token setup. It doesn't migrate settings from the previous extension.

This rewrite focuses on review and discussion workflows. It leaves out the command panel, starred boards, to-do enhancements, notifications, issue validation, scoped label editing, project logos, reviewer assignment, quick reactions and branch deletion.

## Development

- `npm run dev` starts WXT development mode.
- `npm run check` checks TypeScript and Svelte.
- `npm test` runs the unit tests.
- `npx playwright install chromium` installs the browser for `npm run test:e2e`. The test loads the production extension in a temporary profile, intercepts GitLab requests and supplies fixture pages. It simulates the active tab when opening the popup as a standalone page.
- `npm run zip` packages the extension in `.output`.

Before rolling out to a new GitLab version, verify the project and group lists, a work item, a merge request with unresolved discussions and a single-file diff while signed in. GitLab can change the DOM independently of its API.

Started as a rewrite of [UX Enhancer for GitLab](https://github.com/puyt/ux-enhancer-for-gitlab) by Sven Depondt and contributors. Several features come from that project, but the code is new. Licensed under [Apache 2.0](LICENSE).
