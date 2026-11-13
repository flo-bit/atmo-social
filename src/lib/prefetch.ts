import type { AppBskyActorDefs } from '@atcute/bluesky';
import { get, resolveDid } from './api.js';
import { feedPager } from './feeds.js';
import { notificationPager } from './notifications.js';
import { prefetch } from './state/query.svelte.js';
import { session } from './state/session.svelte.js';
import type { PostView } from './types.js';
import { actorId, atUri, parseAtUri } from './util/uri.js';

// Request definitions shared by screens and prefetching, so both hit the same cache entry.
export const threadQuery = (actor: string, rkey: string) =>
	[
		`thread:${actor}/${rkey}`,
		() =>
			get('app.bsky.feed.getPostThread', {
				uri: atUri(actor, 'app.bsky.feed.post', rkey),
				depth: 6,
				parentHeight: 80
			})
	] as const;
export const profileQuery = (actor: string) =>
	[
		`profile:${actor}`,
		(): Promise<AppBskyActorDefs.ProfileViewDetailed> => get('app.bsky.actor.getProfile', { actor })
	] as const;
export const feedInfoQuery = (actor: string, rkey: string) =>
	[
		`feed:${actor}/${rkey}`,
		async () =>
			get('app.bsky.feed.getFeedGenerator', {
				feed: atUri(await resolveDid(actor), 'app.bsky.feed.generator', rkey)
			})
	] as const;

// Posts already on screen, so a thread can show its focused post before the thread loads.
const seeds = new Map<string, PostView>();
export function seedPost(post: PostView) {
	const rkey = parseAtUri(post.uri)?.rkey;
	if (!rkey) return;
	// Routes may use either the handle or the DID.
	for (const actor of new Set([actorId(post.author), post.author.did])) {
		const key = `${actor}/${rkey}`;
		seeds.delete(key);
		seeds.set(key, post);
	}
	while (seeds.size > 400) seeds.delete(seeds.keys().next().value!);
}
export const seededPost = (actor: string, rkey: string) => seeds.get(`${actor}/${rkey}`);

function warm(pager: { loaded: boolean; loading: boolean; more(): Promise<void> }) {
	if (!pager.loaded && !pager.loading) void pager.more();
}

/** Load what the screen behind an in-app link needs. Safe to call repeatedly. */
export function prefetchHref(href: string) {
	let parts: string[];
	try {
		parts = new URL(href, location.origin).pathname
			.split('/')
			.filter(Boolean)
			.map(decodeURIComponent);
	} catch {
		return;
	}
	if (parts[0] === 'notifications' && parts.length === 1) {
		if (session.signedIn) warm(notificationPager(false));
		return;
	}
	if (parts[0] !== 'profile' || !parts[1]) return;
	const actor = parts[1];
	if (parts.length === 2) {
		void prefetch(...profileQuery(actor)).then((profile) => {
			if (profile && !profile.viewer?.blocking && !profile.viewer?.blockedBy)
				warm(feedPager({ type: 'author', actor: profile.did, filter: 'posts_and_author_threads' }));
		});
	} else if (parts[2] === 'post' && parts[3] && parts.length === 4) {
		void prefetch(...threadQuery(actor, parts[3]));
	} else if (parts[2] === 'feed' && parts[3] && parts.length === 4) {
		void prefetch(...feedInfoQuery(actor, parts[3])).then((info) => {
			if (info) warm(feedPager({ type: 'feed', uri: info.view.uri }));
		});
	}
}

/**
 * Prefetch in-app links on hover, focus and touch. Hover waits briefly so sweeping the
 * pointer across a feed does not fire a request per post.
 */
export function prefetchOnIntent(root: HTMLElement) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let current: Element | null = null;
	const target = (event: Event) =>
		(event.target as Element | null)?.closest?.('a[href^="/"], [data-prefetch]') ?? null;
	const href = (el: Element) => el.getAttribute('data-prefetch') ?? el.getAttribute('href') ?? '';

	const over = (event: Event) => {
		const el = target(event);
		if (el === current) return;
		current = el;
		clearTimeout(timer);
		if (el) timer = setTimeout(() => prefetchHref(href(el)), 70);
	};
	const now = (event: Event) => {
		const el = target(event);
		if (el) prefetchHref(href(el));
	};
	root.addEventListener('pointerover', over, { passive: true });
	root.addEventListener('touchstart', now, { passive: true });
	root.addEventListener('pointerdown', now, { passive: true });
	root.addEventListener('focusin', now, { passive: true });
	return () => {
		clearTimeout(timer);
		root.removeEventListener('pointerover', over);
		root.removeEventListener('touchstart', now);
		root.removeEventListener('pointerdown', now);
		root.removeEventListener('focusin', now);
	};
}
