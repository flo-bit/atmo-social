# Features

- Home with pinned feed tabs and Following-feed preferences
- Posts with images, video, link cards, quotes and record cards; likes, reposts, quotes,
  replies, saves, sharing, thread muting, hiding, pinning, deleting and reporting; replies
  written under the post they answer on wide screens; a thread's author can hide a reply for
  everyone, and an author can take their post out of someone's quote of it
- Markdown in post text (bold, italic, strikethrough, links, lists, quotes, code), and spoilers
  written `||like this||`, shown covered until clicked. A spoiler is saved in ROT18 (ROT13 for
  letters, ROT5 for digits) under parfait's `social.parfait.richtext.facet#spoiler` facet, so
  other apps show scrambled text and parfait shows it as a spoiler (`src/lib/spoiler.ts`)
- Translation in place, by the browser's own on-device translator (Chrome and Edge), for posts,
  replies and quoted posts not in the reader's languages: the browser's, and the post languages
  chosen in settings. The post's `langs` decide; without them (or with several), the browser's
  language detector, when its model is already on the device. A quiet Translate under the post
  (and in its menu) puts the translation in its place, with "Translated from …" and Show
  original. Mentions, links, tags and code are kept as written and spoilers stay covered
  (`src/lib/translation/`). Translations are kept in memory for the session, per post, version
  and language. Where the browser has no translator, or a language pair fails, Translate opens
  Google Translate in a new tab
- Mini-apps posted from mu (DASL web tiles) played inside the post, in place or over the page;
  see [Mini-apps](./mini-apps.md)
- Threads with ancestors and replies nested under the post they answer (indented only where a
  post is answered more than once), foldable branches, reply sorting, a linear view that can be
  chosen per thread, further replies loaded in place, and an author's own thread read as one post
- Composer with threads, mentions, links, tags, up to ten images (gallery beyond four) with
  descriptions, video with captions, GIFs, emoji, link previews, quotes, post languages,
  reply and quote rules with saved defaults, content warnings, drafts, and drag, drop and paste
- Profiles with tabs, follow/mute/block, list membership, editing and messaging, notifications
  for a followed account's posts where it allows them, and a preview card when the mouse rests
  on a name, picture or mention
- Touch gestures on small screens: swipe right anywhere on the page to open the menu and left
  to close it (it is also behind the menu button in the top bar of top-level pages); on a page
  with a back button the same swipe goes back instead; pull a page
  down from its top to refresh the lists and thread on it, and pull a photo down to close it
- Keyboard shortcuts: J/K between posts, L, R, T, Q and B on the one in focus, N for a new post,
  / for search, ? for the list
- Pasting a DID, an `at://` URI or a link to Bluesky (or another client with the same paths) anywhere
  outside a text field opens it here
- Photos and videos lose their embedded location, camera and time before upload
  (`src/lib/strip-metadata.ts`), without being re-encoded
- Search (posts, people, feeds) with post filters typed into the query or picked from the list
  under the field (`from:`, `mentions:`, `since:`, `until:`, `lang:`, `domain:`, `has:media`,
  `has:video`, `is:reply`, `#tag`, `-` to exclude), recent searches and accounts opened from search
  (kept on this device, per account), trending topics, hashtags
- Notifications: one row for the people who liked or reposted a post, followed, or joined
  through a starter pack within two days of each other, and for one person's likes of several
  posts; tabs for mentions (replies, mentions, quotes), new followers and post alerts, filtered
  by the service; unread rows marked, new ones loaded while the list is open; settings for each
  kind (from everyone or people you follow, in app, push), the accounts with post alerts, and who
  may get alerts for your posts; see [Notifications](./notifications.md)
- Feeds (saved, pinned, reordering, discovery) in the Feeds tab of your profile, feed pages, and interaction reports to feeds that accept them
- Native Atmosphere items (blog posts, events, Grain photo galleries and live Streamplace streams) mixed into the main For You feed for signed-in readers, about one row in four, respecting enabled apps and toggled under **Settings → Apps** (_Show in For You_). Items the reader has had on screen for a second are remembered on this device (a few days, a few hundred at most, cleared on sign-out and Reset) and left out when For You is loaded again. A request to foryou.club that takes longer than 3 s is given up, and the posts go on without it.
- Lists and moderation lists (create, edit, members, pin, mute/block), starter packs
- Direct messages and group chats with reactions, replies, requests and unread counts; see [Chat](./chat.md)
- Saved posts, in the Saved tab of your profile, with search across saved, liked, own and reposted posts; appearance, languages, content filters, muted words, muted/blocked accounts
- Moderation labels, mutes, blocks and muted words applied everywhere content is shown; see
  [Replies, quoted posts and cards](./moderation.md)

