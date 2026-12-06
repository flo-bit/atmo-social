# Mini-apps

A post made on mu can carry a mini-app, a [DASL web tile](https://dasl.ing/tiles.html): an
ordinary link card whose record also points at the tile (`embed.external.tile`, the at-URI and
CID of an `ing.dasl.masl` record). The app view leaves that field out of its view of the card,
so it is read from the post record (`tilePointer` in `src/lib/apps/tiles/index.ts`). Such a post
shows a tile card in place of the link card: picture, name, description, "Mini-app by @author"
and a play button. Other link cards are unchanged.

The card, the player and their rules are Atmo Kit's `TilePlayer` (`@atmo-dev/kit/tiles`; its
guide has the security model). This app adds the pointer, the author and moderation
(`TileEmbed.svelte`):

- Nothing of a mini-app is fetched or run before the play button is pressed, anywhere,
  signed in or out.
- Anyone's mini-app can run. A pointer is accepted only if it names its author by DID, and
  that DID is the one looked up, moderated, named on the card and loaded.
- A running mini-app sits inside a border, under a bar that names its author (linking to the
  profile) and has a stop button. It opens in the post, or over the page when its manifest says
  it needs more room than the column has; the bar's expand button moves it between the two
  without restarting it. Escape and Back close the one over the page.
- Its files come from the author's PDS, checked against their CIDs by `@dasl/tile-loader`, and
  it runs on a throwaway origin of the loading server (`TILE_LOAD_DOMAIN`, DASL's public
  `load.webtil.es`), which lets it reach nothing else. There is no proxy. If that server is
  down, cards still show and Play ends in "The mini-app service is not answering."
- A link out of a mini-app only opens after a click inside it and a prompt showing the address.
- At most two run at once (`TILE_MAX_RUNNING`); a third stops the one longest out of view. One
  scrolled out of view for three seconds stops, and so does every one when the page changes.
- Moderation goes by the mini-app's **author** as well as the post (`tileVerdict`): a blocked,
  blocking or muted author's mini-app cannot be started, nor one whose account labels hide its
  content; labels that warn, and the post's own content warning, have to be clicked through
  first. Until the author's profile has loaded, or if it cannot be had, nothing plays.
- Play starts a mini-app at once in every browser, with no warning first. In Firefox and Safari
  a mini-app can still reach servers its author chose (for example over WebRTC). Where mini-apps
  cannot run at all (third-party storage blocked, an old browser) the card says so.

In a blog post, a line that is nothing but a mini-app's at-URI
(`at://<did>/ing.dasl.masl/<rkey>`) is shown as its card and plays in place, as on atmo.blog.
In a stream's chat, a video's description and a stream's title, a mini-app's at-URI is a small
card instead: one row with its picture, name and author, which opens the mini-app over the
page; the stream keeps playing underneath. A chat message gets a card for each mini-app it
names, three at most. All of them are Kit's `tileLinkEmbed` (`line.ts`, `TileLink.svelte`;
an `AtmoApp` link embed matched with Kit's `matchAtUri`), on the same host as a card in a post.

- Only a DID is accepted; a handle stays text, and so does an at-URI inside a sentence of an
  article.
- **The card comes from this app's Worker** (`/api/tile-card`, `src/worker/tile-card.ts`), which
  reads the tile's record with Kit's `loadTileCard` and keeps the answer in Cloudflare's cache;
  the picture comes from the image CDN. The reader's browser never asks the author's DID host or
  server for it: in a live chat every viewer would ask the moment a message arrives, and anyone
  chatting from their own server could log every viewer's address.
- **Nothing of a mini-app is shown or asked for before the moderation of both the person who
  wrote the link and the mini-app's author is known** (`accounts.svelte.ts`, Kit's `verdict` with
  `by`): the chat sender as the chat's own check found them (`moderateChat`), a video's or
  stream's author, an article's author (already checked before the article shows). Until then an
  article keeps the line as written, and a chat or description keeps the card's room, empty, so
  nothing moves when it comes. A lookup that failed, labels that hide, a block or a mute: the
  link as written. A label that warns: a covered card with the reason and Show. A chat message
  hidden by the chat's moderation takes its card with it.
