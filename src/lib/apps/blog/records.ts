import {
	DOCUMENT_COLLECTION,
	MARKDOWN_CONTENT,
	PUBLICATION_COLLECTION,
	documentPath,
	documentPublication,
	parseAnyPublication,
	parseExternalDocument,
	publicationUrl,
	type ArticleSummary,
	type Publication
} from '@atmo-dev/kit/articles-data';

// standard.site publications and documents, as this app shows them. Pure: no requests.

export { DOCUMENT_COLLECTION, PUBLICATION_COLLECTION };
/** An author's settings on atmo.blog; `inline` is their say over where their posts are shown. */
export const SETTINGS_COLLECTION = 'blog.atmo.settings';

const RKEY = /^[a-zA-Z0-9._~-]{1,512}$/;

/** A post in a list or on a card. */
export type BlogPost = ArticleSummary & {
	did: string;
	/** Its page on its own site, which is where it lives. */
	url: string;
	publicationName: string;
	/** CID of the publication's icon. */
	publicationIcon?: string;
	/** Made in another app, in a publication with a site of its own; not written on atmo.blog. */
	elsewhere: boolean;
	/** Its content is in a format the reader can show. */
	readable: boolean;
	/** What its author declared about it and its publication. */
	labels: string[];
};

const contentType = (value: unknown) => {
	const type = (value as { content?: { $type?: unknown } } | null)?.content?.$type;
	return typeof type === 'string' ? type : '';
};

/**
 * The content formats standard-reader's renderer reads, by name. Written out so that lists and
 * cards need not load the renderer to say whether a post opens here; a test holds this list to
 * the renderer's own.
 */
export const READABLE_FORMATS: ReadonlySet<string> = new Set([
	'pub.leaflet.content',
	'pub.leaflet.document',
	'blog.pckt.content',
	'app.offprint.content',
	'org.blocknote.document#content',
	'ca.justexe.fables.blocks',
	'blog.skypress.content.gutenberg',
	'pub.oxa.document.document',
	'com.wss.content.rich-text',
	'blog.afterword.content',
	'is.logue.content',
	'site.standard.content.markdown',
	'actor.rpg.news#markdown',
	'app.blento.markdown',
	'app.wtr.content.markdown',
	'at.unthread.content',
	'com.pricelessmisc.content.markdown',
	'com.scanash.content.markdown',
	'dev.disnet.blog.content.markdown',
	'download.darkworld.content.markdown#markdown',
	'me.tompscanlan.content.markdown',
	'net.commoninternet.lichen.content.markdown',
	'pub.lemma.blog.entry',
	'rip.nate.content.markdown',
	'site.standard.document#markdown',
	'at.markpub.markdown',
	'at.markpub.text',
	'site.mochott.article',
	'site.mochott.article#tiptapDocument'
]);

/** Whether a document made in another app is in a format the renderer reads. By name only. */
export const readableElsewhere = (value: unknown) => READABLE_FORMATS.has(contentType(value));

/** `com.atproto.label.defs#selfLabels` values of a record. */
export function selfLabels(record: unknown): string[] {
	const labels = (record as { labels?: { $type?: unknown; values?: unknown } } | null)?.labels;
	if (!labels || typeof labels !== 'object') return [];
	if (labels.$type !== undefined && labels.$type !== 'com.atproto.label.defs#selfLabels') return [];
	if (!Array.isArray(labels.values)) return [];
	const found = new Set<string>();
	for (const entry of labels.values) {
		const value = (entry as { val?: unknown } | null)?.val;
		if (typeof value === 'string' && value.trim()) found.add(value.trim().toLowerCase());
	}
	return [...found];
}

const HIDE = new Set(['!takedown', '!hide', 'dmca-violation', 'doxxing']);
const WARN: Record<string, string> = {
	porn: 'Adult content',
	sexual: 'Suggestive content',
	nudity: 'Nudity',
	'graphic-media': 'Graphic media',
	gore: 'Graphic media',
	spoiler: 'Spoiler',
	'!warn': 'Content warning'
};

/** What a post's own labels ask for: nothing, a warning to click through, or not shown. */
export function labelGate(labels: readonly string[]): {
	action: 'allow' | 'warn' | 'hide';
	reasons: string[];
} {
	if (labels.some((label) => HIDE.has(label))) return { action: 'hide', reasons: [] };
	const reasons = [...new Set(labels.flatMap((label) => WARN[label] ?? []))];
	return { action: reasons.length ? 'warn' : 'allow', reasons };
}

/** Any of an account's publications that is a blog, from its record. */
export const publicationOf = (did: string, rkey: string, value: unknown): Publication | null =>
	parseAnyPublication(did, rkey, value);

