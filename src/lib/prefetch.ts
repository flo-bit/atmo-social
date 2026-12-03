import type { AppBskyActorDefs, AppBskyFeedDefs } from '@atcute/bluesky';
import { goto, preloadCode } from '$app/navigation';
import { get, resolveDid } from './api.js';
import { convoPager, prefetchThread as prefetchConvo } from './chat.js';
import { feedPager } from './feeds.js';
import { notificationPager } from './notifications/feed.svelte.js';
import { prefetch, seed } from './state/query.svelte.js';
import { session } from './state/session.svelte.js';
import { profileListed, profileUi } from './moderation.js';
import { currentAuthor, noteHiddenReplies } from './state/shadow.svelte.js';
import type { PostView, Profile } from './types.js';
import { actorId, atUri, localHref, parseAtUri } from './util/uri.js';

/*
 * Everything that makes navigation feel instant lives here:
 *
 * - request definitions shared by screens and prefetching, so both use one cache entry
 * - seeds: views already on screen stand in for the full ones on the next screen
 * - intent: hover, focus and touch load a link's destination; a mouse press opens it
 * - viewport: threads of posts being read are loaded before they are opened
 * - warm-up: the main tabs are loaded shortly after start
 */

/** Levels of replies loaded below a thread's post. */
export const THREAD_DEPTH = 6;
/** Where a post sits in its author's own thread. */
export type ThreadNumber = { index: number; count: number };
/**
 * Numbers for a post and the posts above it. Only the newer thread endpoint reports them, so
 * it is asked for just that part of the thread.
 */
async function threadNumbers(uri: string): Promise<Record<string, ThreadNumber>> {
	const numbers: Record<string, ThreadNumber> = {};
	const r = await get('app.bsky.unspecced.getPostThreadV2', {
		anchor: uri as `at://${string}`,
		below: 0,
		branchingFactor: 1
	}).catch(() => undefined);
	for (const item of r?.thread ?? []) {
		const { opThreadPostIndex: index, opThreadPostCount: count } = item.value as {
			opThreadPostIndex?: number;
			opThreadPostCount?: number;
		};
		if (index && count && count > 1) numbers[item.uri] = { index, count };
	}
	return numbers;
}
/** Every post of the author's own thread that `uri` belongs to, in order. */
async function authorThread(uri: string): Promise<PostView[]> {
	const parts = new Map<number, PostView>();
	let anchor: PostView | undefined;
	let count = 0;
	const read = async (from: string) => {
		const r = await get('app.bsky.unspecced.getPostThreadV2', {
			anchor: from as `at://${string}`,
			below: 20,
			branchingFactor: 1,
			sort: 'oldest'
		});
		for (const item of r.thread) {
			const value = item.value as {
				post?: PostView;
				opThreadPostIndex?: number;
				opThreadPostCount?: number;
			};
			if (!value.post) continue;
			if (item.depth === 0) anchor ??= value.post;
			if (!value.opThreadPostIndex) continue;
			parts.set(value.opThreadPostIndex, value.post);
			count = Math.max(count, value.opThreadPostCount ?? 0);
		}
	};
	const edge = (pick: (...values: number[]) => number) => pick(...parts.keys());
	await read(uri);
	if (!parts.size) return anchor ? [anchor] : [];
	// The start may lie further up than was returned.
	if (!parts.has(1)) {
		const first = parts.get(edge(Math.min))!.record as { reply?: { root?: { uri?: string } } };
		if (first.reply?.root?.uri) await read(first.reply.root.uri);
	}
	// A long thread arrives a stretch at a time.
	for (let last = edge(Math.max); last < count; last = edge(Math.max)) {
		await read(parts.get(last)!.uri);
		if (edge(Math.max) === last) break;
	}
	return [...parts].sort((a, b) => a[0] - b[0]).map(([, post]) => post);
}
export const authorThreadQuery = (actor: string, rkey: string) =>
	[
		`author-thread:${actor}/${rkey}`,
		() => authorThread(atUri(actor, 'app.bsky.feed.post', rkey))
	] as const;
