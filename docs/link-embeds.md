# Link embeds

Links to known kinds of records are shown as richer embeds instead of a link card. They
are matched on the URL alone, so they work for posts made from any client, and each one
is loaded only when it first appears.

- **Events**: atmo.rsvp event links show date, place and attendees, with RSVP buttons. The card
  opens the event's page.
- **Tangled strings**: shared code snippets, syntax-highlighted.
- **Reviews**: a review of a film or show on atmo.watch or Popfeed, or its at-URI alone on a
  line, is a card with poster, title, stars, the start of the text and the author; it opens the
  review on atmo.watch. See [Movies & TV](./watch.md).

Outside posts (in blog articles, stream chat, and wherever Kit draws text) a link on its own
line is shown the same way, from one list (`appLinkEmbeds` in `src/lib/embeds/`, which the
layout also sets for Kit with `setLinkEmbeds`): the apps' embeds, then posts and profiles,
then Kit's YouTube and GIF players.

- **Posts**: a link to a post on Bluesky or a client with the same paths, or a post's at-URI
  alone on a line, is the card a quoted post has everywhere in this app (`QuoteCard`), under
  the reader's moderation. A click opens the thread page here, in the same tab; with Ctrl or
  ⌘, in a new tab of this app. Kit's own post card, which opens the other site in a new tab,
  is not used.
- **Profiles**: a small card that opens the profile here.
- A card reads its post or profile when it comes near the screen.

Every other link to a page this app has too (profiles, posts, feeds, lists, starter packs,
hashtags and search on Bluesky and the clients with its paths, `localHref`) opens here, in the
same tab, wherever it was drawn: such a link is rewritten to the app's path when it is pointed
at, focused, touched or clicked (`navigateOnIntent` in `src/lib/prefetch.ts`). Links to
anything else open as ordinary external links.

To add an app's embed, create a folder in `src/lib/apps/` whose `index.ts` exports an
`AtmoApp` with `linkEmbeds` (a URL matcher plus a lazily imported component that receives
`LinkEmbedProps`), and list it in `src/lib/apps/index.ts`. If the content cannot be loaded,
the component renders its `fallback` and the ordinary link card is shown.

Post text also renders `inline code` and fenced code blocks, highlighted with
highlight.js grammars (`src/lib/code/`, `CodeBlock.svelte`).
