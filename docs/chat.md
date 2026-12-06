# Chat

Chat is Bluesky's (`chat.bsky.*`). `src/lib/chat/` holds it; `src/lib/chat.ts` is what the rest
of the app imports.

- **One poller** (`store.svelte.ts`, `poller.ts`, `feed.ts`) reads `chat.bsky.convo.getLog` from
  its cursor, one request per poll, at the official app's pace: every 4 s with a conversation
  open, 30 s on the list, 60 s elsewhere. Not at all in a hidden tab or offline; at once on
  return and on reconnect, with window focus counting at most once in two seconds. After a
  failure it waits twice as long each time, up to a minute, and after a 429 for as long as
  `Retry-After` says.
- **One tab reads the log** (`tabs.ts`): the showing tabs of an account share a Web Lock, the
  holder polls at the pace of the most demanding of them and passes what it finds to the others
  over a `BroadcastChannel`. A hidden tab gives the lock up. Without Web Locks each showing tab
  polls for itself.
- **The cursor** is never sent empty. If the service names none, the place is taken from the
  newest event or conversation seen. If it refuses one (a 4xx), the place is found again and
  everything on screen is read afresh.
- **Resync.** The lists and the open conversation are read afresh every five minutes while
  showing, after two minutes without a poll, and whenever the place in the log was lost. A
  fetched list is taken as the server gives it, so this also repairs anything the log left out
  or that was ordered wrongly.
- **`log.ts`** is the pure part: what each event does to the two conversation lists and to a
  conversation's messages. An event no newer than the conversation it concerns is already part
  of it and is skipped.
- **Unread.** A conversation is marked read, here at once and on the server (again with every
  poll until it has taken it), only while it is looked at: open, scrolled to its newest
  message, in a window that has focus. Otherwise new messages are announced by a button and
  read when you get to them. The navigation count has one source: the loaded list of chats,
  counting those not muted or locked with something unread. The server's own count is asked
  for once, for the moment before that list has loaded.
- **Sending.** Messages written offline wait and go out on reconnect, unless they waited more
  than ten minutes: then they need a tap. A send whose answer was lost shows "Delivery
  unconfirmed"; if the message turns up in the conversation it counts as sent, and Retry looks
  there first, so it is not sent twice.
- **Blocks and invites.** In a group, messages and quoted messages from accounts you block, or
  that block you, are replaced by a line saying so. An invite card asks before joining, with
  the group's name and size, and has no button inside a message request.
- **Reactions** (`reactions.svelte.ts`) show at once and roll back with a notice if saving
  fails. An account can put five on a message. The quick row opens from the button beside a
  message, from its menu, or by pressing and holding the bubble; the full picker is behind
  its last button.
- **Groups**: name and member count in the header, the sender's name and picture on each run
  of messages, lines for joins, leaves, renames and locks, and a member list. A group's admin
  can rename it, add and remove people, answer requests to join, switch the invite link and
  lock the chat; anyone can leave. Members' handles typed with `@` become mentions.

Not included: sending posts or invite links as messages, choosing who may use an invite link
(it is made as "anyone, with approval"), reporting messages, and typing or read receipts, which
the service does not have. A message cannot be edited or deleted for everyone, only hidden for
yourself. Only a group's creator is its admin; the role cannot be passed on.
