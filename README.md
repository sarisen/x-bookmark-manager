<div align="center">

<img src="assets/banner.png" alt="X Bookmarks Manager" width="100%" />

# X Bookmarks Manager

**Browse, search, archive, and export your X bookmarks in your browser.**

Turn X's bookmarks page into a searchable masonry view, load older bookmarks, and keep a local archive you can export as JSON.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![Manifest V3](https://img.shields.io/badge/Manifest-V3-1d9bf0.svg)](manifest.json)

</div>

## Get started

The extension is not currently listed in a browser extension store, so install it manually:

1. Download this repository using **Code → Download ZIP**, then extract it. Or clone it:
   ```bash
   git clone https://github.com/cikeyz/x-bookmark-manager.git
   ```
2. Open `chrome://extensions` in Chrome or a Chromium-based browser such as Edge or Brave.
3. Turn on **Developer mode**, choose **Load unpacked**, and select the extracted folder containing `manifest.json`.
4. Sign in to X, then open [x.com/i/bookmarks](https://x.com/i/bookmarks). Refresh the tab if it was already open.

The custom bookmarks view loads automatically. The extension also supports X's [History page](https://x.com/i/history).

## Using the extension

- **Browse and search:** Search bookmarks and switch to the Authors tab to find posts by author.
- **Filter and sort:** Choose All, 7 days, 30 days, or a custom date range. Change the sort direction to view older or newer posts first.
- **Load older bookmarks:** Choose **Load All** from the header menu. Loading is paced to reduce rapid requests to X; change the delay in Settings. You can stop loading at any time, and already loaded bookmarks remain available.
- **Show more cards:** The view renders bookmarks in batches. Choose **Show more** to display the next batch.
- **Export:** Choose an export range from the header menu to download bookmarks as JSON.
- **Remove a bookmark:** Use the remove control on a card to remove that bookmark from your X account.
- **Change settings:** Open the gear menu in the extension view to adjust the loading delay and appearance.

## Your archive and privacy

The archive is stored locally in your browser using IndexedDB. It is not synced between browsers or sent to an X Bookmarks Manager server. The extension interacts with X while you use X, and X may limit requests or change its website at any time.

The JSON export includes `bookmarkedAt` and `lastSeenAt`. `bookmarkedAt` is when this extension first observed the bookmark; it may not be the original date you bookmarked the post.

## Troubleshooting

- Make sure you are signed in to X and can open the native Bookmarks page.
- After installing or reloading the extension, refresh the X tab.
- If loading stops or some bookmarks are missing, wait and try again later; X can rate-limit requests.
- If the extension stops working after an X website update, please open an issue with the browser and the page where the problem occurred. Do not include private bookmarks or account information.

## Development

Requirements: Node.js.

```bash
npm test
npm run check
```

After changing extension files, reload it from `chrome://extensions` and refresh the X tab.

## About this fork

This project is a maintained fork of [`sarisen/x-bookmark-manager`](https://github.com/sarisen/x-bookmark-manager). It builds on the original bookmark viewer with an English interface, History page support, dark mode, and improvements for loading and managing larger archives.

Released under the [MIT License](LICENSE).