export const threadQuery = (actor: string, rkey: string) =>
	[
		`thread:${actor}/${rkey}`,
		async () => {
			const uri = atUri(actor, 'app.bsky.feed.post', rkey);
			// A post that starts a conversation nobody has answered is not part of a thread.
			const known = seededPost(actor, rkey);
			const alone = known && !(known.record as { reply?: unknown }).reply && known.replyCount === 0;
			const [thread, numbers] = await Promise.all([
				get('app.bsky.feed.getPostThread', { uri, depth: THREAD_DEPTH, parentHeight: 80 }),
				alone ? ({} as Record<string, ThreadNumber>) : threadNumbers(uri)
			]);
			seedThread(thread.thread);
			return { ...thread, numbers };
		}
	] as const;
/** Whether an account's banner may be asked for ahead of its profile being opened. */
function bannerShown(profile: AppBskyActorDefs.ProfileViewDetailed): boolean {
	if (!session.prefsReady) return false;
	const now = currentAuthor(profile);
	return (
		profileListed(now, session.moderation) &&
		!profileUi(now, 'media', session.moderation).blurs.length
	);
}
export const profileQuery = (actor: string) =>
	[
		`profile:${actor}`,
		async (): Promise<AppBskyActorDefs.ProfileViewDetailed> => {
			const profile = await get('app.bsky.actor.getProfile', { actor });
			// Decode the banner now; it is the largest late-arriving element of a profile. Only
			// one the profile page would show: not before the reader's moderation is known, and
			// not a blocked, muted or labelled account's, whoever asked for the profile.
			if (profile.banner && bannerShown(profile)) new Image().src = profile.banner;
			return profile;
		}
	] as const;
export const feedInfoQuery = (actor: string, rkey: string) =>
	[
		`feed:${actor}/${rkey}`,
		async () =>
			get('app.bsky.feed.getFeedGenerator', {
				feed: atUri(await resolveDid(actor), 'app.bsky.feed.generator', rkey)
			})
	] as const;
export const exploreQueries = {
	trends: [
		'explore:trends',
		async () => {
			const r = await get('app.bsky.unspecced.getTrends', { limit: 10 });
			// Trending topics are feeds; have their posts ready too.
			background(r.trends.map((trend) => () => prefetchHref(trend.link)));
			return r;
		}
	] as const,
	suggestions: [
		'explore:suggestions',
		() => get('app.bsky.actor.getSuggestions', { limit: 10 })
	] as const,
	feeds: [
		'explore:feeds',
		async () => {
			const r = await get('app.bsky.unspecced.getPopularFeedGenerators', { limit: 8 });
			background(
				r.feeds.map((view) => () => {
					seedFeedInfo(view);
					return warm(feedPager({ type: 'feed', uri: view.uri }));
				})
			);
			return r;
		}
	] as const
};

// ── Seeds ────────────────────────────────────────────────────────────────────

const posts = new Map<string, PostView>();
/** Remember a post on screen so its thread can show it before the thread loads. */
export function seedPost(post: PostView) {
	const rkey = parseAtUri(post.uri)?.rkey;
	if (!rkey) return;
	// Routes may use either the handle or the DID.
	for (const actor of new Set([actorId(post.author), post.author.did])) {
		const key = `${actor}/${rkey}`;
		posts.delete(key);
		posts.set(key, post);
	}
	while (posts.size > 1500) posts.delete(posts.keys().next().value!);
	seedProfile(post.author);
}
export const seededPost = (actor: string, rkey: string) => posts.get(`${actor}/${rkey}`);

/** The post quoted by another, as a post view, when it is available. */
export function quotedPost(post: PostView): PostView | undefined {
	const embed = post.embed as { $type?: string; record?: any } | undefined;
	const record =
		embed?.$type === 'app.bsky.embed.record#view'
			? embed.record
			: embed?.$type === 'app.bsky.embed.recordWithMedia#view'
				? embed.record?.record
				: undefined;
	if (record?.$type !== 'app.bsky.embed.record#viewRecord') return;
	return {
		...record,
		$type: 'app.bsky.feed.defs#postView',
		record: record.value,
		embed: record.embeds?.[0]
	} as PostView;
}

