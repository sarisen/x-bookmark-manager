/* global window */
(function () {
  function getUserFromResult(user) {
    if (!user) return null;
    const legacy = user.legacy || user;
    const core = user.core || {};
    const avatar = user.avatar || {};
    return {
      id: user.rest_id || legacy.id_str || "",
      name: legacy.name || core.name || "",
      screenName: legacy.screen_name || core.screen_name || "",
      avatarUrl:
        legacy.profile_image_url_https ||
        avatar.image_url ||
        "",
      verified: Boolean(user.is_blue_verified || legacy.verified),
    };
  }

  function parseMedia(legacy, extendedEntities, details, mediaEntities2) {
    const entities =
      mediaEntities2?.length
        ? mediaEntities2
        : extendedEntities?.media ||
          details?.extended_entities?.media ||
          details?.entities?.media ||
          legacy?.extended_entities?.media ||
          legacy?.entities?.media ||
          [];
    return entities.map((m) => ({
      type: m.type || "photo",
      url: m.media_url_https || m.url || m.expanded_url || "",
      previewUrl: m.media_url_https || m.media_url || m.preview_image_url || "",
      videoUrl: m.video_info?.variants?.find((v) => v.content_type === "video/mp4")?.url || null,
    }));
  }

  function toIsoDate(value) {
    if (value == null || value === "") return null;
    const isEpochMillis =
      typeof value === "number" ||
      (typeof value === "string" && /^\d{13}$/.test(value));
    const date = isEpochMillis ? new Date(Number(value)) : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }

  function parseTweetResult(result) {
    if (!result) return null;
    if (result.__typename === "TweetTombstone") return null;

    const tweet =
      result.tweet ||
      result.tweet_results?.result ||
      result;

    if (!tweet || tweet.__typename === "TweetTombstone") return null;

    const legacy = tweet.legacy || tweet;
    const details = tweet.details || {};
    const noteTweet = tweet.note_tweet?.note_tweet_results?.result;
    const text =
      noteTweet?.text ||
      details.full_text ||
      legacy.full_text ||
      legacy.text ||
      tweet.text ||
      "";

    const userResult =
      tweet.core?.user_results?.result ||
      legacy.user ||
      null;

    const author = getUserFromResult(userResult);
    if (!author) return null;

    const id = tweet.rest_id || legacy.id_str;
    const screenName = author.screenName;

    let quotedTweet = null;
    const quoted =
      tweet.quoted_status_result?.result ||
      legacy.quoted_status_result?.result;
    if (quoted) {
      quotedTweet = parseTweetResult(quoted);
    }

    return {
      id,
      url: screenName ? `https://x.com/${screenName}/status/${id}` : `https://x.com/i/status/${id}`,
      text,
      createdAt: toIsoDate(
        details.created_at_ms ??
          legacy.created_at ??
          tweet.created_at ??
          tweet.createdAt
      ),
      author,
      media: parseMedia(
        legacy,
        tweet.extended_entities,
        details,
        tweet.media_entities2
      ),
      metrics: {
        likes: legacy.favorite_count ?? 0,
        retweets: legacy.retweet_count ?? 0,
        replies: legacy.reply_count ?? 0,
        bookmarks: legacy.bookmark_count ?? 0,
        views: tweet.views?.count ? parseInt(tweet.views.count, 10) : null,
      },
      quotedTweet,
      lang: legacy.lang || null,
    };
  }

  function extractTweetsFromInstructions(instructions) {
    const tweets = [];
    if (!Array.isArray(instructions)) return tweets;

    for (const instruction of instructions) {
      const instructionType = instruction.type || instruction.__typename;
      if (instructionType === "TimelineAddEntries" && instruction.entries) {
        for (const entry of instruction.entries) {
          const item =
            entry.content?.itemContent?.tweet_results?.result ||
            entry.content?.content?.tweetResult?.result ||
            entry.content?.itemContent?.tweetResult?.result;

          const parsed = parseTweetResult(item);
          if (parsed) tweets.push(parsed);
        }
      }

      if (instructionType === "TimelineReplaceEntry" && instruction.entry) {
        const item =
          instruction.entry.content?.itemContent?.tweet_results?.result;
        const parsed = parseTweetResult(item);
        if (parsed) tweets.push(parsed);
      }
    }

    return tweets;
  }

  function extractCursor(instructions) {
    if (!Array.isArray(instructions)) return null;

    let bottomCursor = null;

    for (const instruction of instructions) {
      const entries = instruction.entries || [];
      for (const entry of entries) {
        const content = entry.content || {};
        const cursorType = content.cursorType || content.cursor_type;
        const entryId = entry.entryId || entry.entry_id;
        const isBottom =
          cursorType === "Bottom" ||
          ((content.entryType || content.entry_type) === "TimelineTimelineCursor" &&
            cursorType === "Bottom") ||
          String(entryId || "").startsWith("cursor-bottom");

        if (isBottom && content.value) {
          bottomCursor = content.value;
        }
      }
    }

    return bottomCursor;
  }

  function parseBookmarkResponse(payload) {
    if (!payload) return { tweets: [], cursor: null };

    const paths = [
      payload?.data?.favorites_by_time_timeline_v2?.timeline?.instructions,
      payload?.data?.bookmark_timeline?.timeline?.instructions,
      payload?.data?.bookmark_timeline_v2?.timeline?.instructions,
      payload?.data?.bookmark_search_timeline?.timeline?.instructions,
      payload?.data?.bookmarks?.timeline?.instructions,
      payload?.data?.user?.result?.timeline_v2?.timeline?.instructions,
    ];

    for (const instructions of paths) {
      const tweets = extractTweetsFromInstructions(instructions);
      if (tweets.length || instructions) {
        return {
          tweets,
          cursor: extractCursor(instructions),
        };
      }
    }

    return { tweets: [], cursor: null };
  }

  window.XBookmarksParser = {
    parseBookmarkResponse,
    parseTweetResult,
  };
})();
