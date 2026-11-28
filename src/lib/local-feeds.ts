import type { AppBskyFeedDefs } from '@atcute/bluesky';

type FeedItem = AppBskyFeedDefs.FeedViewPost;

/** Where a device feed takes its posts from. */
export type LocalFeedSource = (
	| { type: 'following' }
	| { type: 'feed'; uri: string }
	| { type: 'list'; uri: string }
	/** Posts by one account, without its replies. */
	| { type: 'author'; actor: string }
	| { type: 'search'; q: string; sort: 'top' | 'latest' }
) & {
	/** How much of a mix comes from here: this number over the sum of all sources'. 1 when left out. */
	weight?: number;
};

export const MAX_SOURCES = 10;

/**
 * A feed made on this device: posts from one or more sources, narrowed by a few rules.
 * Several sources are mixed, each keeping its own order and taking turns by weight.
 * It is worked out in the browser when opened and is not visible to other apps.
 */
export type LocalFeed = {
	id: string;
	name: string;
	sources: LocalFeedSource[];
	/** Keep posts containing any of these words or phrases. */
	include?: string[];
	/** Drop posts containing any of these. */
	exclude?: string[];
	/** Keep only posts with images, with video, or with either. */
	media?: 'images' | 'video' | 'any';
	languages?: string[];
	minLikes?: number;
	/** False leaves replies out. */
	replies?: boolean;
	/** False leaves reposts out. */
	reposts?: boolean;
	/** Sorts what a single source gives; a mix keeps each source's own order. */
	order?: 'latest' | 'top';
	/** Comes before the account's pinned feeds on the home screen. */
	first?: boolean;
	/** Changes with every edit, so lists built from an older version are not reused. */
	rev: number;
};

const fail = (message: string): never => {
	throw new Error(message);
};

function words(value: unknown, name: string): string[] | undefined {
	if (value === undefined || value === null) return undefined;
	if (!Array.isArray(value) || value.some((word) => typeof word !== 'string'))
		fail(`${name} must be a list of words.`);
	const list = (value as string[])
		.map((word) => word.trim())
		.filter(Boolean)
		.slice(0, 30);
	return list.length ? list : undefined;
}

function source(value: unknown): LocalFeedSource {
	const input = (value ?? {}) as Record<string, unknown>;
	const weight = Number(input.weight);
	const place = sourcePlace(input);
	return weight > 0 && Number.isFinite(weight) ? { ...place, weight } : place;
}

function sourcePlace(input: Record<string, unknown>): LocalFeedSource {
	switch (input.type) {
		case 'following':
			return { type: 'following' };
		case 'feed':
		case 'list':
			if (typeof input.uri !== 'string' || !input.uri.startsWith('at://'))
				fail(`A ${input.type} source needs its at:// address as uri.`);
			return { type: input.type, uri: input.uri as string };
		case 'author':
			if (typeof input.actor !== 'string' || !input.actor.trim())
				fail('An author source needs a handle, actor.');
			return { type: 'author', actor: (input.actor as string).trim().replace(/^@/, '') };
		case 'search':
			if (typeof input.q !== 'string' || !input.q.trim()) fail('A search source needs a query, q.');
			return {
				type: 'search',
				q: (input.q as string).trim(),
				sort: input.sort === 'top' ? 'top' : 'latest'
			};
		default:
			return fail('A source is following, feed, list, author or search.');
	}
}

