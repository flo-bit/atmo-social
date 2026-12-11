# Link embeds

Links to known kinds of records are shown as richer embeds instead of a link card. They
are matched on the URL alone, so they work for posts made from any client, and each one
is loaded only when it first appears.

- **Events**: atmo.rsvp event links show date, place and attendees, with RSVP buttons. The card
  opens the event's page.
- **Tangled**: repositories, issues and pull requests, commits, lines of a file and snippets
  on tangled.org, as Kit's cards (`tangledLinkEmbeds`, ids `tangled-repo`, `tangled-issue`,
  `tangled-pull`, `tangled-commit`, `tangled-file`, `tangled-snippet`) in the app's frame
  (`TangledLink.svelte`). Signed in, a repository card has a Star button. The account a link
  names is looked up first, and the card is read only once the reader's moderation lets it
  show; then everyone else it shows (an issue's author) is checked too, and a fork's source
  loses its name for an account the reader may not see. A blocked, muted, hidden or warned
  account, one that cannot be looked up, and a link Tangled has nothing for keep the ordinary
  link card; in a post whose media is covered the card has no pictures. A commit by a short
  hash and a snippet's text are on the repository's knot and the author's own server: one that
  neither Tangled nor Bluesky runs is read only after a click on Load, as whoever runs it sees
  who reads. In a stream's chat, commits, files and snippets wait for that click anyway. The
  embeds read who is signed in as they draw, so the Star button follows sign-in without the
  list of embeds being made anew. See [Tangled](./tangled.md).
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
