(function () {
  if (window.__xBookmarksInjected) return;
  window.__xBookmarksInjected = true;

  const BOOKMARK_QUERIES = [
    "Bookmarks",
    "bookmark_timeline",
    "BookmarkTimeline",
    "BookmarkSearchTimeline",
    "FavoritesByTime",
    "favorites_by_time_timeline_v2",
  ];

  let lastBookmarkMeta = null;
  let pendingRemove = null;
  let autoScrollTimer = null;
  let autoScrollRoots = [];
  const recentlyReportedBookmarks = new Map();

  function isBookmarkRequest(url) {
    if (!url || typeof url !== "string") return false;
    const lower = url.toLowerCase();
    return BOOKMARK_QUERIES.some((q) => lower.includes(q.toLowerCase()));
  }

  function isDeleteBookmarkRequest(url) {
    return typeof url === "string" && /\/DeleteBookmark/i.test(url);
  }

  function isCreateBookmarkRequest(url) {
    return typeof url === "string" && /\/(?:CreateBookmark|BookmarkTweet)(?:\?|$)/i.test(url);
  }

  function getMutationTweetId(body) {
    const parsed = parseBody(body);
    const variables = parsed?.variables || parsed;
    const id = variables?.tweet_id || variables?.tweetId || variables?.tweet_id_str;
    return id == null ? null : String(id);
  }

  function snapshotTweet(tweetId) {
    const tweetEl = findTweetById(tweetId);
    if (!tweetEl) return null;
    const text = tweetEl.querySelector('[data-testid="tweetText"]')?.innerText || "";
    const statusLink = tweetEl.querySelector(`a[href*="/status/${tweetId}"]`);
    const authorLink = [...tweetEl.querySelectorAll('a[href^="/"]')]
      .find((link) => /^\/[^/]+$/.test(link.getAttribute("href") || ""));
    const imageUrls = [...tweetEl.querySelectorAll('img[src*="pbs.twimg.com/media/"]')]
      .map((image) => image.src);
    return {
      id: tweetId,
      url: statusLink ? new URL(statusLink.href, location.href).href : `https://x.com/i/status/${tweetId}`,
      text,
      author: {
        name: authorLink?.innerText || "",
        screenName: authorLink?.getAttribute("href")?.slice(1) || "",
        avatarUrl: "",
        verified: false,
      },
      media: imageUrls.map((url) => ({
        type: "photo",
        url,
        previewUrl: url,
        videoUrl: null,
      })),
    };
  }

  function dispatchBookmarkCreated(tweetId) {
    if (!tweetId) return;
    const now = Date.now();
    if (now - (recentlyReportedBookmarks.get(tweetId) || 0) < 3000) return;
    recentlyReportedBookmarks.set(tweetId, now);
    setTimeout(() => recentlyReportedBookmarks.delete(tweetId), 5000);
    console.log("[XBM inject] Bookmark save confirmed:", tweetId);
    dispatch("bookmark-created", {
      tweetId,
      tweet: snapshotTweet(tweetId),
    });
  }

  // Fallback for X changing the GraphQL mutation name or transport. Observe
  // the native bookmark button and confirm that X changed it to "remove".
  document.addEventListener("click", (event) => {
    const button = event.target?.closest?.(
      '[data-testid="bookmark"], button[aria-label*="Bookmark" i]'
    );
    if (!button || button.matches('[data-testid="unbookmark"], [data-testid="removeBookmark"]')) return;
    const tweetEl = button.closest('[data-testid="tweet"]');
    if (!tweetEl) return;
    const statusLink = tweetEl.querySelector('a[href*="/status/"]');
    const match = statusLink?.getAttribute("href")?.match(/\/status\/(\d+)/);
    const tweetId = match?.[1];
    if (!tweetId) return;

    let attempts = 0;
    const confirm = () => {
      attempts += 1;
      const isSaved = tweetEl.querySelector(
        '[data-testid="unbookmark"], [data-testid="removeBookmark"], button[aria-label*="Remove bookmark" i]'
      );
      if (isSaved) {
        dispatchBookmarkCreated(tweetId);
      } else if (attempts < 12 && tweetEl.isConnected) {
        setTimeout(confirm, 250);
      }
    };
    setTimeout(confirm, 250);
  }, true);

  function logGraphqlRequest(url, transport) {
    if (typeof url !== "string" || !url.includes("/graphql/")) return;
    let path = url;
    try {
      path = new URL(url, location.href).pathname;
    } catch (_) {}
    const detail = {
      transport,
      path,
      bookmarkMatch: isBookmarkRequest(url),
      bookmarkSaveMatch: isCreateBookmarkRequest(url),
    };
    console.log("[XBM inject] Observed GraphQL request:", detail);
    dispatch("network-observed", detail);
  }

  function dispatch(type, detail) {
    document.dispatchEvent(
      new CustomEvent("x-bookmarks-extension", {
        detail: { type, ...detail },
      })
    );
  }

  function sanitizeHeaders(headers) {
    const forbidden = new Set([
      "host",
      "connection",
      "content-length",
      "cookie",
      "accept-encoding",
    ]);
    const out = {};
    for (const [key, value] of Object.entries(headers || {})) {
      if (!forbidden.has(key.toLowerCase()) && value) {
        out[key] = value;
      }
    }
    return out;
  }

  function headersToObject(headers) {
    const out = {};
    if (!headers) return out;
    if (headers instanceof Headers) {
      headers.forEach((v, k) => {
        out[k] = v;
      });
      return sanitizeHeaders(out);
    }
    if (typeof headers === "object") {
      return sanitizeHeaders({ ...headers });
    }
    return out;
  }

  function parseBody(body) {
    if (!body) return null;
    if (typeof body === "string") {
      try {
        return JSON.parse(body);
      } catch {
        return null;
      }
    }
    return body;
  }

  function shapeOf(value, depth = 0) {
    if (depth >= 12) return Array.isArray(value) ? "array" : typeof value;
    if (Array.isArray(value)) {
      return {
        type: "array",
        length: value.length,
        samples: value.slice(0, 3).map((item) => shapeOf(item, depth + 1)),
      };
    }
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value)
          .slice(0, 12)
          .map(([key, child]) => [key, shapeOf(child, depth + 1)])
      );
    }
    return typeof value;
  }

  function saveBookmarkMeta(url, headers) {
    lastBookmarkMeta = {
      url,
      headers: headersToObject(headers),
    };
  }

  function handlePayload(payload, source, url, meta) {
    if (!payload) return;
    if (isBookmarkRequest(url)) stopAutoBookmarkScroll(true);
    console.log("[XBM inject] Bookmark response captured:", {
      source,
      url,
    });
    if (meta) lastBookmarkMeta = meta;
    else if (url && lastBookmarkMeta) lastBookmarkMeta.url = url;

    dispatch("bookmarks-data", {
      payload,
      source,
      url: url || lastBookmarkMeta?.url,
      meta: lastBookmarkMeta,
    });
  }

  function stopAutoBookmarkScroll(restore = false) {
    clearInterval(autoScrollTimer);
    autoScrollTimer = null;
    if (restore) {
      for (const { root, top } of autoScrollRoots) {
        if (root?.isConnected) root.scrollTop = top;
      }
    }
    autoScrollRoots = [];
  }

  function startAutoBookmarkScroll() {
    stopAutoBookmarkScroll(false);
    const roots = getScrollRoots();
    if (!roots.length) return;
    autoScrollRoots = roots.map((root) => ({ root, top: root.scrollTop }));
    let steps = 0;
    autoScrollTimer = setInterval(() => {
      steps += 1;
      for (const { root } of autoScrollRoots) {
        if (!root?.isConnected) continue;
        const step = Math.max(500, Math.floor(root.clientHeight * 0.75));
        root.scrollTop = Math.min(root.scrollTop + step, root.scrollHeight);
        root.dispatchEvent(new Event("scroll", { bubbles: true }));
      }
      if (steps >= 30) stopAutoBookmarkScroll(true);
    }, 700);
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function simulateClick(el) {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const base = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: x,
      clientY: y,
    };

    el.dispatchEvent(new PointerEvent("pointerdown", { ...base, pointerId: 1 }));
    el.dispatchEvent(new MouseEvent("mousedown", { ...base, button: 0 }));
    el.dispatchEvent(new PointerEvent("pointerup", { ...base, pointerId: 1 }));
    el.dispatchEvent(new MouseEvent("mouseup", { ...base, button: 0 }));
    el.dispatchEvent(new MouseEvent("click", { ...base, button: 0 }));
    if (typeof el.click === "function") el.click();
  }

  function findTweetById(tweetId) {
    const id = String(tweetId);

    for (const tweet of document.querySelectorAll('[data-testid="tweet"]')) {
      const link = tweet.querySelector(`a[href*="/status/${id}"]`);
      if (link) return tweet;
    }

    const link = document.querySelector(`a[href*="/status/${id}"]`);
    return link?.closest('[data-testid="tweet"]') || null;
  }

  function findBookmarkButton(tweetEl) {
    const selectors = [
      '[data-testid="unbookmark"]',
      '[data-testid="removeBookmark"]',
      '[data-testid="bookmark"]',
    ];

    for (const sel of selectors) {
      const node = tweetEl.querySelector(sel);
      if (node) return node.closest("button") || node;
    }

    for (const btn of tweetEl.querySelectorAll("button")) {
      const label = (btn.getAttribute("aria-label") || "").toLowerCase();
      if (
        label.includes("bookmark") ||
        label.includes("yer işareti")
      ) {
        return btn;
      }
    }

    const groups = tweetEl.querySelectorAll('[role="group"]');
    for (const group of groups) {
      for (const btn of group.querySelectorAll("button")) {
        const label = (btn.getAttribute("aria-label") || "").toLowerCase();
        if (label.includes("bookmark") || label.includes("yer işareti")) {
          return btn;
        }
      }
    }

    return null;
  }

  function getScrollRoots() {
    const roots = new Set();
    const column = document.querySelector('[data-testid="primaryColumn"]');
    if (column) {
      roots.add(column);
      column.querySelectorAll("*").forEach((el) => {
        const s = getComputedStyle(el);
        if (
          (s.overflowY === "auto" || s.overflowY === "scroll") &&
          el.scrollHeight > el.clientHeight + 10
        ) {
          roots.add(el);
        }
      });
    }
    if (document.scrollingElement) roots.add(document.scrollingElement);
    return [...roots];
  }

  async function scrollUntilTweet(tweetId, maxMs = 15000) {
    const deadline = Date.now() + maxMs;
    const roots = getScrollRoots();

    while (Date.now() < deadline) {
      const found = findTweetById(tweetId);
      if (found) return found;

      for (const root of roots) {
        root.scrollTop = Math.min(
          root.scrollTop + 500,
          root.scrollHeight
        );
      }
      await sleep(450);
    }

    return findTweetById(tweetId);
  }

  function waitForDeleteConfirm(tweetId, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (pendingRemove?.tweetId === tweetId) pendingRemove = null;
        reject(new Error("X did not respond"));
      }, timeoutMs);

      pendingRemove = {
        tweetId: String(tweetId),
        resolve: () => {
          clearTimeout(timer);
          pendingRemove = null;
          resolve();
        },
        reject: (err) => {
          clearTimeout(timer);
          pendingRemove = null;
          reject(err);
        },
      };
    });
  }

  function noteDeleteFromRequest(body) {
    if (!pendingRemove) return;
    const parsed = parseBody(body);
    const tid =
      parsed?.variables?.tweet_id ||
      parsed?.variables?.tweetId ||
      null;
    if (tid && String(tid) === pendingRemove.tweetId) {
      pendingRemove.resolve();
    }
  }

  async function removeBookmarkViaDom(tweetId) {
    let tweetEl = findTweetById(tweetId);

    if (!tweetEl) {
      tweetEl = await scrollUntilTweet(tweetId);
    }

    if (!tweetEl) {
      throw new Error("Tweet not found in the X list");
    }

    const btn = findBookmarkButton(tweetEl);
    if (!btn) {
      throw new Error("Bookmark button not found");
    }

    tweetEl.scrollIntoView({ block: "center", behavior: "auto" });
    await sleep(200);

    const confirmPromise = waitForDeleteConfirm(tweetId, 8000);
    simulateClick(btn);

    await confirmPromise.catch(async () => {
      await sleep(800);
      if (!findTweetById(tweetId)) return;
      throw new Error("Could not remove - try again");
    });
  }

  const originalFetch = window.fetch.bind(window);

  window.fetch = async function (...args) {
    let url = typeof args[0] === "string" ? args[0] : args[0]?.url;
    const init = args[1] || {};
    let headers = init.headers;
    let body = init.body;

    if (args[0] instanceof Request) {
      headers = args[0].headers;
      if (args[0].method !== "GET") {
        try {
          body = await args[0].clone().text();
        } catch (_) {}
      }
    }

    logGraphqlRequest(url, "fetch");
    if (isDeleteBookmarkRequest(url)) {
      noteDeleteFromRequest(body);
    }

    if (isBookmarkRequest(url)) {
      console.log("[XBM inject] Matched bookmark fetch:", url);
      saveBookmarkMeta(url, headers);
    }

    const response = await originalFetch(...args);

    try {
      if (isCreateBookmarkRequest(url)) {
        const tweetId = getMutationTweetId(body);
        if (response.ok) {
          response.clone().json().then((data) => {
            if (!Array.isArray(data?.errors) || data.errors.length === 0) {
              dispatchBookmarkCreated(tweetId);
            }
          }).catch(() => {
            dispatchBookmarkCreated(tweetId);
          });
        }
      }

      if (isBookmarkRequest(url)) {
        const clone = response.clone();
        clone
          .json()
          .then((data) => {
            dispatch("bookmark-response", {
              source: "fetch",
              status: response.status,
              topLevelKeys: Object.keys(data || {}).join(", "),
              dataKeys: Object.keys(data?.data || {}).join(", "),
              timelineShape: JSON.stringify(
                shapeOf(
                  data?.data?.bookmark_timeline_v2 ||
                  data?.data?.favorites_by_time_timeline_v2
                )
              ),
            });
            handlePayload(data, "fetch", url, lastBookmarkMeta);
          })
          .catch((error) => {
            console.error("[XBM inject] Could not read bookmark fetch response:", error);
            dispatch("bookmark-response-error", {
              source: "fetch",
              message: error?.message || String(error),
            });
          });
      }
    } catch (_) {}

    return response;
  };

  const XHROpen = XMLHttpRequest.prototype.open;
  const XHRSend = XMLHttpRequest.prototype.send;
  const XHRSetHeader = XMLHttpRequest.prototype.setRequestHeader;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__xBookmarkUrl = url;
    this.__xBookmarkHeaders = {};
    this.__xBookmarkBody = null;
    logGraphqlRequest(url, "xhr");
    return XHROpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    if (!this.__xBookmarkHeaders) this.__xBookmarkHeaders = {};
    this.__xBookmarkHeaders[name] = value;
    return XHRSetHeader.call(this, name, value);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    this.__xBookmarkBody = args[0] || null;

    if (isBookmarkRequest(this.__xBookmarkUrl)) {
      console.log("[XBM inject] Matched bookmark XHR:", this.__xBookmarkUrl);
    }

    if (isDeleteBookmarkRequest(this.__xBookmarkUrl)) {
      noteDeleteFromRequest(this.__xBookmarkBody);
    }
    if (isCreateBookmarkRequest(this.__xBookmarkUrl)) {
      this.__xCreateBookmarkTweetId = getMutationTweetId(this.__xBookmarkBody);
    }

    this.addEventListener("load", function () {
      try {
        if (
          isCreateBookmarkRequest(this.__xBookmarkUrl) &&
          this.status >= 200 &&
          this.status < 300
        ) {
          const data = JSON.parse(this.responseText || "{}");
          if (!Array.isArray(data?.errors) || data.errors.length === 0) {
            dispatchBookmarkCreated(this.__xCreateBookmarkTweetId);
          }
        }
        if (isBookmarkRequest(this.__xBookmarkUrl) && this.responseText) {
          console.log("[XBM inject] Bookmark XHR completed:", {
            url: this.__xBookmarkUrl,
            status: this.status,
          });
          saveBookmarkMeta(this.__xBookmarkUrl, this.__xBookmarkHeaders);
          handlePayload(
            JSON.parse(this.responseText),
            "xhr",
            this.__xBookmarkUrl,
            lastBookmarkMeta
          );
        }
      } catch (error) {
        console.error("[XBM inject] Could not parse bookmark XHR response:", error);
      }
    });
    return XHRSend.apply(this, args);
  };

  document.addEventListener("x-bookmarks-fetch-page", async (e) => {
    let detail = e.detail || {};
    if (typeof detail === "string") {
      try {
        detail = JSON.parse(detail);
      } catch (error) {
        console.error("[XBM inject] Invalid fetch-page bridge message:", error);
        dispatch("fetch-error", { message: "Invalid pagination bridge message" });
        return;
      }
    }
    const { requestId, url, meta } = detail;
    const requestUrl = url || meta?.url || lastBookmarkMeta?.url;
    const requestHeaders = sanitizeHeaders(
      meta?.headers || lastBookmarkMeta?.headers || {}
    );

    if (!requestUrl) {
      console.error("[XBM inject] Cannot fetch next page: no request URL");
      dispatch("fetch-error", { message: "API URL not found" });
      return;
    }

    try {
      console.log("[XBM inject] Fetching next bookmark page:", {
        requestId: requestId ?? null,
        url: requestUrl,
      });
      const response = await originalFetch(requestUrl, {
        method: "GET",
        credentials: "include",
        headers: requestHeaders,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      console.log("[XBM inject] Next bookmark page response received:", {
        requestId: requestId ?? null,
        status: response.status,
        url: requestUrl,
      });
      handlePayload(data, "fetch-page", requestUrl, {
        requestId,
        url: requestUrl,
        headers: requestHeaders,
      });
    } catch (err) {
      console.error("[XBM inject] Next bookmark page fetch failed:", {
        requestId: requestId ?? null,
        url: requestUrl,
        error: err,
      });
      dispatch("fetch-error", {
        requestId,
        url: requestUrl,
        message: err.message || "Fetch failed",
      });
    }
  });

  document.addEventListener("x-bookmarks-auto-scroll-start", startAutoBookmarkScroll);
  document.addEventListener("x-bookmarks-auto-scroll-stop", () => stopAutoBookmarkScroll(true));

  document.addEventListener("x-bookmarks-remove", async (e) => {
    const { tweetId } = e.detail || {};
    if (!tweetId) {
      dispatch("remove-error", { tweetId, message: "No tweet ID" });
      return;
    }

    try {
      await removeBookmarkViaDom(tweetId);
      dispatch("bookmark-removed", { tweetId });
    } catch (err) {
      dispatch("remove-error", {
        tweetId,
        message: err.message || "Could not remove",
      });
    }
  });

  console.log("[XBM inject] Network hooks installed");
  dispatch("network-hooks-ready", {});
  dispatch("ready", {});
})();