/** Checks a feed that came from outside (storage, or a request to create one). */
export function normaliseLocalFeed(value: unknown): Omit<LocalFeed, 'id' | 'rev'> {
	const input = (value ?? {}) as Record<string, unknown>;
	if (typeof input.name !== 'string' || !input.name.trim()) fail('The feed needs a name.');
	if (!Array.isArray(input.sources) || !input.sources.length || input.sources.length > MAX_SOURCES)
		fail('The feed needs one to ten sources.');
	if (input.media !== undefined && !['images', 'video', 'any'].includes(input.media as string))
		fail('media is images, video or any.');
	if (input.minLikes !== undefined && !(Number(input.minLikes) >= 0)) fail('minLikes is a number.');
	return {
		name: (input.name as string).trim().slice(0, 40),
		sources: (input.sources as unknown[]).map(source),
		include: words(input.include, 'include'),
		exclude: words(input.exclude, 'exclude'),
		media: input.media as LocalFeed['media'],
		languages: words(input.languages, 'languages')?.map((code) => code.toLowerCase()),
		minLikes: input.minLikes === undefined ? undefined : Number(input.minLikes),
		replies: input.replies === false ? false : undefined,
		reposts: input.reposts === false ? false : undefined,
		order: input.order === 'top' ? 'top' : input.order === 'latest' ? 'latest' : undefined,
		first: input.first === true ? true : undefined
	};
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A word matches whole; "art" does not match "party". */
const finder = (list: string[]) =>
	new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map(escape).join('|')})(?![\\p{L}\\p{N}])`, 'iu');

type Embed = {
	$type?: string;
	images?: { alt?: string }[];
	alt?: string;
	external?: { title?: string; description?: string };
	media?: Embed;
};

/** Everything a post says: its text, image descriptions and link card. */
function said(item: FeedItem): string {
	const record = item.post.record as { text?: string };
	const outer = (item.post.embed ?? {}) as Embed;
	const embed = outer.media ?? outer;
	return [
		record.text,
		...(embed.images ?? []).map((image) => image.alt),
		embed.alt,
		embed.external?.title,
		embed.external?.description
	]
		.filter(Boolean)
		.join('\n');
}

function mediaOf(item: FeedItem): 'images' | 'video' | undefined {
	const outer = (item.post.embed ?? {}) as Embed;
	const type = (outer.media ?? outer).$type ?? '';
	return type.includes('images') ? 'images' : type.includes('video') ? 'video' : undefined;
}

/** What a feed keeps, without its name and identity. */
export type FeedRules = Omit<LocalFeed, 'id' | 'rev' | 'name' | 'first'>;

/** Whether a post belongs in the feed. */
export function matchesLocalFeed(feed: FeedRules, item: FeedItem): boolean {
	const record = item.post.record as { reply?: unknown; langs?: string[] };
	if (feed.replies === false && record.reply) return false;
	if (feed.reposts === false && item.reason?.$type === 'app.bsky.feed.defs#reasonRepost')
		return false;
	if (feed.minLikes && (item.post.likeCount ?? 0) < feed.minLikes) return false;
	if (feed.media) {
		const media = mediaOf(item);
		if (!media || (feed.media !== 'any' && media !== feed.media)) return false;
	}
	if (feed.languages?.length) {
		const langs = (record.langs ?? []).map((code) => code.toLowerCase().split('-')[0]);
		if (!langs.some((code) => feed.languages!.includes(code))) return false;
	}
	if (feed.include?.length || feed.exclude?.length) {
		const text = said(item);
		if (feed.include?.length && !finder(feed.include).test(text)) return false;
		if (feed.exclude?.length && finder(feed.exclude).test(text)) return false;
	}
	return true;
}

/** Whether two sources take their posts from the same place. */
export const sameSource = (a: LocalFeedSource, b: LocalFeedSource) => sourceId(a) === sourceId(b);
const sourceId = (source: LocalFeedSource) =>
	Object.entries(source)
		.filter(([name]) => name !== 'weight')
		.map(([, value]) => value)
		.join('|');

/** What a source is called, given the names of feeds and lists that are known. */
export function sourceLabel(entry: LocalFeedSource, names: Record<string, string> = {}): string {
	switch (entry.type) {
		case 'following':
			return 'Following';
		case 'search':
			return `“${entry.q}”`;
		case 'author':
			return `@${entry.actor}`;
		default:
			return names[entry.uri] ?? `a ${entry.type}`;
	}
}

/** One line saying what the feed shows, for lists of feeds. */
export function describeLocalFeed(
	feed: Omit<LocalFeed, 'id' | 'rev'>,
	names: Record<string, string> = {}
): string {
	const parts = [feed.sources.map((entry) => sourceLabel(entry, names)).join(' + ')];
	if (feed.include) parts.push(`with ${feed.include.join(', ')}`);
	if (feed.exclude) parts.push(`without ${feed.exclude.join(', ')}`);
	if (feed.media) parts.push(feed.media === 'any' ? 'media only' : `${feed.media} only`);
	if (feed.languages) parts.push(feed.languages.join(', '));
	if (feed.minLikes) parts.push(`${feed.minLikes}+ likes`);
	if (feed.replies === false) parts.push('no replies');
	if (feed.reposts === false) parts.push('no reposts');
	if (feed.order === 'top' && feed.sources.length === 1) parts.push('most liked first');
	return parts.join(' · ');
}
