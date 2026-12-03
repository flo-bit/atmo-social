import { parseArticle, type Publication } from '@atmo-dev/kit/articles-data';
import { SvelteSet } from 'svelte/reactivity';
import { resolveDid } from '#lib/api.js';
import { pdsOf } from '#lib/pages/data.js';
import { Pager, pager } from '#lib/state/pager.svelte.js';
import type { BlogLink } from './links.js';
import type { Body } from './body.js';
import { measureImages, type Dimensions } from './images.js';
import {
	DOCUMENT_COLLECTION,
	PUBLICATION_COLLECTION,
	SETTINGS_COLLECTION,
	blogPost,
	isBridged,
	parseInline,
	publicationKey,
	publicationOf,
	selfLabels,
	type BlogPost,
	type Inline
} from './records.js';

// Posts and publications read from their authors' own repositories. Public reads only.

const SLINGSHOT = 'https://slingshot.microcosm.blue/xrpc';
const CONSTELLATION = 'https://constellation.microcosm.blue';

export type Account = { did: string; handle?: string; pds: string };
type Listed = { uri: string; value: unknown };

async function json<T>(url: string, timeout = 10_000): Promise<T | undefined> {
	const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
	// A record or account that is not there.
	if (response.status === 400 || response.status === 404) return undefined;
	if (!response.ok) throw new Error('Could not load this');
	return (await response.json()) as T;
}

