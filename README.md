<div align="center">

<img src="public/128.png" width="96" alt="">

# Review Focus for GitLab

**See which GitLab merge requests need you and what blocks the rest.**

A Chrome extension for GitLab.com and self-managed GitLab.

[![Release](https://img.shields.io/github/v/release/KevinvdBurg/review-focus-for-gitlab)](https://github.com/KevinvdBurg/review-focus-for-gitlab/releases/latest) [![License](https://img.shields.io/github/license/KevinvdBurg/review-focus-for-gitlab)](LICENSE)

[**Download**](https://github.com/KevinvdBurg/review-focus-for-gitlab/releases/latest) · [Install](#install) · [What you get](#what-you-get) · [Privacy](#privacy) · [Report a problem](https://github.com/KevinvdBurg/review-focus-for-gitlab/issues)

</div>

GitLab shows open merge requests in one long list, and you have to work out yourself which ones are waiting for you. This extension does that for you.

## Install

1. Download the `chrome.zip` file from the [latest release](https://github.com/KevinvdBurg/review-focus-for-gitlab/releases/latest) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** in the top right.
3. Click **Load unpacked** and select the unzipped folder.
4. Open the merge requests of a project on GitLab.com. Reload the page if it was already open.

Keep the folder, Chrome loads the extension from there. To update, replace the files in it with the new version and click the reload icon on `chrome://extensions`.

You need to be signed in to GitLab. You don't need an access token.

### Self-managed GitLab

The extension is only on for GitLab.com by default. To use it on your own GitLab:

1. Open your GitLab and click the extension's icon. You may find it behind the puzzle piece in the toolbar.
2. Click **Enable on this site** and allow access.
3. Reload the page.

This doesn't work if your GitLab runs in a subfolder, like `example.com/gitlab`.

## What you get

### In the merge request list

Open merge requests are in three groups:

- **Your turn** is waiting for your review, or is your own and is blocked or ready to merge.
- **Open for review** has nothing blocking it, and you haven't approved it yet.
- **Waiting on others** is collapsed and shows why, like a failed pipeline or open threads.

The groups only cover the page you're on, not the whole project.

Drafts get their own tab next to Open. The Contributors sidebar shows who has the most merge requests. Click a name to see only theirs.

Your own merge requests have a purple edge, the ones you approved are blue.

### In a merge request

- A line above the description shows what is left before you can merge. Click it to go to the merge section.
- **Needs your reply** counts the open threads where someone else had the last word. Use the arrows to go through them.
- `Shift+J` marks a file as viewed and goes to the next one.

Click the extension's icon to turn off anything you don't want.

## Privacy

The extension only talks to the GitLab you have open. It has no tracking, and everything it saves stays in your browser.

## Development

You need [Node.js](https://nodejs.org) 22.18 or newer. To load your own build, select `.output/chrome-mv3`.

```sh
npm ci
npm run dev       # start with live reload
npm run check     # TypeScript and Svelte
npm test          # unit tests
npm run test:e2e  # browser test, run npx playwright install chromium first
npm run build     # build in .output/chrome-mv3
npm run zip       # build the zip in .output
```

GitLab changes its pages now and then, which can break things here. If something looks off, please [open an issue](https://github.com/KevinvdBurg/review-focus-for-gitlab/issues) with your GitLab version.

## Thanks

Thanks to Sven Depondt and the other contributors of [UX Enhancer for GitLab](https://github.com/puyt/ux-enhancer-for-gitlab) for the inspiration.

## License

[Apache 2.0](LICENSE)
