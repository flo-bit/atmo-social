# Tangled

Git hosting on the Atmosphere, from [Tangled](https://tangled.org). The app is
`src/lib/apps/tangled/`; the cards, reads and the star record are Kit's
(`@atmo-dev/kit/tangled`, `@atmo-dev/kit/tangled-data`). It fills in links and profiles.

- **Links** (`links.ts`, `TangledLink.svelte`): repositories, issues and pull requests,
  commits, lines of a file and snippets on tangled.org (or tangled.sh) become Kit's cards; see
  [Link embeds](./link-embeds.md). They are on with the app switched off, as every app's links
  are.
- **Stars** (`write.ts`): signed in, a repository card has a Star button. It writes an
  `org.tangled.feed.star` record with the app's own sign-in, which `transition:generic` covers,
  and deletes it again. Kit’s `createStarWriter` verifies the star and repository DID on the
  PDS before deleting with `swapRecord`. The writer belongs to the account signed in at the
  time: it writes nothing else, takes back only that account's stars, and refuses once another
  account is signed in. Signed out there is no button, and the count stands with the others.
- **Profile** (`TangledProfile.svelte`, `api.ts`): offered for accounts with repositories
  (`org.tangled.repo.declaration`, `sh.tangled.repo`) or snippets
  (`org.tangled.snippet.string`, `sh.tangled.string`), not for a Tangled profile alone, which
  hardly ever comes with anything to show. An account with snippets and no repository opens on
  Snippets.
  - **Repos**: twenty at a time (`getRepos`), with Star buttons signed in.
  - **Activity**: the last six months (`getActivity`): commits, repositories created or forked,
    issues and pull requests opened. Other repository owners are checked before their
    activity entries appear; totals are the account's own.
  - **Snippets**: newest first, ten at a time, from Tangled's own list
    (`org.tangled.string.listStrings`, which has both record forms). Each one's text is read
    with Kit's `getSnippet` as it comes near the screen, from the account's own server, which
    the profile has asked already for its collections.
- **Moderation** follows the Blog's (`moderation.ts`, through `blogVerdict` and `blogCard`):
  - A card looks the account its link names up first, and asks Tangled nothing for a blocked,
    blocking, muted, hidden or warned account, or one that cannot be looked up: the link stays
    an ordinary link card. Then everyone else the card shows (an issue's or a commit's author)
    is checked the same way before it appears. A Kit card has no place for a warning, so a
    warned account's link stays a link rather than a card behind a click.
  - A fork names the repository it came from. For an account the reader may not see, that name
    is left out ("Forked from another repository"), on cards and in Repos.
  - In a post whose media is covered, a card has no pictures.
  - Each tab checks the account afresh after the current login's preferences and labeler
    definitions arrive. A cached profile, saved preferences or a partial definition map
    cannot authorize a read. Labels on unrelated known followers don't count.
    Hidden, blocked, muted and warned accounts get a notice instead of any tab reads. A failed
    lookup or missing policy shows "Could not load this". Informational labels alone don't
    hide anything, including on the reader's own profile.
  - Kit 0.46's default public `getProfiles` check excludes every third-party label. For
    Tangled reads only, `reader.ts` supplies that lookup through Social's AppView and returns
    just the DIDs that pass the same checks. Missing actors are never included. Links are
    read by the approved DID rather than resolving the same handle twice.
  - Login or subscription changes invalidate pending reads and related actor snapshots.
    For You leaves out saved repository rows until freshly hydrated under the new policy.
- **Chat**: in a stream's chat, commits, files and snippets wait for a click (`clickToLoad`,
  `chatLinkEmbedOptions` in `src/lib/embeds/`).

**What is requested, and from whom.**

- Tangled's API (`api.tangled.org`) learns the reader's address and each repository, issue,
  pull request, commit, file and snippet linked in a post that comes near the screen, also with
  the app switched off; and the DID of each profile whose Tangled section is opened.
- Signed in, it also learns which account looked at which repository: every repository card
  shown asks `org.tangled.feed.getStar` with the reader's DID, to know whether they starred it
  (up to twenty per page in Repos). This happens even if the reader never clicks Star. Star
  and unstar send the record creation or deletion to the reader's PDS.
- Bluesky's app view for account lookups and moderation (the reader's server when signed in,
  `public.api.bsky.app` otherwise).
- `plc.directory` or the author's `did:web` host for their DID document, the author's personal
  data server (PDS) for a snippet's text, and the repository's knot for a
  commit named by a short hash. Before a click only servers Tangled or Bluesky run are asked
  (knots on `*.tangled.sh`, servers on `*.host.bsky.network` and `tngl.sh`); any other waits for
  Load. On a profile, Snippets read from the account's own server, which the profile has asked
  already.
- Bluesky's image CDN serves owners' pictures.

Nothing is written but the stars.

`pnpm test:tangled` runs it in a browser against `pnpm dev` with every request mocked: each
card, stars, moderation, forks, Load, failing reads, and the section with its states.
`node scripts/tangled-shots.mjs <directory>` takes screenshots against `pnpm dev` (a thread
with each card, a profile's tabs, Settings → Apps; desktop and phone, light and dark), reading
Tangled and Bluesky live: only the thread and the signed-in account are made up.