function seedThread(node: unknown, depth = 0) {
	const thread = node as { $type?: string; post?: PostView; parent?: unknown; replies?: unknown[] };
	if (thread?.$type !== 'app.bsky.feed.defs#threadViewPost' || !thread.post || depth > 8) return;
	seedPost(thread.post);
	noteHiddenReplies(thread.post);
	if (depth === 0) seedThread(thread.parent, 1);
	for (const reply of thread.replies ?? []) seedThread(reply, depth + 1);
}

/** A basic profile view renders the profile header until the detailed one arrives. */
export function seedProfile(profile: Profile) {
	seed(`profile:${profile.did}`, profile);
	if (actorId(profile) !== profile.did) seed(`profile:${profile.handle}`, profile);
}
export function seedFeedInfo(view: AppBskyFeedDefs.GeneratorView) {
	const rkey = parseAtUri(view.uri)?.rkey;
	if (!rkey) return;
	for (const actor of new Set([actorId(view.creator), view.creator.did]))
		seed(`feed:${actor}/${rkey}`, { view, isOnline: true, isValid: true });
}

// ── Intent ───────────────────────────────────────────────────────────────────

async function warm(pager: { loaded: boolean; loading: boolean; more(): Promise<void> }) {
	if (!pager.loaded && !pager.loading) await pager.more();
}

/** A profile and the first page of its posts. */
async function prefetchProfile(actor: string) {
	const profile = await prefetch(...profileQuery(actor));
	if (profile && !profile.viewer?.blocking && !profile.viewer?.blockedBy)
		void warm(
			feedPager({ type: 'author', actor: profile.did, filter: 'posts_and_author_threads' })
		);
}

/** Load what the screen behind an in-app link needs. Safe to call repeatedly. */
export function prefetchHref(href: string): Promise<unknown> | void {
	let parts: string[];
	try {
		parts = new URL(href, location.origin).pathname
			.split('/')
			.filter(Boolean)
			.map(decodeURIComponent);
	} catch {
		return;
	}
	const [section, actor, kind, rkey] = parts;
	if (parts.length === 1) {
		if (section === 'search') {
			void prefetch(...exploreQueries.trends);
			void prefetch(...exploreQueries.feeds);
			if (session.signedIn) void prefetch(...exploreQueries.suggestions);
		}
		if (!session.signedIn) return;
		if (section === 'notifications') void warm(notificationPager());
		if (section === 'messages') void warm(convoPager('accepted'));
		// Saved posts are a tab of the reader's own profile; `/saved` leads there.
		if (section === 'saved') void warm(feedPager({ type: 'library', source: 'bookmarks', q: '' }));
		return;
	}
	if (section === 'messages' && parts.length === 2) {
		if (session.signedIn) void prefetchConvo(actor);
		return;
	}
	if (section !== 'profile' || !actor) return;
	if (parts.length === 2) {
		void prefetchProfile(actor);
	} else if (kind === 'post' && rkey && parts.length === 4) {
		void prefetch(...threadQuery(actor, rkey));
	} else if (kind === 'post' && rkey && parts[4] === 'thread' && parts.length === 5) {
		void prefetch(...authorThreadQuery(actor, rkey));
	} else if (kind === 'feed' && rkey && parts.length === 4) {
		return prefetch(...feedInfoQuery(actor, rkey)).then(
			(info) => info && warm(feedPager({ type: 'feed', uri: info.view.uri }))
		);
	}
}

/**
 * Prefetch in-app links on hover, focus and touch, and follow them on mouse press rather
 * than release. Hover waits briefly so sweeping the pointer across a feed does not fire a
 * request per post.
 */
