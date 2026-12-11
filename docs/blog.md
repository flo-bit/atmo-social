# Blog

Blog posts in the open standard.site format (`site.standard.publication`,
`site.standard.document`), as written on atmo.blog, Leaflet, pckt, Offprint and others. The
app is `src/lib/apps/blog/`.

- **Reader**: `/profile/{actor}/blog/{rkey}` shows one post with Kit's `ArticleView`: title,
  publication and author, date, cover, text, and a link to the post on its own site. The post
  is always read from its author's own server. Posts written on atmo.blog are Markdown, parsed
  by Kit; posts from other apps are drawn by the `@standard-reader` renderers in the same
  typography (`StandardBody.svelte`, from atmo.blog). Blocks that only work on the post's site
  (polls, raw HTML, embedded HTML) are drawn as nothing, explicitly (`left-out.ts`), and the
  page says so. Code is highlighted and formulas rendered in the browser, loaded only by posts
  that have them; a formula that asks for an enormous length is shown as its source. Images keep their space: sizes come from the record, and uploaded images
  without one are measured as they start loading (`measureImages`).
- **Moderation**: nothing of a post (text, cover, pictures, its publication's icon) is shown,
  and none of its pictures are requested, before its author's moderation is known; a lookup
  that failed counts as not known. The verdict on the account is the one streams use
  (`streamVerdict`), read through `blogVerdict` in `moderation.ts`:
  - blocked or blocking accounts, accounts hidden by moderators, accounts that ask for sign-in
    when signed out, and accounts whose pictures are covered with no way to show them (adult
    content while that is off): a notice, with no Show;
  - an account the app view does not have (taken down, deactivated): "This post is not
    available";
  - a lookup that failed: the error and Try again;
  - muted accounts, and labels that can be clicked through: the reason and one Show for the
    whole post.

  Labels an author puts on their own post or publication go through the same settings as the
  same labels on a Bluesky post (`declaredVerdict`): with adult content off, or signed out, a
  post that labels itself adult has no Show either. Where the address names the author (the
  reader, and cards for atmo.blog and named posts), the author is looked up first, so a
  hidden, blocked or muted author's own server is never asked.

  On a profile, the Blog section follows the same verdict and lists a covered account's posts
  without their covers. A card in a post is the ordinary link card until the linked post's
  author is known and whenever they are hidden, muted or cannot be looked up; with covered
  media (the author's, or the sharing post's own) it has no picture and no icon.

- **Comments** (`Comments.svelte`, `comments.ts`): under a post read here, the replies to the
  Bluesky post that announced it (the document's `bskyPostRef`), as on atmo.blog. They are
  drawn by the thread page's own parts (`ThreadTree`, with `ReplyTree` in
  `src/lib/thread-replies.svelte.ts`, which both pages share), so a reply looks and behaves as
  on a thread page: likes, reposts, replying, moderation, blocked and muted accounts, replies
  the author hid, the reader's sorting and thread view. The thread is read when the reader
  comes near the end of the post, not on open. Signed in, a comment is written under the
  heading (in the composer on a phone) and shows at once; signed out there is one line to sign
  in. The first twenty top-level comments are drawn, then "Show more". "Open thread" leads to
  the thread page. No section when the document names no announcement, when the announcement
  is another account's post, was deleted or is not shown to the reader; a read that failed is
  one line with Try again. A post whose text is not read here keeps the link to its thread.
- **Publications** open here: `/profile/{actor}/publication/{rkey}` shows a publication's
  icon, name, description, author, a link to its own site, and its posts newest first. Its
  name leads there from the reader's byline, blog cards, rows on the Blog page and the
  profile's list. Posts come from the author's own server: its documents are listed newest
  first, every publication's together, so pages of fifty are read until one has a post of
  this publication, at most six a step (`publicationPage`), never the whole collection up
  front. When a step finds none and there are more documents, the list stops with Load more:
  it is not called empty before the collection has been read to its end. The page is under the same moderation as the reader, and nothing is read from the
  author's server before it is known. A publication's own colours are not used: the page
  keeps the app's.
- **Post actions** (`BlogActions.svelte`): the reader and post rows share Recommend and Subscribe.
  Comments links to the author's announcement when present, unless replies are already inline.
  Recommend creates `site.standard.graph.recommend` with `document` (the document's AT-URI)
  and `createdAt` (ISO timestamp). Both graph records use server-assigned TIDs, as specified by
  `standard.site` in `at://did:plc:re3ebnp5v7ffagz6rb6xfei4/com.atproto.lexicon.schema`.
  The existing `transition:generic` grant covers public repository creates and deletes; no
  extra sign-in permissions are requested. Each collection is read once per session, up to
  ten pages of 100. Incomplete reads prevent writes. A failed write is rolled back, and the
  next attempt reads again to avoid creating a duplicate if only the response was lost.
- **Subscribing** (`subscriptions.svelte.ts`, `SubscribeButton.svelte`): a
  `site.standard.graph.subscription` record in the reader's own account, written exactly as
  atmo.blog writes it (`{ $type, publication, createdAt }`, a key the server chooses), under
  the same grant. Whether the reader subscribes is read from their own
  records, that one collection, once per account; atmo.blog asks its index, which this app
  has no access to as the reader. The button changes at once and goes back, with a notice,
  if saving fails; it writes nothing before those records are known and one record however
  often it is clicked. Unsubscribing deletes every record that names the publication, also
  ones another app wrote. Signed out it opens sign-in. atmo.blog's index hears of a record
  made here from the network, not from this app, so its own page can show it a moment later.
- **Subscribed**, a third tab on `/blog` when signed in: the five newest posts of each of the
  thirty publications most recently subscribed to, newest first (`subscribed.ts`). It is
  read when the tab is opened: the authors from the app view first, then one page of
  documents from each author's server, six at a time. A blocked, muted, hidden or
  taken-down author's server is not asked; a publication that cannot be read is skipped.
- **Where a post opens**: **Settings → Content and media → Read blog posts here**, kept on this
  device and on by default (`DEFAULT_OPEN` in `settings.svelte.ts`). This app is a reader, not
  a site: nothing is published or indexed under its address, and the post's own site is one
  click away. Off, posts open on their site. An atmo.blog post's address is its publication's
  plus the document's path (`…/publication/{rkey}/article/{rkey}`).
- **Authors decide first**: an author who chose "Never" on atmo.blog (`inline: 'here'` in
  their `blog.atmo.settings` record) is not shown here: cards and lists lead to their site, and
  the reader shows the title and the link only. The same when the setting cannot be read. The
  setting covers posts made in other apps, as on atmo.blog. atmo.blog's "readers who ask" needs
  sign-in there because a cookie carries it; here the choice is the device setting.
- **Link cards**: a Bluesky link card that names a post is shown as a blog card. Bluesky
  attaches the records a page declares to its card (`associatedRefs`); a document together
  with its publication, both of one account, is a post, on whatever domain (`documentRef`).
  Links without that are matched by address: atmo.blog articles (under either of their
  addresses), Leaflet and Offprint posts (their key is in the path), and pckt posts, whose
  path is looked up in the publication that claims the address (`matchBlogLink`, `findPost`).
  Web pages mirrored as documents without a publication stay ordinary link cards. A card asks
  nothing of anyone until it is near the screen, and a post once found is kept for the session.
- **Blog page**: `/blog` lists Popular and Recent posts through one interface
  (`index-source.ts`). It reads atmo.blog's public index (`blog.atmo.index.document.listHot`
  and `listDiscover`), a listing without the posts' text; a page can be short, and the list
  ends only when no cursor comes back. When the index asks to wait (429 with `Retry-After`)
  the page waits a few seconds once or says so, and asks nothing again before that time. Only
  when the index fails outright does it fall back, for five minutes, to the newest
  recommendations (`site.standard.graph.recommend`) in microcosm's public sample of recent
  records, ranked as atmo.blog ranks them: a few dozen posts, no paging; the list shows what
  has arrived after a moment and adds posts from slower servers below. From either source, a
  post is listed only when the app view answers for its author and nothing stands against
  them: muted, blocked, hidden and labelled authors are left out, as are authors it does not
  return, and posts or accounts under a label atmo.blog keeps out of its own lists. If authors
  cannot be looked up, nothing is listed and the page offers Try again.
- **Profiles**: Posts and Publications, read from the account's own repository, for accounts
  with a publication. Bridged accounts (Bridgy Fed) are not blogs here, anywhere.

**What is requested, and from whom.** Reads go to the author's own server (a host their
account names), Slingshot (identity), Constellation (which publication claims an address),
the Bluesky app view (the author's moderation) and, on `/blog`, atmo.blog or microcosm's UFOs.
Opening a post in the reader also loads its pictures: uploaded ones from Bluesky's image CDN,
and any picture the post links to from whatever host the author chose, without a referrer.
Those hosts learn the reader's address and that the picture was shown; pictures outside the
CDN have no size limit and no reserved space. Reading writes nothing. Recommendations and
subscriptions are public records in the reader's account.

Not included: cards for links to a publication and a publication's colours.

`pnpm test:blog` runs the app in a browser against `pnpm dev` with every request mocked: the
moderation gates of the reader, the profile section, cards and `/blog`, a busy and a failed
index, that a card asks nothing before it is near the screen, a line that is a mini-app, the
comments under a post, a publication's page and subscribing.