/** The rkey of the author's own publication a document belongs to. */
export const publicationKey = (did: string, value: unknown) => {
	const key = documentPublication(did, value);
	return key && RKEY.test(key) ? key : undefined;
};

/**
 * Labels that keep a post out of lists made for everyone, as on atmo.blog (its
 * `shouldExcludeFromPublicFeeds`), whatever the reader's own settings say.
 */
const UNLISTED = new Set([...HIDE, 'porn', 'sexual', 'nudity', 'graphic-media', 'gore', '!warn']);
export const unlisted = (labels: readonly string[]) => labels.some((label) => UNLISTED.has(label));

/** Bridgy Fed's accounts mirror other networks' pages: not blogs here, as on atmo.blog. */
export const isBridged = (handle: string | undefined, pds: string | undefined) =>
	pds?.replace(/\/+$/, '') === 'https://atproto.brid.gy' || /(?:^|\.)brid\.gy$/i.test(handle ?? '');

/**
 * A document in one of its author's publications. Documents whose `site` is a plain web
 * address (pages mirrored by bridges, mostly) belong to no publication and are not posts here.
 *
 * Its address is its publication's plus the document's `path`, on atmo.blog as elsewhere.
 * `listing`: the record comes from an index that leaves the content out, so whether it can be
 * read here is not known; it counts as readable, and the reader finds out.
 */
export function blogPost(
	did: string,
	rkey: string,
	value: unknown,
	publication: Publication,
	publicationValue?: unknown,
	options: { listing?: boolean } = {}
): BlogPost | null {
	if (publicationKey(did, value) !== publication.rkey) return null;
	const record = value as { path?: unknown; content?: { $type?: unknown; text?: unknown } };
	const elsewhere = !!publication.url;
	const post = parseExternalDocument(
		rkey,
		// atmo.blog's documents have always been at `/article/{rkey}` below their publication.
		elsewhere || (typeof record.path === 'string' && record.path.startsWith('/'))
			? value
			: { ...record, path: documentPath(rkey) },
		elsewhere ? publication : { ...publication, url: publicationUrl(did, publication.rkey) }
	);
	const content = record.content;
	const readable =
		options.listing && content === undefined
			? true
			: elsewhere
				? readableElsewhere(value)
				: content?.$type === MARKDOWN_CONTENT && typeof content.text === 'string';
	// A document in an atmo.blog publication that is not Markdown has no page there either.
	if (!post?.url || (!elsewhere && !readable)) return null;
	return {
		...post,
		url: post.url,
		did,
		elsewhere,
		readable,
		publicationName: publication.name,
		...(publication.icon ? { publicationIcon: publication.icon } : {}),
		labels: [...new Set([...selfLabels(value), ...selfLabels(publicationValue)])]
	};
}

export { MARKDOWN_CONTENT };
export { hostOf, readerHref, type BlogLink } from './links.js';

/** Where an author lets their posts be shown: atmo.blog's `inline` setting. */
export type Inline = 'readers' | 'here' | 'all';
/** `here` is the author's "never": their posts always open on their own site. */
export const parseInline = (value: unknown): Inline =>
	value === 'here' || value === 'all' ? value : 'readers';

/** The reader's choice of where posts open, kept on this device. */
export type OpenIn = 'here' | 'site';

/**
 * Whether the reader may show a post's text: a readable format and, for a post made in
 * another app, no opt-out by its author. This is atmo.blog's rule, except that here the
 * reader's choice needs no sign-in: it is kept on the device, not in a cookie a server reads.
 * Posts written on atmo.blog are not covered by the setting there either.
 */
export const showsText = (post: Pick<BlogPost, 'readable' | 'elsewhere'>, author: Inline) =>
	post.readable && !(post.elsewhere && author === 'here');

/**
 * Whether a link to a post leads to the reader: the reader's choice, for a post whose text
 * can be shown. Where the author's setting is not known (`author` left out), the reader page
 * finds it out and shows only the way to the post's site.
 */
export const opensHere = (
	post: Pick<BlogPost, 'readable' | 'elsewhere'>,
	choice: OpenIn,
	author: Inline = 'readers'
) => choice === 'here' && showsText(post, author);

/** How far back the fallback ranking looks, and atmo.blog's Discover. */
export const HOT_DAYS = 30;
/**
 * atmo.blog's ranking: recommendations, fading with age. A post needs about three times as
 * many after two days, and eight times as many after a week, to hold the place it had new.
 */
export const hotScore = (recommends: number, ageDays: number) =>
	recommends / Math.pow(Math.max(ageDays, 0) + 2, 1.5);
