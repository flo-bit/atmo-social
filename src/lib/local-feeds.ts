import type { AppBskyFeedDefs } from '@atcute/bluesky';

type FeedItem = AppBskyFeedDefs.FeedViewPost;

/** Where a device feed takes its posts from. */
export type LocalFeedSource =
	| { type: 'following' }
	| { type: 'feed'; uri: string }
	| { type: 'list'; uri: string }
	/** Posts by one account, without its replies. */
	| { type: 'author'; actor: string }
	| { type: 'search'; q: string; sort: 'top' | 'latest' };

/**
 * A feed made on this device: posts from one or more sources, narrowed by a few rules.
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
	order?: 'latest' | 'top';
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
	if (!Array.isArray(input.sources) || !input.sources.length || input.sources.length > 5)
		fail('The feed needs one to five sources.');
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
		order: input.order === 'top' ? 'top' : input.order === 'latest' ? 'latest' : undefined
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
export type FeedRules = Omit<LocalFeed, 'id' | 'rev' | 'name'>;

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

/** One line saying what the feed shows, for lists of feeds. */
export function describeLocalFeed(feed: Omit<LocalFeed, 'id' | 'rev'>): string {
	const parts = [
		feed.sources
			.map((entry) =>
				entry.type === 'search'
					? `“${entry.q}”`
					: entry.type === 'following'
						? 'Following'
						: entry.type === 'author'
							? `@${entry.actor}`
							: `a ${entry.type}`
			)
			.join(' + ')
	];
	if (feed.include) parts.push(`with ${feed.include.join(', ')}`);
	if (feed.exclude) parts.push(`without ${feed.exclude.join(', ')}`);
	if (feed.media) parts.push(feed.media === 'any' ? 'media only' : `${feed.media} only`);
	if (feed.languages) parts.push(feed.languages.join(', '));
	if (feed.minLikes) parts.push(`${feed.minLikes}+ likes`);
	if (feed.replies === false) parts.push('no replies');
	if (feed.reposts === false) parts.push('no reposts');
	if (feed.order === 'top') parts.push('most liked first');
	return parts.join(' · ');
}
