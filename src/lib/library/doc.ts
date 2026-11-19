import type { AppBskyFeedDefs } from '@atcute/bluesky';

// What is kept of a post for searching it on this device: its words and the few facts
// filters ask about. Posts cannot be edited, so a kept copy never goes out of date; counts,
// labels and media are fetched fresh for the results that are shown.

/** The collections a post can be found in. */
export type Source = 'bookmarks' | 'likes' | 'posts' | 'reposts';
export const SOURCES: Source[] = ['bookmarks', 'likes', 'posts', 'reposts'];

export const IMAGES = 1;
export const VIDEO = 2;
export const REPLY = 4;

export type Doc = {
	uri: string;
	did: string;
	handle: string;
	name?: string;
	text: string;
	/** Descriptions of the post's images or video. */
	alt?: string;
	/** Title and description of a link card. */
	card?: string;
	/** Text of a quoted post, or the name and description of another quoted record. */
	quote?: string;
	langs?: string[];
	tags?: string[];
	/** DIDs of the accounts mentioned. */
	mentions?: string[];
	/** Hosts the post links to. */
	domains?: string[];
	flags: number;
	/** When it was posted, in milliseconds. */
	created: number;
};

type Loose = Record<string, any>;

/** Parts of a post view that say how it stands with the viewer, or that are never shown. */
const DROPPED = new Set(['viewer', 'associated', 'verification', 'pronouns']);
function slim(value: unknown, key = ''): unknown {
	// Records are kept as they were written.
	if (key === 'record' && (value as Loose)?.$type === 'app.bsky.feed.post') return value;
	if (key === 'value') return value;
	if (Array.isArray(value)) return value.map((each) => slim(each));
	if (!value || typeof value !== 'object') return value;
	const out: Loose = {};
	for (const [name, each] of Object.entries(value)) {
		if (DROPPED.has(name) || (name === 'labels' && Array.isArray(each) && !each.length)) continue;
		out[name] = slim(each, name);
	}
	return out;
}
/**
 * A post as it is kept for showing it at once, before it has been fetched again: without
 * the viewer's own standing with it, which is known here and added when it is read.
 */
export const toView = (post: AppBskyFeedDefs.PostView) => slim(post) as AppBskyFeedDefs.PostView;
const join = (parts: unknown[]) =>
	parts.filter((part) => typeof part === 'string' && part.trim()).join('\n') || undefined;
const host = (url: unknown) => {
	try {
		return new URL(String(url)).hostname.toLowerCase().replace(/^www\./, '');
	} catch {
		return undefined;
	}
};

export function toDoc(post: AppBskyFeedDefs.PostView): Doc {
	const record = post.record as Loose;
	const doc: Doc = {
		uri: post.uri,
		did: post.author.did,
		handle: post.author.handle.toLowerCase(),
		text: typeof record.text === 'string' ? record.text : '',
		flags: record.reply ? REPLY : 0,
		created: Date.parse(record.createdAt) || Date.parse(post.indexedAt) || 0
	};
	if (post.author.displayName) doc.name = post.author.displayName;

	const alt: unknown[] = [];
	const card: unknown[] = [];
	const quote: unknown[] = [];
	const domains = new Set<string>();
	const media = (embed?: Loose) => {
		const type = String(embed?.$type ?? '');
		if (type.startsWith('app.bsky.embed.images')) {
			doc.flags |= IMAGES;
			for (const image of embed!.images ?? []) alt.push(image.alt);
		} else if (type.startsWith('app.bsky.embed.video')) {
			doc.flags |= VIDEO;
			alt.push(embed!.alt);
		} else if (type.startsWith('app.bsky.embed.external')) {
			const external = embed!.external ?? {};
			card.push(external.title, external.description);
			const linked = host(external.uri);
			if (linked) domains.add(linked);
		}
	};
	const quoted = (view?: Loose) => {
		if (!view) return;
		quote.push(view.value?.text, view.displayName, view.name, view.description);
		// What the quoted post itself shows is part of what the reader saw.
		for (const inner of view.embeds ?? []) {
			for (const image of inner.images ?? []) quote.push(image.alt);
			quote.push(inner.external?.title);
		}
	};
	const embed = post.embed as Loose | undefined;
	const type = String(embed?.$type ?? '');
	if (type.startsWith('app.bsky.embed.recordWithMedia')) {
		media(embed!.media);
		quoted(embed!.record?.record);
	} else if (type.startsWith('app.bsky.embed.record')) quoted(embed!.record);
	else media(embed);

	const tags = new Set<string>();
	const mentions = new Set<string>();
	for (const tag of record.tags ?? []) if (typeof tag === 'string') tags.add(tag.toLowerCase());
	for (const facet of record.facets ?? [])
		for (const feature of facet.features ?? []) {
			if (typeof feature.tag === 'string') tags.add(feature.tag.toLowerCase());
			if (typeof feature.did === 'string') mentions.add(feature.did);
			const linked = feature.uri && host(feature.uri);
			if (linked) domains.add(linked);
		}

	const langs = (record.langs ?? []).filter((lang: unknown) => typeof lang === 'string');
	if (langs.length) doc.langs = langs.map((lang: string) => lang.toLowerCase());
	if (tags.size) doc.tags = [...tags];
	if (mentions.size) doc.mentions = [...mentions];
	if (domains.size) doc.domains = [...domains];
	const texts = { alt: join(alt), card: join(card), quote: join(quote) };
	if (texts.alt) doc.alt = texts.alt;
	if (texts.card) doc.card = texts.card;
	if (texts.quote) doc.quote = texts.quote;
	return doc;
}