export function navigateOnIntent(root: HTMLElement) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let current: Element | null = null;
	let pressed: HTMLAnchorElement | null = null;
	const target = (event: Event) =>
		(event.target as Element | null)?.closest?.('a[href^="/"], [data-prefetch]') ?? null;
	const href = (el: Element) => el.getAttribute('data-prefetch') ?? el.getAttribute('href') ?? '';

	// A link to a page this app has too (a profile, post, feed, list, starter pack, hashtag or
	// search on Bluesky or a client with the same paths) is made a link to that page before it
	// is used: wherever it was drawn, by this app or a library, it then opens here, in this
	// tab, and in a new tab of this app with a modifier key or the middle button.
	const kept = new WeakMap<HTMLAnchorElement, { target: string | null; rel: string | null }>();
	const keep = (event: Event) => {
		const link = (event.target as Element | null)?.closest?.('a[href]');
		if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download')) return;
		// Not text being written: an editor's links are its content, saved as they are.
		if (link.isContentEditable) return;
		const href = link.getAttribute('href') ?? '';
		const was = kept.get(link);
		if (!href.startsWith('https://')) {
			// A link made local here, still so; or one that was given another address since, by
			// a component that reuses the element: it gets back what was taken from it.
			if (was && !href.startsWith('/')) restore(link, was);
			return;
		}
		const local = localHref(href);
		if (!local) {
			if (was) restore(link, was);
			return;
		}
		if (!was)
			kept.set(link, { target: link.getAttribute('target'), rel: link.getAttribute('rel') });
		link.setAttribute('href', local);
		link.removeAttribute('target');
		link.removeAttribute('rel');
	};
	const restore = (link: HTMLAnchorElement, was: { target: string | null; rel: string | null }) => {
		kept.delete(link);
		if (was.target !== null) link.setAttribute('target', was.target);
		if (was.rel !== null) link.setAttribute('rel', was.rel);
	};
	const over = (event: Event) => {
		keep(event);
		const el = target(event);
		if (el === current) return;
		current = el;
		clearTimeout(timer);
		if (el) timer = setTimeout(() => prefetchHref(href(el)), 50);
	};
	const now = (event: Event) => {
		keep(event);
		const el = target(event);
		if (el) prefetchHref(href(el));
	};
	const press = (event: MouseEvent) => {
		keep(event);
		const link = (event.target as Element | null)?.closest?.('a[href^="/"]');
		if (
			!(link instanceof HTMLAnchorElement) ||
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey ||
			link.target ||
			link.hasAttribute('download') ||
			// Menu items act on release, and dragging a link out should still work from text.
			link.closest('[role=menu], [data-slow-nav]')
		)
			return;
		pressed = link;
		void goto(link.getAttribute('href')!);
	};
	// The click that completes the press must not navigate a second time.
	const click = (event: MouseEvent) => {
		const link = (event.target as Element | null)?.closest?.('a');
		if (pressed && link === pressed && event.detail > 0) event.preventDefault();
		pressed = null;
	};
	root.addEventListener('pointerover', over, { passive: true });
	root.addEventListener('touchstart', now, { passive: true });
	root.addEventListener('focusin', now, { passive: true });
	root.addEventListener('mousedown', press);
	// Before anything else hears the click, the middle button's included.
	root.addEventListener('click', keep, true);
	root.addEventListener('auxclick', keep, true);
	root.addEventListener('click', click, true);
	return () => {
		clearTimeout(timer);
		root.removeEventListener('pointerover', over);
		root.removeEventListener('touchstart', now);
		root.removeEventListener('focusin', now);
		root.removeEventListener('mousedown', press);
		root.removeEventListener('click', keep, true);
		root.removeEventListener('auxclick', keep, true);
		root.removeEventListener('click', click, true);
	};
}

// ── Viewport ─────────────────────────────────────────────────────────────────

