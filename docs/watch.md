# Movies & TV

Films and shows logged, rated and reviewed on [atmo.watch](https://atmo.watch), in Popfeed's
records (`social.popfeed.feed.review`, `.list`, `.listItem`). The app is `src/lib/apps/watch/`;
the cards and helpers are Kit's (`@atmo-dev/kit/watch`, `@atmo-dev/kit/watch-data`).

Everything is read in the browser from atmo.watch's public index
(`https://atmo.watch/xrpc/<method>`, `api.ts`). The index also holds Popfeed's music, book and
game records, and seasons and episodes; only `movie` and `tv_show` are kept, and a title with
neither a name nor a poster is left out. A title whose record has no poster (some of Popfeed's
own records hold only the TMDB id) shows Kit's placeholder: atmo.watch looks those up on TMDB on
its server, which a browser here cannot.

- **Profile** (`WatchProfile.svelte`), offered where the account has reviews or list items:
  - the favourite four on top: the first items of its `favorites` list, in the list's own order
    (`watch.atmo.list.listRecords`, and `watch.atmo.listItem.listRecords` when the index cut
    the list short);
  - Watched: one poster per title, latest first, with the account's stars
    (`watch.atmo.review.getProfileFilms`);
  - Reviews: its written reviews (`watch.atmo.review.listWrittenRecords` with `actor`);
  - Watchlist (`watch.atmo.listItem.getProfileWatchlist`).

  Each list goes on page by page with the index's cursor. Diary, Liked and Lists stay on
  atmo.watch.

- **Movies & TV** (`/watch`): signed in, "New from friends" (`watch.atmo.review.listActivity`,
  the newest twelve) and "Reviews from friends" (`watch.atmo.review.listWrittenByActors`), for
  the accounts the reader follows; signed out, everyone's recent reviews
  (`watch.atmo.review.listWrittenRecords`). The follows come from the copy of the reader's
  repository (`repoRecords`, the newest 2,500, as many as the index takes). The index takes them
  in the address, so they go in batches of 200, four requests at a time. For activity each batch
  gives its newest and the newest of all are kept; reviews are merged newest first across the
  batches, each going on with its own cursor (`Merged`), so the order holds from page to page.
- **Review links** (`index.ts`, `embed.ts`): a link to a review on atmo.watch or Popfeed, or a
  line that is a review's at-URI, is Kit's review card, which opens the review on atmo.watch.
  Links to a title, a list or a profile stay link cards. Nothing is asked for until the card is
  near the screen. The review is read from the index only, never from its author's server,
  which could see everyone the link was shown to.
- **Moderation** (`moderation.ts`): the authors of reviews and friends' activity are looked up
  for the reader on the app view (`getProfiles`), and their account's verdict is the one streams
  use (`streamVerdict`). Lists and cards leave out blocked, blocking and muted accounts, accounts
  hidden or labelled by moderators, and accounts whose pictures the reader's settings cover: a
  card has no warning to show them behind. A list whose authors could not be looked up shows the
  error, not the reviews. A review that labels itself is left out too. On a profile hidden by
  moderators, or blocked, the section is a notice; on any other the account's own lists are
  shown, without a covered picture. A review link is looked up the same way first, so a blocked
  or muted author's review is never asked for, and the link stays a link.
- **Changes** happen on atmo.watch: nothing is written from here. Cards lead there (titles,
  reviews), the reader's own favourites have an Edit link to their atmo.watch profile, and their
  own empty lists a link to atmo.watch. Reviews show how many likes they have, with nothing to
  press.
