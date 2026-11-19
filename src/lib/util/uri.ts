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
	return `/profile/${encodeURIComponent(post.author ? actorId(post.author) : p.repo)}/post/${p.rkey}`;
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
const APPS = new Set(['bsky.app', 'blacksky.community', 'witchsky.app', 'mu.social']);

/** Map links to those apps to in-app routes so shared links stay inside the client. */
export function localHref(url: string): string | undefined {
	try {
		const u = new URL(url);
		if (!APPS.has(u.hostname.replace(/^www\./, ''))) return;
		if (/^\/(profile|hashtag|starter-pack|search)(\/|$)/.test(u.pathname))
			return u.pathname + u.search;
	} catch {
		/* not a URL */
	}
}
