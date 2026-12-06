# Replies, quoted posts and cards

What the reader's moderation does to a post shown under or inside something else, as in
Bluesky's own app (`shutOut`, `replyUi` and `profileListed` in `src/lib/moderation.ts`). The
moderation library filters nothing for a post opened on its own page, so these ask what a list
would do.

- **Replies**, on a thread page and under a blog post (`ReplyTree`): a reply by an account
  blocked either way, one hidden by a label (moderators' `!hide`, `!no-unauthenticated` when
  signed out, adult content while that is off, a label the reader set to hide) is not there,
  with everything under it. A reply by a muted account, one with a muted word, one under a
  label that warns and one the reader hid are there, covered, with Show; nothing of a covered
  reply is drawn or requested before the click. The post a thread page was opened for, and
  the posts above it, are shown as before: a muted account's is marked, not covered.
- **Quoted posts**, and posts linked in articles and chat (`QuoteCard`): a post there is no
  way to show has its reason and no Show, and a press on its cover opens nothing.
- **Profile cards** in articles and chat: only for an account a list of accounts would show
  as it is. A blocked, muted or labelled account's link stays a link, and none of its
  pictures are asked for. A profile's banner is got ready ahead only when the profile page
  would show it.
- A block or mute made in this session counts at once in all of these (`currentAuthor`).
