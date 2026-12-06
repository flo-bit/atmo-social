# Notifications

The list is `app.bsky.notification.listNotifications`, grouped here (`src/lib/notifications/group.ts`):
the service's own grouped list, `getGroupedNotifications`, which Bluesky's app is moving to, is
still marked unstable in its lexicon and is not used. Each page of 50 is grouped, and the posts
its rows show are loaded 25 to a request, in parallel.

- **Rows.** A reply, mention or quote is shown as the post. Everything else is a row: who (two
  names, or one and a count; the arrow lists everyone), what, the post it is about with a small
  picture, and when. A reason this app does not know is shown as "sent you a notification".
  A follow is a plain "followed you": the list does not say who followed first, so following
  someone now is not taken for them following back.
- **Moderation.** A row's preview is under the moderation a feed applies to that post
  (`shownPreview` in `preview.ts`, on the app's `postUi`): a post a feed covers or leaves out
  (a warning, adult content, a muted word, a labelled author) shows the reason in place of its
  words and has no picture, and when the decision cannot be made it stays covered. Post alerts
  with a muted word are left out although the account is followed; an account moderators have
  hidden gets no row, followed or not (`hydrate.ts`).
- **Tabs** pass `reasons` to the service. Follows lists every follower with a follow button.
  A tab that gets three pages in a row without a row stops loading and offers "Load more".
- **Posts that fail to load.** Their rows stay, as plain rows that lead to the post, with
  "Some posts could not be loaded" and "Try again" above the list. Such a page is not marked
  as seen.
- **Seen.** Opening the full list tells the service (`updateSeen`) up to the newest row loaded,
  or ten seconds before the request if that is later, never up to "now": a notification the
  list did not have yet is not marked (`unread.ts`). Rows that were new stay tinted while the
  list is open; coming back to it clears the tint without a request, so the list is where it
  was left. The other tabs mark nothing.
- **New ones.** The unread count is asked for every 30 seconds. With the list open, in any
  tab, a new notification is loaded at once near the top of the page; further down a "New
  notifications" button offers it, and nothing moves or is fetched.
- **Settings** (`/settings/notifications`, also behind the gear on the list) are the service's
  per-kind preferences, read with `getPreferences` and saved one row at a time with
  `putPreferencesV2`. Changes are sent one after the other, each made on the service's last
  answer, so a change that failed is neither on screen nor inside a later request. Push is
  shown because the setting belongs to the account and applies to other apps; this app sends
  none. Message notifications are set by the chat service and are not here.
- **Post alerts.** The bell on a profile (`putActivitySubscription`) appears where the account
  allows it. The accounts are listed under settings, and "Who can get alerts for my posts"
  writes the account's `app.bsky.notification.declaration` record. No record means followers;
  when the record could not be read the setting shows no value and cannot be changed.

`scripts/fixtures/notifications.mjs` is a fixture account with some 130 notifications of every
kind, used by `pnpm test:notifications` and by `node scripts/notifications-shots.mjs <dir>`,
which takes screenshots of these screens at desktop and phone size, light and dark.