const accounts = new Map<string, Promise<Account>>();
/** A handle or DID as an account and the server its records are on. */
export function loadAccount(actor: string): Promise<Account> {
	const key = actor.replace(/^@/, '').toLowerCase();
	let hit = accounts.get(key);
	if (!hit) {
		hit = (async () => {
			// One request for all three; the slower way when that service is away.
			const found = await json<Account>(
				`${SLINGSHOT}/com.bad-example.identity.resolveMiniDoc?identifier=${encodeURIComponent(key)}`,
				5000
			).catch(() => undefined);
			if (found?.did && /^https:\/\//.test(found.pds ?? ''))
				return { did: found.did, handle: found.handle, pds: found.pds.replace(/\/$/, '') };
			const did = await resolveDid(key);
			return { did, handle: key.startsWith('did:') ? undefined : key, pds: await pdsOf(did) };
		})();
		hit.catch(() => accounts.delete(key));
		accounts.set(key, hit);
	}
	return hit;
}

const record = async (account: Account, collection: string, rkey: string) =>
	(
		await json<{ value?: unknown }>(
			`${account.pds}/xrpc/com.atproto.repo.getRecord?${new URLSearchParams({ repo: account.did, collection, rkey })}`
		)
	)?.value;

async function list(account: Account, collection: string, cursor?: string, limit = 50) {
	const search = new URLSearchParams({ repo: account.did, collection, limit: String(limit) });
	if (cursor) search.set('cursor', cursor);
	const page = await json<{ records?: Listed[]; cursor?: string }>(
		`${account.pds}/xrpc/com.atproto.repo.listRecords?${search}`
	);
	return { records: page?.records ?? [], cursor: page?.records?.length ? page.cursor : undefined };
}

const rkeyOf = (uri: string) => uri.split('/').pop() ?? '';

type Publications = Map<string, { publication: Publication; value: unknown }>;
const publicationLists = new Map<string, Promise<Publications>>();
/** Every publication of an account that is a blog, by rkey. */
export function loadPublications(account: Account): Promise<Publications> {
	let hit = publicationLists.get(account.did);
	if (!hit) {
		hit = (async () => {
			const found: Publications = new Map();
			if (isBridged(account.handle, account.pds)) return found;
			let cursor: string | undefined;
			for (let page = 0; page < 5; page++) {
				const next = await list(account, PUBLICATION_COLLECTION, cursor, 100);
				for (const { uri, value } of next.records) {
					const publication = publicationOf(account.did, rkeyOf(uri), value);
					if (publication) found.set(publication.rkey, { publication, value });
				}
				cursor = next.cursor;
				if (!cursor) break;
			}
			return found;
		})();
		hit.catch(() => publicationLists.delete(account.did));
		publicationLists.set(account.did, hit);
	}
	return hit;
}

/**
 * Where an author lets their posts made elsewhere be shown. When it cannot be found out, the
 * answer is their site: an unreachable server is not permission to show somebody's work.
 */
export async function loadInline(account: Account): Promise<Inline> {
	try {
		const value = await record(account, SETTINGS_COLLECTION, 'self');
		return parseInline((value as { inline?: unknown } | undefined)?.inline);
	} catch {
		return 'here';
	}
}

export type LoadedPost = {
	account: Account;
	post: BlogPost;
	publication: Publication;
	/** The author's say over posts made elsewhere. */
	inline: Inline;
	/** The document record, for the body. */
	value: unknown;
	publicationValue: unknown;
};

/**
 * One post with its publication; null when the record is not a post in a publication. Lists
 * pass `settings: false`: the author's setting only matters where the text is shown.
 */
export async function loadPost(
	actor: string,
	rkey: string,
	settings = true
): Promise<LoadedPost | null> {
	const account = await loadAccount(actor);
	// Bridged accounts mirror other networks' pages; they are not blogs here.
	if (isBridged(account.handle, account.pds)) return null;
	const value = await record(account, DOCUMENT_COLLECTION, rkey);
	const key = publicationKey(account.did, value);
	if (!key) return null;
	const [publicationValue, inline] = await Promise.all([
		record(account, PUBLICATION_COLLECTION, key),
		settings ? loadInline(account) : ('readers' as const)
	]);
	const publication = publicationOf(account.did, key, publicationValue);
	const post = publication && blogPost(account.did, rkey, value, publication, publicationValue);
	return post ? { account, post, publication, inline, value, publicationValue } : null;
}

/**
 * The size of a post's cover, so that the title under it does not move when the image
 * arrives. Asked for only once the post may be shown: measuring loads the picture.
 */
export async function coverSize(did: string, cid: string): Promise<Dimensions | null> {
	return (await measureImages(did, [cid], 800))[cid] ?? null;
}

export type PostBody = { body: Body; sizes: Record<string, Dimensions> };

/** The text of a loaded post, with the sizes of its images. Null: nothing of it can be shown. */
export async function loadBody({ account, post, publication, value }: LoadedPost) {
	const { did } = account;
	// The parser and the renderer are only needed where a post is read, not for its card.
	const { externalBody, markdownBody } = await import('./body.js');
	if (publication.url) {
		const body = await externalBody(value, did, post.description);
		if (!body) return null;
		const measured = await measureImages(did, [
			...(post.cover ? [post.cover] : []),
			...body.unsized
		]);
		// A measured size is real pixels; the record's may be proportions only.
		return { body, sizes: { ...body.sizes, ...measured } } satisfies PostBody;
	}
	const article = parseArticle(did, post.rkey, value);
	if (!article) return null;
	const body = await markdownBody(article);
	const sizes = await measureImages(did, body.images);
	return { body, sizes } satisfies PostBody;
}

type Linking = { linking_records?: { did?: string; rkey?: string }[] };

/**
 * The post behind a link that names only its publication's address and a path. The
 * publication is whichever record gives that address as its own; when accounts disagree about
 * whose it is, nobody is believed and the link stays a link.
 */
async function lookUp(link: BlogLink): Promise<LoadedPost | null> {
	if (link.actor !== undefined) return loadPost(link.actor, link.rkey);
	const search = new URLSearchParams({
		target: link.site,
		collection: PUBLICATION_COLLECTION,
		path: '.url'
	});
	const found = await json<Linking>(`${CONSTELLATION}/links?${search}`);
	const owners = new Set((found?.linking_records ?? []).flatMap((entry) => entry.did ?? []));
	if (owners.size !== 1) return null;
	const [did] = owners;
	const same = (post: LoadedPost | null) =>
		post && post.publication.url?.replace(/\/+$/, '') === link.site && pathOf(post) === link.path
			? post
			: null;
	if (link.rkey) return same(await loadPost(did, link.rkey));
	// Only the path is known: look through the account's recent documents for it.
	const account = await loadAccount(did);
	let cursor: string | undefined;
	for (let page = 0; page < 3; page++) {
		const next = await list(account, DOCUMENT_COLLECTION, cursor, 100);
		const hit = next.records.find(
			({ value }) => (value as { path?: unknown } | null)?.path === link.path
		);
		if (hit) return same(await loadPost(did, rkeyOf(hit.uri)));
		cursor = next.cursor;
		if (!cursor) break;
	}
	return null;
}

const found = new Map<string, Promise<LoadedPost | null>>();
/** `findPost`, once a session for each link: a card scrolled past again asks nothing. */
export function findPost(link: BlogLink): Promise<LoadedPost | null> {
	const key = link.site ? `${link.site}${link.path}` : `${link.actor}/${link.rkey}`;
	let hit = found.get(key);
	if (!hit) {
		if (found.size > 500) found.clear();
		hit = lookUp(link);
		// A failure is asked about again; an answer, also "not a post", is kept.
		hit.catch(() => found.get(key) === hit && found.delete(key));
		found.set(key, hit);
	}
	return hit;
}

const pathOf = (post: LoadedPost) => (post.value as { path?: unknown } | null)?.path;

/** An account's posts, newest first, a page of its documents at a time. */
export const postList = (did: string) =>
	pager(
		`blog:posts:${did}`,
		() =>
			new Pager<BlogPost>(
				async (cursor) => {
					const account = await loadAccount(did);
					const publications = await loadPublications(account);
					// Documents outside a publication (mirrored web pages, by the thousand on some
					// accounts) are not posts: without a publication there is nothing to look for,
					// and a run of pages without a post ends the list.
					if (!publications.size) return { items: [] };
					const items: BlogPost[] = [];
					let next = cursor;
					for (let page = 0; page < 4 && !items.length; page++) {
						const found = await list(account, DOCUMENT_COLLECTION, next);
						for (const { uri, value } of found.records) {
							const entry = publications.get(publicationKey(account.did, value) ?? '');
							const post =
								entry && blogPost(account.did, rkeyOf(uri), value, entry.publication, entry.value);
							if (post) items.push(post);
						}
						next = found.cursor;
						if (!next) break;
					}
					return { items, cursor: items.length ? next : undefined };
				},
				(post) => post.rkey
			)
	);

export type LoadedPublication = {
	account: Account;
	publication: Publication;
	/** The publication record. */
	value: unknown;
	/** What its author declared about it. */
	labels: string[];
};

const publicationReads = new Map<string, Promise<LoadedPublication | null>>();
/** One publication from its author's server; null when the record is not a blog's. */
export function loadPublication(actor: string, rkey: string): Promise<LoadedPublication | null> {
	const key = `${actor.toLowerCase()}/${rkey}`;
	let hit = publicationReads.get(key);
	if (!hit) {
		if (publicationReads.size > 200) publicationReads.clear();
		hit = (async () => {
			const account = await loadAccount(actor);
			// Bridged accounts mirror other networks' pages; they are not blogs here.
			if (isBridged(account.handle, account.pds)) return null;
			const value = await record(account, PUBLICATION_COLLECTION, rkey);
			const publication = publicationOf(account.did, rkey, value);
			return publication ? { account, publication, value, labels: selfLabels(value) } : null;
		})();
		hit.catch(() => publicationReads.get(key) === hit && publicationReads.delete(key));
		publicationReads.set(key, hit);
	}
	return hit;
}

type DocumentPage = { records: Listed[]; cursor?: string };
/** Pages of an account's documents read for one page of a publication's posts, at most. */
export const PUBLICATION_READS = 6;

/**
 * The next posts of one publication. An account's documents are listed newest first, every
 * publication's together, so pages are read until one has a post of this publication: at
 * most `PUBLICATION_READS` of them a step, never the whole collection up front. When a step
 * ends without one and there are more documents, it says so (`paused`) and gives the place to
 * go on from: the list is not over, and is not called empty.
 */
export async function publicationPage(
	read: (cursor?: string) => Promise<DocumentPage>,
	toPost: (entry: Listed) => BlogPost | null,
	cursor?: string,
	reads = PUBLICATION_READS
): Promise<{ items: BlogPost[]; cursor?: string; paused: boolean }> {
	const items: BlogPost[] = [];
	let next = cursor;
	for (let page = 0; page < reads && !items.length; page++) {
		const found = await read(next);
		for (const entry of found.records) {
			const post = toPost(entry);
			if (post) items.push(post);
		}
		next = found.cursor;
		if (!next) break;
	}
	return { items, cursor: next, paused: !items.length && !!next };
}

/** Publications whose list stopped at a long stretch of other documents, to be asked on. */
const paused = new SvelteSet<string>();
export const publicationPaused = (did: string, rkey: string) => paused.has(`${did}/${rkey}`);

/** A publication's posts, newest first. */
export const publicationPosts = (did: string, rkey: string) =>
	pager(
		`blog:publication:${did}/${rkey}`,
		() =>
			new Pager<BlogPost>(
				async (cursor) => {
					const found = await loadPublication(did, rkey);
					if (!found) return { items: [] };
					const { account, publication, value } = found;
					const page = await publicationPage(
						(at) => list(account, DOCUMENT_COLLECTION, at),
						(entry) => blogPost(account.did, rkeyOf(entry.uri), entry.value, publication, value),
						cursor
					);
					if (page.paused) paused.add(`${did}/${rkey}`);
					else paused.delete(`${did}/${rkey}`);
					return page;
				},
				(post) => post.rkey
			)
	);

/**
 * The newest posts of one publication, from the first page of its account's documents: for
 * the reader's subscriptions, where many publications are read at once.
 */
export async function recentPosts(did: string, rkey: string, most = 5): Promise<BlogPost[]> {
	const found = await loadPublication(did, rkey);
	if (!found) return [];
	const { account, publication, value } = found;
	const page = await list(account, DOCUMENT_COLLECTION, undefined, 50);
	return page.records
		.flatMap(
			(entry) => blogPost(account.did, rkeyOf(entry.uri), entry.value, publication, value) ?? []
		)
		.slice(0, most);
}