const queue: (() => Promise<unknown>)[] = [];
let active = 0;
function pump() {
	while (active < 3 && queue.length) {
		// Newest first: the reader is looking at what scrolled in last.
		const job = queue.pop()!;
		active++;
		void job().finally(() => {
			active--;
			pump();
		});
	}
}
const saveData = () =>
	(navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;

/** Run low-priority loads two at a time, in the order given. */
function background(jobs: (() => Promise<unknown> | void)[]) {
	if (saveData()) return;
	const next = async () => {
		for (let job = jobs.shift(); job; job = jobs.shift()) await job();
	};
	void next();
	void next();
}

const touch = () => typeof matchMedia !== 'undefined' && matchMedia('(hover: none)').matches;
const profiled = new Set<string>();

let observer: IntersectionObserver | undefined;
const watched = new WeakMap<
	Element,
	{ post: PostView; onread?: () => void; timer?: ReturnType<typeof setTimeout> }
>();

/**
 * Attachment for a post row: once it has been on screen for a moment, it counts as read
 * (`onread`) and its thread is loaded so opening it needs no request.
 */
export function whenRead(post: PostView, onread?: () => void) {
	return (node: Element) => {
		observer ??= new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					const state = watched.get(entry.target);
					if (!state) continue;
					clearTimeout(state.timer);
					if (!entry.isIntersecting) continue;
					state.timer = setTimeout(() => {
						observer!.unobserve(entry.target);
						const { post } = state;
						state.onread?.();
						if (saveData()) return;
						// A quoted post is one tap away too.
						const quote = quotedPost(post);
						for (const target of quote ? [post, quote] : [post]) {
							const key = parseAtUri(target.uri)?.rkey;
							if (!key) continue;
							seedPost(target);
							// Without hover there is no later hint, so the author's profile and
							// first page of posts are loaded along with the thread.
							if (touch() && !profiled.has(target.author.did)) {
								profiled.add(target.author.did);
								queue.push(() => prefetchProfile(actorId(target.author)));
							}
							queue.push(() => prefetch(...threadQuery(actorId(target.author), key)));
						}
						if (queue.length > 30) queue.splice(0, queue.length - 30);
						pump();
					}, 350);
				}
			},
			// A fifth is enough: posts taller than the screen never reach half.
			{ threshold: 0.2 }
		);
		watched.set(node, { post, onread });
		observer.observe(node);
		return () => {
			clearTimeout(watched.get(node)?.timer);
			observer!.unobserve(node);
		};
	};
}

/** Attachment: run `load` once the element is on screen, e.g. to fetch what it would show. */
export function whenVisible(load: () => void) {
	return (node: Element) => {
		if (saveData()) return;
		const visible = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				visible.disconnect();
				load();
			},
			{ rootMargin: '200px 0px' }
		);
		visible.observe(node);
		return () => visible.disconnect();
	};
}

// ── Warm-up ──────────────────────────────────────────────────────────────────

/**
 * The screens reached from a feed, in the order they are likely to be wanted. Their code is
 * loaded once after start, so that a navigation never waits for a download. The router's own
 * eager preloading is not used for this: it goes through every link in the document after
 * each navigation, which with a long feed kept under the page takes hundreds of milliseconds.
 */
const ROUTES: Parameters<typeof preloadCode>[0][] = [
	'/profile/[actor]/post/[rkey]',
	'/profile/[actor]',
	'/notifications',
	'/search',
	'/messages',
	'/messages/[convo]',
	'/profile/[actor]/feed/[rkey]',
	'/hashtag/[tag]',
	'/profile/[actor]/post/[rkey]/thread',
	'/profile/[actor]/post/[rkey]/[interaction=interaction]',
	'/profile/[actor]/[relation=relation]',
	'/profile/[actor]/lists/[rkey]',
	'/feeds',
	'/lists',
	'/settings'
];
let codeWarmed = false;
function warmCode() {
	if (codeWarmed) return;
	codeWarmed = true;
	const idle = (run: () => void) =>
		'requestIdleCallback' in window ? requestIdleCallback(run, { timeout: 2000 }) : setTimeout(run);
	let index = 0;
	const next = () => {
		const id = ROUTES[index++];
		if (!id) return;
		// One at a time, between frames: parsing a screen's code must not cost a scroll frame.
		void preloadCode(id).then(
			() => idle(next),
			() => idle(next)
		);
	};
	idle(next);
}

/** Load the main tabs in the background once the first screen is up. */
export function warmUp() {
	// The thread and profile screens are needed by the first click, on any connection.
	warmCode();
	if (saveData()) return () => {};
	const steps = [
		() => prefetchHref('/search'),
		() => prefetchHref('/notifications'),
		() => prefetchHref('/messages'),
		() => session.profile && prefetchHref(`/profile/${actorId(session.profile)}`),
		() => prefetchHref('/saved')
	];
	let index = 0;
	let timer = setTimeout(function next() {
		steps[index++]?.();
		if (index < steps.length) timer = setTimeout(next, 250);
	}, 1200);
	return () => clearTimeout(timer);
}
