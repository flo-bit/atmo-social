import { loadPost } from './api.js';
import {
	HOT_DAYS,
	blogPost,
	labelGate,
	hotScore,
	publicationKey,
	publicationOf,
	type BlogPost
} from './records.js';

// Where the Blog page's lists come from. One interface, two sources:
//
// 1. atmo.blog's index, once it answers browsers: public, read-only XRPC with
//    `access-control-allow-origin: *` (see README, "Blog").
// 2. Until then, what other people recently recommended, read from microcosm's public sample
//    of the newest records of a collection. A few dozen posts, no paging.
//
// The method names and the shape live here and nowhere else.

export type IndexList = 'popular' | 'recent';
export type IndexedPost = {
	post: BlogPost;
	/** The author's handle, when the source knows it. */
	handle?: string;
	/** How many accounts recommend it. */
	recommends?: number;
};
export type IndexPage = { items: IndexedPost[]; cursor?: string };
export type IndexSource = (list: IndexList, cursor?: string) => Promise<IndexPage>;

export const ATMO_BLOG = 'https://atmo.blog';
/** The Discover ranking, and the newest posts of publications that allow being discovered. */
export const METHODS: Record<IndexList, string> = {
	popular: 'blog.atmo.index.document.listHot',
	recent: 'blog.atmo.index.document.listDiscover'
};
const PAGE = 30;

type Indexed = { did?: unknown; rkey?: unknown; value?: unknown };
type IndexResponse = {
	records?: (Indexed & { publication?: Indexed; recommendsCount?: unknown })[];
	profiles?: { did?: unknown; handle?: unknown }[];
	cursor?: unknown;
};

/** A page of atmo.blog's index as posts. Records that are not posts in a publication drop out. */
export function parseIndexPage(body: IndexResponse): IndexPage {
	const handles = new Map(
		(body.profiles ?? []).flatMap((profile) =>
			typeof profile.did === 'string' && typeof profile.handle === 'string'
				? [[profile.did, profile.handle] as const]
				: []
		)
	);
	const items = (body.records ?? []).flatMap((record): IndexedPost[] => {
		const { did, rkey, value } = record;
		if (typeof did !== 'string' || typeof rkey !== 'string') return [];
		const key = publicationKey(did, value);
		const source = record.publication;
		if (!key || source?.did !== did || source.rkey !== key) return [];
		const publication = publicationOf(did, key, source.value);
		const post = publication && blogPost(did, rkey, value, publication, source.value);
		if (!post) return [];
		const recommends = record.recommendsCount;
		return [
			{
				post,
				handle: handles.get(did),
				...(typeof recommends === 'number' ? { recommends } : {})
			}
		];
	});
	return {
		items,
		cursor: typeof body.cursor === 'string' && body.cursor ? body.cursor : undefined
	};
}

export const atmoBlogIndex: IndexSource = async (list, cursor) => {
	const search = new URLSearchParams({
		limit: String(PAGE),
		hydratePublication: 'true',
		profiles: 'true'
	});
	if (cursor) search.set('cursor', cursor);
	const response = await fetch(`${ATMO_BLOG}/xrpc/${METHODS[list]}?${search}`, {
		signal: AbortSignal.timeout(8000)
	});
	if (!response.ok) throw new Error('Index unavailable');
	return parseIndexPage((await response.json()) as IndexResponse);
};

const UFOS = 'https://ufos-api.microcosm.blue';
const RECOMMEND = 'site.standard.graph.recommend';
const DOCUMENT =
	/^at:\/\/(did:[a-z]+:[A-Za-z0-9._:%-]+)\/site\.standard\.document\/([a-zA-Z0-9._~-]+)$/;

type Sample = { did?: unknown; record?: { document?: unknown } };

/**
 * Documents by how many other accounts recommend them, from a sample of recommendation
 * records. An author recommending their own post does not count.
 */
export function countRecommends(sample: Sample[]) {
	const by = new Map<string, { did: string; rkey: string; from: Set<string> }>();
	for (const { did, record } of sample) {
		const match = typeof record?.document === 'string' ? DOCUMENT.exec(record.document) : null;
		if (!match || typeof did !== 'string' || did === match[1]) continue;
		const entry = by.get(match[0]) ?? { did: match[1], rkey: match[2], from: new Set() };
		entry.from.add(did);
		by.set(match[0], entry);
	}
	return [...by.values()].map(({ did, rkey, from }) => ({ did, rkey, recommends: from.size }));
}

/** The order of a list: atmo.blog's ranking within its window, or newest first. */
export function order(items: IndexedPost[], list: IndexList, now = Date.now()): IndexedPost[] {
	const age = (item: IndexedPost) => (now - Date.parse(item.post.publishedAt)) / 86_400_000;
	if (list === 'recent')
		return [...items].sort((a, b) => age(a) - age(b) || (a.post.rkey < b.post.rkey ? -1 : 1));
	const score = (item: IndexedPost) => hotScore(item.recommends ?? 0, age(item));
	return items
		.filter((item) => age(item) <= HOT_DAYS)
		.sort((a, b) => score(b) - score(a) || (a.post.rkey < b.post.rkey ? -1 : 1));
}

let sampled: { at: number; posts: Promise<IndexedPost[]> } | undefined;
const sample = () => {
	if (sampled && Date.now() - sampled.at < 5 * 60_000) return sampled.posts;
	const posts = (async () => {
		const response = await fetch(`${UFOS}/records?collection=${RECOMMEND}`, {
			signal: AbortSignal.timeout(10_000)
		});
		if (!response.ok) throw new Error('Could not load posts');
		const counted = countRecommends((await response.json()) as Sample[]).slice(0, 40);
		const loaded = await Promise.all(
			counted.map(async ({ did, rkey, recommends }): Promise<IndexedPost[]> => {
				const found = await loadPost(did, rkey, false).catch(() => null);
				// A publication may ask to be left out of lists like this one.
				const prefs = (found?.publicationValue as { preferences?: { showInDiscover?: unknown } })
					?.preferences;
				if (!found || prefs?.showInDiscover === false) return [];
				// Nor does a post its author put a warning on belong in a list for everyone.
				if (labelGate(found.post.labels).action !== 'allow') return [];
				return [{ post: found.post, handle: found.account.handle, recommends }];
			})
		);
		return loaded.flat();
	})();
	sampled = { at: Date.now(), posts };
	posts.catch(() => (sampled = undefined));
	return posts;
};

export const recommendedSample: IndexSource = async (list) => ({
	items: order(await sample(), list)
});

/** atmo.blog's index when it answers; otherwise, for the rest of the session, the sample. */
let unavailable = false;
export const blogIndex: IndexSource = async (list, cursor) => {
	if (!unavailable) {
		try {
			const page = await atmoBlogIndex(list, cursor);
			// An answer without a single post is not one to show.
			if (cursor || page.items.length) return page;
			unavailable = true;
		} catch {
			// A cursor of the index means nothing to the sample: the list ends there.
			if (cursor) throw new Error('Could not load more posts');
			unavailable = true;
		}
	}
	return recommendedSample(list);
};