- A mini-app that is gone, a card that could not be had, and (for the small card) a browser that
  cannot run mini-apps: the link as written.
- This is for posts written on atmo.blog (Markdown). Posts from other apps (Leaflet, pckt,
  Offprint) have no block that names a mini-app, and none is made up: an at-URI in their text
  stays text.

An account's own mini-apps are also listed on its profile, under **Mini-apps** (an `AtmoApp`
profile section, `src/lib/apps/tiles/profile.ts`), for accounts that have `ing.dasl.masl`
records. Each card is the same player with the same moderation, and opens over the page.

- The cards are made from the records themselves, read from the account's server in one
  listing (eight seconds an answer, then "These mini-apps could not be loaded" with Try
  again; pulling the page down reads it again). At most the newest 500 records are read.
- A card has the name, the description, and the first screenshot or icon through the image
  CDN, chosen as Kit's `loadTileCard` chooses it. A picture is asked for when its card comes
  near the window. A mini-app without a picture has a compact card with no picture box.
- They are in the server's order, newest first. A record that Play would refuse (another
  `$type`, no start page) has no card. A mini-app published again, with the same start page
  under the same name, is listed once, as its newest record.
- No picture is asked for or shown before the author's moderation is known (`tilePicture`),
  in posts and here, and none when the author cannot be looked up. In a post, the picture's
  room is kept empty while the author is looked up, so the card does not grow when the
  picture comes; if the answer is that there is none, the card takes its smaller size. On a profile the page has
  already read the account, so its cards are moderated from the start, without a second lookup.
- Nothing else of a mini-app is fetched before Play.

## Installing, and the library

A mini-app can be installed, which keeps it at hand outside the post it came in. An install is
an `ing.dasl.install` record in the reader's own repository ([Installing Tiles](https://dasl.ing/install.html)),
the one mu writes, so both apps show the same library:

```json
{
	"$type": "ing.dasl.install",
	"subject": {
		"uri": "at://did:plc:izttpdp3l6vss5crelt5kcux/ing.dasl.masl/muni-apps-announce",
		"cid": "bafyreicm2beeameqw6kxk23k2ycbcnxl5nquiomhldr6b6l4sn4n5tmwsi"
	},
	"createdAt": "2026-12-03T09:30:00.000Z"
}
```

The key is a TID the server makes. `subject.uri` names the tile by DID; `subject.cid` is the
tile record's CID when it was installed, read from the author's server at that moment (a post
may point at an older version). Deleting the record uninstalls. The sign-in's
`transition:generic` covers creating and deleting these records, as it does every other record
the app writes. mu only runs mini-apps by accounts its own verifiers verified; this app does
not copy that rule and keeps its moderation by labels, blocks and mutes (`tileVerdict`).

- **One list** (`installs.svelte.ts`, `library.svelte.ts`). The account's install records are
  read once (`listRecords` on its own server, at most 500), when the first install button or
  the library is shown to a signed-in reader, and again for another account. Every button and
  the library read that list; installing and uninstalling edit it in place at once and take
  the edit back, with a notice, if the server refuses. A list that could not be read is asked
  for again by whatever needs it next, but not before a pause (10 seconds, doubling with each
  failure, at most five minutes), however many buttons come on screen meanwhile; opening the
  library, its Try again, a pull down and a press of a button ask at once. A record that does not point at a tile
  by DID is ignored; a tile installed from two devices is listed once and uninstalling deletes
  every record of it. A second press while one is being written does nothing.
- **The install button** (`TileInstallButton.svelte`, which takes a tile pointer) is a download
  icon, and a check in the accent colour once installed; pressing it again uninstalls. It is on
  the card in a post, on the card of a mini-app named by a line of a blog post, on each card of a profile's Mini-apps grid, and in the top bar of a
  mini-app's own page. Kit's player has no place for a button of the app's: on a card the button
  is placed over the line that names the author (found by its top border; at the card's foot if
  it cannot be found), a mini-app running in place has it under it, and one over the page has it
  again once closed. Signed out,
  it opens sign-in. It is left out for a mini-app that may not run, and while the Mini-apps app
  is switched off.
