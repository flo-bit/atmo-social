# Movies & TV

Films and shows logged, rated and reviewed on [atmo.watch](https://atmo.watch), in Popfeed's
records (`social.popfeed.feed.review`, `.list`, `.listItem`). The app is `src/lib/apps/watch/`;
the cards and helpers are Kit's (`@atmo-dev/kit/watch`, `@atmo-dev/kit/watch-data`).

Public reviews and lists are read in the browser from atmo.watch's public index
(`https://atmo.watch/xrpc/<method>`, `api.ts`). The index also holds Popfeed's music, book and
game records, and seasons and episodes; only `movie` and `tv_show` are kept. A title with
neither a name nor a poster is left out, and so is a review without a title: some of Popfeed's
own records hold only the TMDB id, and atmo.watch looks those up on TMDB on its server, which a
browser here cannot. A title that has a name but no poster shows Kit's placeholder.

The index's answers are not trusted: Popfeed's records are indexed as their authors wrote them.
Every field is checked before it is used, each row is read on its own (a malformed one is left
out, not the page), rows about anyone not asked about are left out, and an answer that is not
one (an error, or the wrong shape) is "atmo.watch is unavailable". Only a failure to connect
says "Network error".

- **Profile** (`WatchProfile.svelte`), offered where the account has reviews or list items. That
  includes people who log only books, music or games, who then see three empty lists: asking the
  index first would tell atmo.watch about every profile opened.
  - The favourite four on top: the first titles of its `favorites` list, in the list's own order
    (`watch.atmo.list.listRecords`, and `watch.atmo.listItem.listRecords` with `actor` when the
    index cut the list short). The index joins items to a list by the list's address alone, and
    anyone can write an item that names someone else's list, so only the account's own items
    count, and a title on the list twice counts once.
  - Watched: one poster per title, latest first, with the account's stars
    (`watch.atmo.review.getProfileFilms`).
  - Reviews: its written reviews (`watch.atmo.review.listWrittenRecords` with `actor`).
  - Watchlist (`watch.atmo.listItem.getProfileWatchlist`).

  Each list goes on page by page with the index's cursor. Diary, Liked and Lists stay on
  atmo.watch.

- **Movies & TV** (`/watch`): signed in, "New from friends" (`watch.atmo.review.listActivity`,
  the newest twelve, two at most for one person) and "Reviews from friends"
  (`watch.atmo.review.listWrittenByActors`), for the accounts the reader follows; signed out,
  everyone's recent reviews (`watch.atmo.review.listWrittenRecords`).
  - The follows come from the copy of the reader's repository (`repoRecords`, the newest 2,500,
    as many as the index takes). The copy is read once a session, so someone followed since
    then shows up after a reload.
  - The index takes the follows in the address, so they go in batches of 200, four requests at
    a time for each of the two lists: up to eight at once.
  - For activity each batch gives its newest and the newest of all are kept. It is kept for five
    minutes; pulling the page down asks again.
  - Reviews are merged newest first across the batches, each going on with its own cursor
    (`Merged`), so the order holds from page to page. They are ordered by when the index took
    them in, not when they were written: a friend's import (atmo.watch has a Letterboxd
    importer) or an edit puts old reviews on top, with their old dates.
- **Lists of reviews** are read through `Merged`: friends' reviews a batch to a list, and a
  profile's or everyone's reviews as two lists, films and shows, which the index picks out by
  `creativeWorkType`. A list that gave nothing to show (only books, say) is not asked again
  while what it may still hold is older than what can be handed out, and one page asks its
  lists three times at most; the next page goes on from there. A page that failed gives the
  same reviews when tried again, and a refresh that failed leaves the list on screen to go on.
- **Review links** (`index.ts`, `embed.ts`, `ReviewEmbed.svelte`): a link to a review on
  atmo.watch or Popfeed, or a line that is a review's at-URI, is Kit's review card, which opens
  the review on atmo.watch. Links to a title, a list or a profile stay link cards. Nothing is
  asked for until the card is near the screen. The review is read from the index only, never
  from its author's server, which could see everyone the link was shown to. A review the index
  does not have yet is asked for again after a minute.
- **Moderation** (`moderation.ts`): the authors of reviews and friends' activity are looked up
  for the reader on the app view (`getProfiles`), and their account's verdict is the one streams
  use (`streamVerdict`).
  - Lists and cards leave out blocked, blocking and muted accounts, accounts hidden or labelled
    by moderators, and accounts whose pictures the reader's settings cover: a card has no
    warning to show them behind. A list whose authors could not be looked up shows the error,
    not the reviews.
  - A review that labels itself is left out. The grids (friends' activity, Watched, Watchlist,
    favourites) cannot tell: the index's rows for them carry no labels, so such a review's poster
    and stars still show there.
  - On a profile hidden by moderators, or blocked, the section is a notice, and when the
    account's moderation cannot be worked out it is "Could not load this". On a muted or
    covered account's own profile its lists are shown without the pictures it chose: posters
    stored in its repository become placeholders, TMDB's stay.
  - A review card looks its author up first, as Blog's cards do (`authorQuery`), so a blocked or
    muted author's review is never asked for, and the link stays a link. A block or mute made
    while the card is on screen turns it back into the link at once.
