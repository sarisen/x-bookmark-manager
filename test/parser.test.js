const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function loadParser() {
  const context = { window: {}, Date, Boolean, String, parseInt, Array };
  const source = fs.readFileSync(
    path.join(__dirname, "../content/parser.js"),
    "utf8"
  );
  vm.runInNewContext(source, context);
  return context.window.XBookmarksParser;
}

test("parses tweets and cursor from the BookmarkTimeline response path", () => {
  const parser = loadParser();
  const payload = {
    data: {
      bookmark_timeline: {
        timeline: {
          instructions: [
            {
              __typename: "TimelineAddEntries",
              entries: [
                {
                  content: {
                    itemContent: {
                      tweet_results: {
                        result: {
                          rest_id: "tweet-1",
                          legacy: {
                            full_text: "A saved tweet",
                            created_at: "Mon Jan 01 00:00:00 +0000 2024",
                          },
                          core: {
                            user_results: {
                              result: {
                                rest_id: "user-1",
                                legacy: {
                                  name: "Example",
                                  screen_name: "example",
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
                {
                  entry_id: "cursor-bottom-1",
                  content: {
                    cursorType: "Bottom",
                    value: "next-page",
                  },
                },
              ],
            },
          ],
        },
      },
    },
  };

  const result = parser.parseBookmarkResponse(payload);

  assert.equal(result.tweets.length, 1);
  assert.equal(result.tweets[0].id, "tweet-1");
  assert.equal(result.tweets[0].text, "A saved tweet");
  assert.equal(result.cursor, "next-page");
});

test("parses tweets and cursor from the FavoritesByTime response path", () => {
  const parser = loadParser();
  const payload = {
    data: {
      favorites_by_time_timeline_v2: {
        timeline: {
          instructions: [
            {
              __typename: "TimelineAddEntries",
              entries: [
                {
                  entry_id: "tweet-123",
                  content: {
                    itemContent: {
                      tweet_results: {
                        result: {
                          rest_id: "123",
                          legacy: { full_text: "A saved favorite" },
                          core: {
                            user_results: {
                              result: {
                                rest_id: "user-1",
                                legacy: {
                                  name: "Example",
                                  screen_name: "example",
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
                {
                  entry_id: "cursor-bottom-2",
                  content: {
                    __typename: "TimelineTimelineCursor",
                    cursor_type: "Bottom",
                    value: "next-favorites-page",
                  },
                },
              ],
            },
          ],
        },
      },
    },
  };

  const result = parser.parseBookmarkResponse(payload);

  assert.equal(result.tweets.length, 1);
  assert.equal(result.tweets[0].id, "123");
  assert.equal(result.tweets[0].text, "A saved favorite");
  assert.equal(result.cursor, "next-favorites-page");
});

test("reads text and millisecond timestamp from tweet result details", () => {
  const parser = loadParser();
  const timestamp = 1704067200000;
  const payload = {
    data: {
      bookmark_timeline_v2: {
        timeline: {
          instructions: [
            {
              __typename: "TimelineAddEntries",
              entries: [
                {
                  entry_id: "tweet-123",
                  content: {
                    itemContent: {
                      tweet_results: {
                        result: {
                          rest_id: "123",
                          details: {
                            full_text: "Tweet text stored in details",
                            created_at_ms: String(timestamp),
                          },
                          core: {
                            user_results: {
                              result: {
                                rest_id: "user-1",
                                legacy: {
                                  name: "Example",
                                  screen_name: "example",
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              ],
            },
          ],
        },
      },
    },
  };

  const result = parser.parseBookmarkResponse(payload);

  assert.equal(result.tweets.length, 1);
  assert.equal(result.tweets[0].text, "Tweet text stored in details");
  assert.equal(result.tweets[0].createdAt, new Date(timestamp).toISOString());
});

test("extracts media nested in tweet result details", () => {
  const parser = loadParser();
  const payload = {
    data: {
      bookmark_timeline_v2: {
        timeline: {
          instructions: [
            {
              __typename: "TimelineAddEntries",
              entries: [
                {
                  entry_id: "tweet-123",
                  content: {
                    itemContent: {
                      tweet_results: {
                        result: {
                          rest_id: "123",
                          details: {
                            entities: {
                              media: [
                                {
                                  type: "photo",
                                  url: "https://t.co/example",
                                  media_url_https: "https://pbs.twimg.com/media/example.jpg",
                                },
                              ],
                            },
                          },
                          core: {
                            user_results: {
                              result: {
                                rest_id: "user-1",
                                legacy: {
                                  name: "Example",
                                  screen_name: "example",
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              ],
            },
          ],
        },
      },
    },
  };

  const result = parser.parseBookmarkResponse(payload);

  assert.equal(result.tweets[0].media.length, 1);
  assert.equal(
    result.tweets[0].media[0].previewUrl,
    "https://pbs.twimg.com/media/example.jpg"
  );
});

test("extracts full media from the X media_entities2 field", () => {
  const parser = loadParser();
  const payload = {
    data: {
      bookmark_timeline_v2: {
        timeline: {
          instructions: [
            {
              __typename: "TimelineAddEntries",
              entries: [
                {
                  entry_id: "tweet-123",
                  content: {
                    itemContent: {
                      tweet_results: {
                        result: {
                          rest_id: "123",
                          details: { full_text: "Photo post" },
                          media_entities2: [
                            {
                              __typename: "ApiMediaEntity",
                              expanded_url: "https://x.com/example/status/123/photo/1",
                              media_url_https: "https://pbs.twimg.com/media/example.jpg",
                              type: "photo",
                            },
                          ],
                          core: {
                            user_results: {
                              result: {
                                rest_id: "user-1",
                                legacy: {
                                  name: "Example",
                                  screen_name: "example",
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              ],
            },
          ],
        },
      },
    },
  };

  const result = parser.parseBookmarkResponse(payload);

  assert.equal(result.tweets[0].media.length, 1);
  assert.equal(
    result.tweets[0].media[0].previewUrl,
    "https://pbs.twimg.com/media/example.jpg"
  );
});
