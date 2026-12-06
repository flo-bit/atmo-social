# Events

`/profile/{actor}/event/{rkey}` shows an event with Kit's `EventView`: details, attendees,
RSVP, conference timetables and recordings. Events are read from atmo.rsvp's public index (`src/lib/apps/events/`) and
answers are written to the signed-in account's repository. Because this app has no server:

- the index is not told about a new answer (it accepts that only from its own site), so it
  can take a moment to show up elsewhere. Answers given here are remembered for five minutes
  (`src/lib/apps/events/answers.svelte.ts`) and laid over what the index says: on the event's
  page, in event cards in posts, and in the reader's own lists. This memory is per tab: another
  open tab shows the index's answer until the index has caught up
- places given only as an address have no map (Kit looks them up through the host app)
- editing an event and managing talks open atmo.rsvp

The Events page (`/events`) starts with **Upcoming** when signed in: the next three events the
reader is going to, soonest first, above the popular ones. **See all** opens `/events/going`,
with everything they are going to, are interested in, and went to, under three tabs. The index
filters answers by account and status but orders them only by when they were given, and cannot
filter by the event's date, so an account's answers are all read (up to 1000) and ordered on
the device (`answeredEvents` and `byDate` in `src/lib/apps/events/api.ts`). An event is
upcoming until its end; one that names no end is taken to last six hours. Cancelled and
postponed events are left out of Upcoming and of profiles; under Your events they stay,
marked "Cancelled" or "Postponed", so that the reader learns of it. An event whose start is
not a date is listed nowhere.