Signed-out visitors can browse public content; anything that needs an account opens sign-in.

Several accounts can be signed in at once. The account menu lists the others, adds another, and signs out the current one, continuing as a remaining account. The active account is shared by all tabs. Each account keeps its own cache on the device until it is signed out.

Feeds made on this device (sources narrowed by words, media, language and likes) appear as home tabs and under Feeds; they stay in this browser.

A device feed with several sources is a mix: up to ten feeds, lists, accounts or searches, each keeping its own order and taking turns in proportion to its weight (a source's share is its weight over the sum of all; `src/lib/blend.ts`). **Feeds → New mix** starts one from the pinned feeds, and its page (`/feeds/<id>`) has a slider for each source, with its share shown beside it. Posts in a mix name their source beside the time. A mix can be put first on Home.

Pages made on this device are stacks of preset sections (hero, text, links, profile, posts, events as cards, calendar or map, people, and records of any kind) with their live data declared, not coded. Custom pages are switched off for now (`PAGES_ENABLED` in `src/lib/pages/enabled.ts`): nothing links to them and `/pages` shows the not-found page (in the browser; the static host still answers 200, as for every route). Pages already made on a device stay in its storage until **Reset**. Switched on, they are listed under Pages and can be shown without the app's navigation. The format follows the atmo.page drafts: `src/lib/sites/types.ts` describes it, `sources.ts` reads what sections declare, and the blocks in `blocks/` only draw what they are given.

Other Atmosphere apps are shown inside this one. Each is a folder under `src/lib/apps/` whose `index.ts` exports an `AtmoApp` (`types.ts`), listed in `src/lib/apps/index.ts`. An app fills in only the places it appears in: links in posts shown as its content (always on, matched by host), a page of its own in the navigation (an ordinary route, e.g. `src/routes/events/`), and sections on profiles, where a switcher above the tabs chooses between Bluesky and each app the account has records in (none, no switcher). To know which, a profile asks the account's own server for its record collections (one request to the DID directory and one to the server, cached per account), unless every app is switched off. Every app is on unless switched off under **Settings → Apps**, a choice kept on this device and shared between its open tabs. Apps with a page are listed in the sidebar after Messages (after Search for a reader signed out); on a short window the sidebar scrolls. On a phone they are only in the menu (the menu button in the top bar, or a swipe to the right), never in the bottom bar, which keeps its fixed entries. Events (read from atmo.rsvp's public index) fill in all three; Grain galleries only profiles (a grid of covers as on atmo.pics, each opening the gallery's photos in the photo viewer), put together from the account's repository because Grain's API cannot be read from a browser; Tangled links and profiles (below); Blog (standard.site publications and posts) fills in all three, see [Blog](./blog.md). Streamplace fills in all three: **Live** (`/live`) lists who is live now, most watched first, refreshed every half minute while open, and recent videos; a channel (`/profile/<actor>/live`) has the player and its chat beside it, read-only when signed out. On a phone the channel fits the screen: the player on top (two fifths of the room at most), the chat in what is left and its message box at the bottom edge, above the keyboard when that is open (the page takes its height from the visual viewport and is no taller, `fit.ts`); on a phone held on its side the chat stands beside the player; the phone's bottom bar and the New post button are not shown there, as in a conversation; a video plays at `/profile/<actor>/video/<rkey>`, on a phone without the New post button over it. Links to a stream.place channel or video become a card that plays in place after a click. The card asks stream.place nothing until it is near the screen, and before a click shows only the stream's stored picture from the Bluesky CDN, not the node's live frame. On a profile, an account that is live now gets a Live link above its tabs, and its videos are under Streamplace. Only one stream plays at a time. A live stream left while it plays goes on in a small player in a corner of every other screen (bottom right; on a phone bottom left above the bar, in a conversation top right): the same video, not restarted (`watching.svelte.ts` moves the player between the channel page and the corner). New chat messages show over it for five seconds, two at most, once the chat's moderation has checked their sender, on the channel's one socket. A click goes back to the channel; it has Mute and Close; it goes when the stream ends or stops, when it cannot be played, when something else plays, or on another account. A stream paused, offline or failed when left stops. On the channel's own page the corner keeps the player until the page takes it (not behind a warning). Chat messages (`place.stream.chat.message`) are written with the app's own sign-in, which `transition:generic` already covers. A streamer banning someone from their chat writes an ordinary block (`app.bsky.graph.block`), so it blocks that account everywhere; the chat asks first. Blocks, mutes and labels apply to streams, videos and chat as they do to posts, and a stream link in a post whose media is covered shows no picture and nothing to play. Movies & TV (films and shows logged on atmo.watch, read from its public index) fills in all three: a profile has its favourite four over Watched, Reviews and Watchlist; **Movies & TV** (`/watch`) has what the people the reader follows watched and reviewed lately, or everyone's recent reviews when signed out; links to a review on atmo.watch or Popfeed become a review card. Nothing is written from here: titles, ratings and lists are changed on atmo.watch, which the cards link to; see [Movies & TV](./watch.md). Mini-apps fill in profiles and have a page, the reader's library (`/apps`): see [Mini-apps](./mini-apps.md).

**Tangled** (git hosting, `src/lib/apps/tangled/`, on Kit's `@atmo-dev/kit/tangled`) fills in links and profiles. Links to repositories, issues, pull requests, commits, lines of a file and snippets on tangled.org become cards (see [Link embeds](./link-embeds.md)). Signed in, a repository card has a Star button: it writes an `org.tangled.feed.star` record with the app's own sign-in, which `transition:generic` covers, and deletes it again (`write.ts`); signed out there is no button. A profile offers the section for accounts with repositories (`org.tangled.repo.declaration`, `sh.tangled.repo`) or snippets (`org.tangled.snippet.string`, `sh.tangled.string`), not for a Tangled profile alone, which hardly ever comes with anything to show. Its tabs: **Repos**, twenty at a time, with Star buttons; **Activity**, the last six months; **Strings**, the account's snippets newest first, from Tangled's own list (`org.tangled.string.listStrings`, which has both record forms), each one's text read from the account's own server (which the profile has asked already) as it comes near the screen. Cards and the section follow the Blog's moderation: nothing is read from Tangled before the accounts shown are known, a blocked, muted or hidden account's link stays a link, and a card in a post whose media is covered has no pictures.

Custom pages written as code, also switched off, are routes under `src/routes/pages/<slug>/`, each naming itself in its `+page.ts`. They are built from `src/lib/pages/`: a page frame, sections, cards, headline numbers, an activity grid, bar and line charts, a loader with shared states, and helpers that read and count an account's records.

A copy of the signed-in account's whole repository is kept in the browser (`src/lib/state/repo.svelte.ts`): one download from the Hubble mirror in its compact STAR-lite form, read by `src/lib/repo/star-lite.ts`, fetched shortly after the app starts and refreshed in the background when the mirror has a newer revision. `accountRepo(actor)` gives any account's records by collection; other accounts are fetched on demand and held for the session.

**Saved** is a tab of the reader's own profile, next to Likes (`SavedPosts.svelte`; `/saved` redirects there, with the search an old link carried). Its search is in the profile's address (`?q=`, `?in=`), so a reload or a link keeps it, and the tab remembers it while the app is open. It lists the saved posts and searches the signed-in account's saved, liked, own and reposted posts on this device (a search offers the four to look in), with the same filters as Search (`from:`, `has:`, `since:`, `domain:`, `#tag`, quoted phrases, `-` to exclude). A worker (`src/lib/library/`) keeps a small searchable copy of each post in IndexedDB: likes, posts and reposts are listed from the repository copy, saved posts from the account, and their content is fetched in the background from the public API, most recent first, starting shortly after sign-in. One tab fetches at a time; it waits on a data-saver connection until Saved is opened. Results are shown at once from the copy of each post kept here, then replaced by the posts as they are now, so counts and moderation catch up a moment later; posts that no longer exist drop out. Saved can also exclude media (`-has:media`, `-has:video`), which the network search cannot. Each signed-in account has its own copy, kept while switching between accounts; it is removed when that account signs out, and by Reset. `src/lib/state/library.svelte.ts` is the page's side of it.

**Settings → Reset** clears this device’s custom feeds and pages, appearance and other local settings, cached repository/content data, and draft attachments, then reloads Home. It preserves OAuth/sign-in storage and does not change account-synced preferences, posts, or saved draft text. Draft attachments cannot be recovered by this reset. When hosted by Atmo Social Live, the same confirmation also resets saved and unsaved source edits and editor history to the latest app baseline.

Not included: image cropping, sending push notifications, labeler subscriptions,
starter-pack creation, and account management (handle, email, app passwords).