- **Uninstalling asks nothing.** The notice that follows offers **Undo**, which writes the same
  record again under its own key, in the repository of the account it was uninstalled from and
  only while that account is signed in. The notice goes when the account changes or signs out.
- **The library** (`/apps`, "Mini-apps" in the navigation; its **Installed** tab, signed in only) shows the installed mini-apps as
  apps on a phone: icons four across (five where there is room) with the name under each (the
  manifest's `short_name`, else its `name`), latest installed first. The icon is the biggest
  bitmap the manifest declares, a monochrome mask only when there is nothing else, through the
  image CDN. Pressing one opens it; the badge on its corner opens its details: name,
  screenshot, description, author, and Uninstall and Open. The author is named, with their
  picture, only when a list of accounts would show them (as a profile card in a post does):
  nothing of a blocked, muted, hidden or labelled one.
- **A mini-app's own page** (`/profile/<actor>/app/<rkey>`) is the same card and player with no
  post around it, on a wide page, with the install button in its top bar. Opened from the
  library it starts at once; reached any
  other way it waits for Play. The press in the library is taken by the page as it opens, and
  forgotten when the library is left for anywhere else. It works for any mini-app, installed or not.
- **In this order** (`TileView`), for each installed mini-app, and only once its icon is near
  the screen: the author, as the app view answers for this reader (the authors of the icons
  that come near together in one `getProfiles`, 25 a request); then, only if their
  mini-app may run, its record from the author's own server (found through the DID directory);
  then its icon. A blocked, muted, hidden or labelled author's server is not asked and none of
  their pictures is, nor those of an author who could not be looked up. Such a mini-app shows
  as **Unavailable**; its details say why and still offer Uninstall. The same holds on its own
  page. Under a warning that can be clicked through, the library shows the name without the
  icon, and the page covers the picture as a card in a post does.
- Nothing of a mini-app runs before it is opened, and it stops when the page changes.

## Trending, Top and New, from apps.atmo.tools

The Mini-apps page also has **Trending**, **Top** and **New**, for everyone, signed out too
(Trending is then the first tab). They are the public lists of [apps.atmo.tools](https://apps.atmo.tools)
(`tools.atmo.apps.listTrending`, `listPopular` and `listNew`, `store.ts`), asked by the reader's browser (GET,
no cookies, 24 a page, eight seconds an answer) and kept in memory for the session; **Show
more** asks for the next page with the store's cursor. Each row has the icon (else the
screenshot), the name, the author and the number of installs, opens the mini-app's own page
(which waits for Play), and has the install button.

- **Trending** is what accounts installed lately (the count shown is still all installs);
  **Top** is by installs of all time. Trending is asked for when the page opens; when
  nobody installed anything lately the store answers an empty list, and the tab is then
  left out, so Top comes first, rather than an empty list.
- Only what names its mini-app by its author's DID, with that DID as the author, is listed;
  only pictures from Bluesky's image CDN are shown.
- **Nothing of a mini-app** (name, pictures, the author's name) is shown before its author's
  moderation for this reader is known (`entry.ts`): the author is looked up when the row comes
  near the window, through the lookups mini-app cards make (`accounts.svelte.ts`: gathered,
  25 a `getProfiles`, two at a time, paused after a 429), and the reader's label preferences
  have to be in. A blocked, blocking, muted or hidden author's mini-app is left out; one under a
  warning is covered; one whose author could not be looked up stays covered.
- The author is named as the app view names them, not as the store does: their display name
  where a list of accounts would show it, else their handle.
- **The store's covered stubs** (`covered: true`, with `labels`) stay covered: their labels are
  weighed by the reader's settings as if Bluesky's moderation service had put them on the
  account, so explicit adult content (and any adult label while adult content is off) is left
  out, and the rest is covered and named after its label. Nothing is asked to uncover them.
- If apps.atmo.tools is down or limits the reader (60 requests a minute), Trending, Top and New say
  so with Try again; Installed is unaffected.

Not included: posting a mini-app, reporting a mini-app, and labels on the tile record itself.
