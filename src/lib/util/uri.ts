export type AtUri = { repo: string; collection: string; rkey: string };

export function parseAtUri(uri: string): AtUri | null {
	const m = /^at:\/\/([^/]+)\/([^/]+)\/([^/?#]+)$/.exec(uri);
	return m ? { repo: m[1], collection: m[2], rkey: m[3] } : null;
}
export const atUri = (repo: string, collection: string, rkey: string) =>
	`at://${repo}/${collection}/${rkey}`;

type Actor = { did: string; handle?: string };
const valid = (handle?: string) => !!handle && handle !== 'handle.invalid';
export const actorId = (actor: Actor) => (valid(actor.handle) ? actor.handle! : actor.did);

export const profileHref = (actor: Actor | string) =>
	`/profile/${encodeURIComponent(typeof actor === 'string' ? actor : actorId(actor))}`;

export function postHref(post: { uri: string; author?: Actor }) {
	const p = parseAtUri(post.uri);
	if (!p) return '/';
	// A handle can change owners. Keep the record's repository even across a reload.
	return `${profileHref(p.repo)}/post/${p.rkey}`;
}

/** In-app route for any record URI the app can display. */
export function recordHref(uri: string, creator?: Actor): string | undefined {
	const p = parseAtUri(uri);
	if (!p) return;
	const actor = encodeURIComponent(creator ? actorId(creator) : p.repo);
	switch (p.collection) {
		case 'app.bsky.feed.post':
			return `/profile/${actor}/post/${p.rkey}`;
		case 'app.bsky.feed.generator':
			return `/profile/${actor}/feed/${p.rkey}`;
		case 'app.bsky.graph.list':
			return `/profile/${actor}/lists/${p.rkey}`;
		case 'app.bsky.graph.starterpack':
			return `/starter-pack/${actor}/${p.rkey}`;
		case 'app.bsky.labeler.service':
		case 'app.bsky.actor.profile':
			return `/profile/${actor}`;
	}
}

/** Apps that show the same posts and profiles under the same paths as this one. */
const APPS = new Set([
	'bsky.app',
	'blacksky.community',
	'witchsky.app',
	'mu.social',
	'deer.social'
]);

/**
 * The paths those apps and this one share, and this app has a page for (`src/routes`,
 * `src/params.ts`). Anything else there (their settings, a bare `/profile`) is not ours.
 */
const ROUTES =
	/^\/(profile\/[^/]+(\/(post\/[^/]+(\/(thread|liked-by|reposted-by|quotes))?|feed\/[^/]+|lists\/[^/]+|followers|follows|known-followers))?|hashtag\/[^/]+|starter-pack\/[^/]+\/[^/]+|search)\/?$/;

/** Map links to those apps to in-app routes so shared links stay inside the client. */
export function localHref(url: string): string | undefined {
	try {
		const u = new URL(url);
		if (!APPS.has(u.hostname.replace(/^www\./, ''))) return;
		if (ROUTES.test(u.pathname)) return u.pathname + u.search;
	} catch {
		/* not a URL */
	}
}

const DID = /^did:(plc:[a-z2-7]{24}|web:[a-zA-Z0-9.%:-]+)$/;

/** In-app route for an `at://` URI: a record the app shows, or else its account. */
function atHref(uri: string): string | undefined {
	const m = /^at:\/\/([^/?#]+)(?:\/([^/?#]+)(?:\/([^/?#]+))?)?\/?$/.exec(uri);
	if (!m) return;
	const [, repo, collection, rkey] = m;
	const actor = encodeURIComponent(decodeURIComponent(repo));
	if (collection && rkey) {
		if (collection === 'community.lexicon.calendar.event')
			return `/profile/${actor}/event/${encodeURIComponent(rkey)}`;
		if (collection === 'site.standard.document')
			return `/profile/${actor}/blog/${encodeURIComponent(rkey)}`;
		const href = recordHref(`at://${decodeURIComponent(repo)}/${collection}/${rkey}`);
		if (href) return href;
	}
	return `/profile/${actor}`;
}

/**
 * In-app route for pasted text that is a DID, an `at://` URI, a link to a client with the
 * same paths, a link to this app, or a link that carries an `at://` URI (pdsls and the like).
 */
export function pastedHref(text: string, origin?: string): string | undefined {
	const value = text.trim();
	if (!value || /\s/.test(value)) return;
	if (DID.test(value)) return `/profile/${encodeURIComponent(value)}`;
	if (value.startsWith('at://')) return atHref(value);
	if (!/^https?:\/\//.test(value)) return;
	const local = localHref(value);
	if (local) return local;
	try {
		const u = new URL(value);
		if (origin && u.origin === origin) return u.pathname + u.search + u.hash;
		const inner = /at:\/\/?([^?#&]+)/.exec(decodeURIComponent(u.pathname + u.search));
		if (inner) return atHref(`at://${inner[1]}`);
	} catch {
		/* not a URL */
	}
}