- **Review likes** (`WatchReview.svelte`, `likes.svelte.ts`): pass an already moderated
  `ReviewCardModel` as `review` to `WatchReview` on any surface. It supplies Kit's `ReviewCard`
  with `viewerDid` and `ReviewLikes`; Kit handles optimistic counts, pressed state, rollback,
  errors and spoiler covers. Signed-in written review embeds use the compact card, with the
  comments link leading to the original review. Signed out, likes are read-only.
  - The first written review loads the viewer's `social.popfeed.feed.like` records from their
    own PDS once per account session (100 per request, ten requests at most). A failed or
    truncated read, or ambiguous records for a subject, never authorizes a write. No viewer
    DID or list of viewed reviews goes to atmo.watch for likes.
  - As in atmo.watch, a like is keyed by a TID and names `subjectUri`, `subjectType: 'review'`
    and `createdAt`. Copies of a card share writes and successful changes. A retry reuses its
    TID. Unlike checks the viewer, collection and subject, then uses the record's CID as
    `swapRecord` so a changed record cannot be removed. No additional OAuth scope is requested.
    Other clients' changes require a reload; concurrent writes from other sessions can still
    race. Public counts follow index ingestion and can lag.
- **Ratings and watchlists** (`WatchActions.svelte`, `library.ts`): signed-in review cards
  offer half-star ratings, an optional original review with spoiler flag and watchlist
  membership via the … button on the poster. It opens a sheet on phones and a dialog on
  desktop. All are **public**. Selecting stars does not save.
  Rating also logs the watch. Clear removes the latest rating, not the watch or review text;
  an older rating can become current. The reader's own favourites still link to atmo.watch.
  - Opening the controls first checks a canonical film/show ID (1–9 digits, no leading
    zeros or episode/season IDs). Existing records must match the title. Missing or
    conflicting owned titles or years (including translations) block edits and link to Watch.
    Changing the review target or login remounts the controls. No catalog request or new scope.
  - The browser then reads the viewer's full lists, items and reviews from their PDS.
    Reads are shared per login and repository commit. The whole scan has 30 seconds; each
    collection gets at most 100 pages of 100. Incomplete pagination, invalid record envelopes or
    a changing commit stop the action. A failed scan cancels sibling reads.
  - Incompatible values (for example an unknown `mainCreditRole`) stay in the snapshot but
    never enter write plans. Preview and save both stop if such a record could describe the
    chosen title or a destination list. A different canonical TMDB ID or a different known
    work kind rules out an unrelated item or review. Valid IMDb-only titles without a TMDB
    key are outside Watch's plans. An empty identity or malformed TMDB key still blocks edits.
  - `records.ts` checks Popfeed fields without stripping extensions. Existing records keep
    their own metadata and review text. Custom, ordered, multiple or duplicate watchlist
    destinations and enriched removals are refused.
  - For a first entry only, the panel proposes the moderated review’s title, kind, TMDB ID and
    link, optional release year, genres and displayed poster. This is another person's data,
    **not** an independent title lookup. Only Save or Add confirms those details. No review
    body, flags, viewing dates, tags or other identifiers are borrowed. Missing genres are
    omitted. A safe displayed TMDB URL can be reused. For a blob poster, the displayed CDN
    thumbnail is drawn to a bounded canvas after confirmation and uploaded as a fresh JPEG
    (≤2 MB) to the viewer's PDS; no other artwork is fetched or foreign blob ref reused.
    An unavailable preview is omitted. An upload can remain unreferenced if the subsequent
    commit fails. Drafts survive failed saves and library reload in the same mounted panel,
    not navigation, account changes or a browser reload.
  - Kit's `planRating`, `planWatchlist` and record builders decide what to change. List creation,
    replacements and cleanup go into **one** `com.atproto.repo.applyWrites` transaction, not
    separate writes. `swapCommit` guards the whole snapshot including membership, absence and
    every record CID. There is no separate list creation for `resolveWatchlist` to reconcile.
    A conflict stops the write. An unconfirmed result requires reloading the library, never
    automatic replay. The public index and profile grids can lag behind successful changes.
  - Development requires the Kit watch-data write plans and conversion fixes (local build
    `c4f31c0`; see [development](./development.md) for `kit:local`). Update the registry
    dependency to a release containing them before shipping.

**What is requested, and from whom.**

- atmo.watch learns the reader's address and:
  - on `/watch`, the accounts they follow (a follow list is close to unique, so this says who
    the reader is), on each visit; the follows travel in the address, so they end up in its
    access logs;
  - the DID of each profile whose Movies & TV section is opened;
  - each review linked in a post that comes near the screen, with the app switched off too, as
    for every app's links.
- image.tmdb.org serves the posters given as a TMDB address, and learns the reader's address and
  `Referer: https://atmo.social/`.
- Hosts the app contacts anyway: Bluesky's image CDN (posters stored in records, avatars), the
  app view (authors and their moderation), and the Hubble mirror or the reader's own server for
  the follows.

`pnpm test:watch` runs the app in a browser against `pnpm dev` with every request mocked: the
profile and its states, `/watch` signed in (batches of 200) and out, review cards and their
moderation, a warned profile's pictures, and Settings → Apps.
