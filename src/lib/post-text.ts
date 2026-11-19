import { recordHref } from '#lib/util/uri.js';

type Facet = {
	index?: { byteStart?: number; byteEnd?: number };
	features?: { $type?: string; uri?: string }[];
};
type Actor = { did: string; handle?: string };
type RecordView = { uri?: string; author?: Actor; creator?: Actor };

const LINK = 'app.bsky.richtext.facet#link';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function parse(url: string): URL | undefined {
	try {
		const parsed = new URL(url);
		return /^https?:$/.test(parsed.protocol) ? parsed : undefined;
	} catch {
		/* not a URL */
	}
}
const path = (url: URL) => decodeURIComponent(url.pathname).replace(/\/+$/, '').toLowerCase();
const page = (url: URL) => url.hostname.replace(/^www\./, '') + path(url) + url.search;

/** Whether a link leads to what the embed already shows. */
function shown(link: URL, embed: any): boolean {
	const type = String(embed?.$type ?? '');
	if (type === 'app.bsky.embed.recordWithMedia#view')
		return shown(link, embed.media) || quoted(link, embed.record?.record);
	if (type === 'app.bsky.embed.record#view') return quoted(link, embed.record);
	if (type !== 'app.bsky.embed.external#view') return false;
	const card = parse(embed.external?.uri ?? '');
	return !!card && page(card) === page(link);
}
/** A link to a record on any app that uses the usual paths, whatever its domain. */
function quoted(link: URL, record: RecordView | undefined): boolean {
	if (!record?.uri) return false;
	const actor = record.author ?? record.creator;
	return [recordHref(record.uri), actor && recordHref(record.uri, actor)].some(
		(href) => href && decodeURIComponent(href).toLowerCase() === path(link)
	);
}

/**
 * A post's text without a closing link to what its embed shows: the address of its link
 * card, or of the post it quotes.
 */
export function withoutEmbedLink(
	text: string | undefined,
	facets: unknown,
	embed: unknown
): { text: string; facets: unknown } {
	const kept = { text: text ?? '', facets };
	if (!text || !embed) return kept;
	const end = encoder.encode(text.trimEnd()).length;
	const list: Facet[] = Array.isArray(facets) ? facets : [];
	const last = list.find(
		(facet) => facet.index?.byteEnd === end && facet.features?.some((f) => f.$type === LINK)
	);
	let start = last?.index?.byteStart;
	let url = last?.features?.find((f) => f.$type === LINK)?.uri;
	if (!last) {
		// Some apps write the address without marking it as a link.
		const plain = /(?:^|\s)(https?:\/\/\S+)$/.exec(text.trimEnd())?.[1];
		if (!plain) return kept;
		start = end - encoder.encode(plain).length;
		url = plain;
	}
	const link = url && parse(url);
	if (start === undefined || !link || !shown(link, embed)) return kept;
	return {
		text: decoder.decode(encoder.encode(text).slice(0, start)).trimEnd(),
		facets: last ? list.filter((facet) => facet !== last) : facets
	};
}
