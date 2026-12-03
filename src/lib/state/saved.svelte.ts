import { SvelteMap } from 'svelte/reactivity';
import { SOURCES, type Source } from '../library/doc.js';
import { rememberProfileTab } from './view-tabs.svelte.js';

type Search = { q: string; source: Source };
/**
 * What the Saved tab of the reader's own profile is searching for, and in which of their
 * posts. Kept while the app is open, so the tab is as it was left; an account has its own.
 */
const searches = new SvelteMap<string, Search>();
const NONE: Search = { q: '', source: 'bookmarks' };

export const savedSearch = (did: string): Search => searches.get(did) ?? NONE;

/**
 * The search an address carries (`?q=`, `?in=`, as the old Saved page wrote them), or null
 * when it carries none. One of them alone is the whole search: `?in=likes` has no words.
 */
export function savedSearchIn(params: Pick<URLSearchParams, 'get' | 'has'>): Search | null {
	if (!params.has('q') && !params.has('in')) return null;
	return {
		q: params.get('q') ?? '',
		source: SOURCES.find((each) => each === params.get('in')) ?? 'bookmarks'
	};
}

/** `url` carrying `search`: nothing for the plain list of saved posts. */
export function withSavedSearch(url: { href: string }, search: Search): URL {
	const next = new URL(url.href);
	next.searchParams.delete('q');
	next.searchParams.delete('in');
	if (search.q.trim()) next.searchParams.set('q', search.q);
	if (search.source !== 'bookmarks') next.searchParams.set('in', search.source);
	return next;
}
export function setSavedSearch(did: string, next: { q?: string; source?: string | null }) {
	const now = savedSearch(did);
	const source = SOURCES.find((each) => each === next.source) ?? now.source;
	searches.set(did, { q: next.q ?? now.q, source });
}

/** Makes Saved the tab the reader's own profile opens on, searching for what is given. */
export function ownSavedTab(did: string, search: { q?: string; source?: string | null } = {}) {
	// The profile's Bluesky section, and in it the Saved tab (see the profile page's keys).
	rememberProfileTab(`${did}:${did}:app`, 'posts');
	rememberProfileTab(`${did}:${did}`, 'saved');
	if (search.q !== undefined || search.source) setSavedSearch(did, search);
}
