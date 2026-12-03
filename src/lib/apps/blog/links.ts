// Which links point to blog posts, judged by the link alone. Imported by every post row, so
// it stays small: no parser, no renderer, no requests.

const DID = /^did:[a-z]+:[A-Za-z0-9._:%-]+$/;
const HANDLE = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const RKEY = /^[a-zA-Z0-9._~-]{1,512}$/;
const TID = /^[234567a-z]{13}$/;
const DOCUMENT = 'site.standard.document';
const PUBLICATION = 'site.standard.publication';

/** A post's page in this app. */
export const readerHref = (actor: string, rkey: string) =>
	`/profile/${encodeURIComponent(actor)}/blog/${encodeURIComponent(rkey)}`;

/** The site a web address is on, without `www.`. */
export function hostOf(url: string): string {
	try {
		return new URL(url).hostname.replace(/^www\./, '');
	} catch {
		return '';
	}
}

/** A post a link points to: known outright, or to be found by its publication's address. */
export type BlogLink =
	| { actor: string; rkey: string; site?: undefined }
	| { site: string; path: string; rkey?: string; actor?: undefined };

const AT_RECORD = /^at:\/\/([^/]+)\/([^/]+)\/([^/?#]+)$/;

/**
 * The document a link card names. Bluesky attaches the records a page declares
 * (`<link rel="site.standard.document">`) to its card as `associatedRefs`. Only a document
 * that comes with its publication, both of one account, counts: nothing is requested to find
 * out, and web pages mirrored without a publication stay ordinary link cards.
 */
export function documentRef(external: unknown): { actor: string; rkey: string } | null {
	const refs = (external as { associatedRefs?: unknown } | null)?.associatedRefs;
	if (!Array.isArray(refs)) return null;
	const parts = (refs as ({ uri?: unknown } | null)[]).flatMap((ref) => {
		const match = typeof ref?.uri === 'string' ? AT_RECORD.exec(ref.uri) : null;
		return match && DID.test(match[1]) && RKEY.test(match[3])
			? [{ did: match[1], collection: match[2], rkey: match[3] }]
			: [];
	});
	const document = parts.find((part) => part.collection === DOCUMENT);
	if (!document) return null;
	const publication = parts.some(
		(part) => part.collection === PUBLICATION && part.did === document.did
	);
	return publication ? { actor: document.did, rkey: document.rkey } : null;
}

/** Hosts whose every subdomain is a publication. */
const PLATFORMS = ['leaflet.pub', 'pckt.blog', 'offprint.app'];

const decoded = (value: string | undefined) => {
	try {
		return decodeURIComponent(value ?? '');
	} catch {
		return '';
	}
};

/**
 * A link that points to a post, judged by its address alone: an article on atmo.blog, or a
 * page of a publication on Leaflet, pckt or Offprint. Publications on domains of their own are
 * only known through `documentRef`.
 */
export function matchBlogLink(url: URL): BlogLink | null {
	if (url.protocol !== 'https:') return null;
	const host = url.hostname.toLowerCase();
	const segments = url.pathname.split('/').filter(Boolean);
	if (host === 'atmo.blog') {
		// /profile/{actor}/article/{rkey}, or the same below its publication
		const match = /^\/profile\/([^/]+)(?:\/publication\/[^/]+)?\/article\/([^/]+)\/?$/.exec(
			url.pathname
		);
		const actor = decoded(match?.[1]);
		return match && (DID.test(actor) || HANDLE.test(actor)) && RKEY.test(match[2])
			? { actor, rkey: match[2] }
			: null;
	}
	// Leaflet posts outside a publication's own address: /p/{did}/{rkey}
	if (host === 'leaflet.pub') {
		const actor = decoded(segments[1]);
		return segments[0] === 'p' && DID.test(actor) && TID.test(segments[2] ?? '')
			? { actor, rkey: segments[2] }
			: null;
	}
	const platform = PLATFORMS.find((name) => host.endsWith(`.${name}`));
	if (!platform || host === `www.${platform}` || !segments.length) return null;
	const site = `https://${host}`;
	if (platform === 'leaflet.pub') {
		// /{rkey}, possibly followed by a quote's position
		return TID.test(segments[0]) ? { site, path: `/${segments[0]}`, rkey: segments[0] } : null;
	}
	if (platform === 'offprint.app') {
		// /a/{rkey}-{slug}
		const rkey = segments[0] === 'a' ? segments[1]?.slice(0, 13) : undefined;
		return rkey && TID.test(rkey) ? { site, path: `/a/${segments[1]}`, rkey } : null;
	}
	// pckt: /{slug}
	return segments.length === 1 ? { site, path: `/${segments[0]}` } : null;
}

/**
 * Resolves a link inside a post made elsewhere: hash fragments stay on the page, relative
 * paths resolve against the post's original address rather than this app, and anything that
 * is not HTTP(S) is dropped.
 */
export function resolveExternalHref(
	href: string | undefined,
	baseUrl?: string
): string | undefined {
	const trimmed = href?.trim();
	if (!trimmed) return undefined;
	if (trimmed.startsWith('#')) return /^#[\w:.-]*$/.test(trimmed) ? trimmed : undefined;
	try {
		const relative = !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
		if (relative && !baseUrl) return undefined;
		const url = new URL(trimmed, relative ? baseUrl : undefined);
		return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
			? url.href
			: undefined;
	} catch {
		return undefined;
	}
}

/**
 * The in-app path for a link to bsky.app, whose profile and post paths are this app's too.
 * Nothing else there has a page here (its settings, its feeds index, …).
 */
export function staysHere(href: string): string | undefined {
	try {
		const url = new URL(href);
		return url.origin === 'https://bsky.app' && /^\/profile\/[^/]+/.test(url.pathname)
			? url.pathname + url.search
			: undefined;
	} catch {
		return undefined;
	}
}
