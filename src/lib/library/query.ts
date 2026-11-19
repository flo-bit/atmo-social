import { readQuery, tokenize } from '../search-query.js';
import { IMAGES, REPLY, VIDEO, type Doc } from './doc.js';

// Searching kept posts: the filters of search-query.ts, answered from what is on this
// device, and the remaining words looked for in everything a post shows.

/** A kept post as it is held in memory: its facts, and all its words as one string. */
export type Entry = Omit<Doc, 'text' | 'alt' | 'card' | 'quote' | 'name'> & { hay: string };

/** Lowercase and without accents, so `cafe` finds `Café`. */
export const fold = (text: string) =>
	text
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();

export function entryOf(doc: Doc): Entry {
	const { text, alt, card, quote, name, ...facts } = doc;
	const parts = [text, alt, card, quote, name, `@${doc.handle}`, ...(doc.domains ?? [])];
	return { ...facts, hay: fold(parts.filter(Boolean).join('\n')) };
}

const WORD = /[\p{L}\p{N}]/u;
// Scripts written without spaces cannot be matched at the start of a word.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** Whether `term` occurs in `hay`; ordinary words must begin a word (`cat` finds `cats`). */
function occurs(hay: string, term: string, anywhere: boolean): boolean {
	let at = hay.indexOf(term);
	if (anywhere) return at >= 0;
	while (at >= 0) {
		if (at === 0 || !WORD.test(hay[at - 1])) return true;
		at = hay.indexOf(term, at + 1);
	}
	return false;
}

const within = (hosts: string[] | undefined, wanted: string[]) =>
	!!hosts?.some((host) => wanted.some((want) => host === want || host.endsWith(`.${want}`)));
const speaks = (langs: string[] | undefined, wanted: string[]) =>
	!!langs?.some((lang) => wanted.some((want) => lang === want || lang.startsWith(`${want}-`)));

/**
 * The test a query puts to a kept post, or null when it asks for everything. `me` is the
 * viewer's DID; `following` gives the accounts they follow once that is known.
 */
export function compile(
	text: string,
	me?: string,
	following?: () => Set<string> | undefined
): ((entry: Entry) => boolean) | null {
	const params = readQuery(text, me, true);
	const tests: ((entry: Entry) => boolean)[] = [];

	for (const { token } of tokenize(params.query ?? '')) {
		const negated = token.length > 1 && token.startsWith('-');
		const bare = negated ? token.slice(1) : token;
		const quoted = bare.startsWith('"');
		const term = fold(quoted ? bare.replace(/^"|"$/g, '') : bare).trim();
		if (!term) continue;
		const anywhere = !WORD.test(term[0]) || UNSPACED.test(term);
		tests.push((entry) => occurs(entry.hay, term, anywhere) !== negated);
	}

	const by = (who: string) => {
		const id = who.toLowerCase();
		return (entry: Entry) => entry.did === who || entry.handle === id;
	};
	const mentioning = (who: string) => (entry: Entry) =>
		who.startsWith('did:')
			? !!entry.mentions?.includes(who)
			: entry.hay.includes(`@${who.toLowerCase()}`);
	const any = (list: ((entry: Entry) => boolean)[]) => (entry: Entry) =>
		list.some((test) => test(entry));
	const none = (list: ((entry: Entry) => boolean)[]) => (entry: Entry) =>
		!list.some((test) => test(entry));

	if (params.authors) tests.push(any(params.authors.map(by)));
	if (params.excludeAuthors) tests.push(none(params.excludeAuthors.map(by)));
	if (params.following) {
		const followed = following?.();
		if (followed) tests.push((entry) => followed.has(entry.did));
	}
	if (params.mentions) tests.push(any(params.mentions.map(mentioning)));
	if (params.excludeMentions) tests.push(none(params.excludeMentions.map(mentioning)));
	if (params.hasVideo) tests.push((entry) => !!(entry.flags & VIDEO));
	else if (params.hasMedia) tests.push((entry) => !!(entry.flags & (IMAGES | VIDEO)));
	if (params.excludeMedia) tests.push((entry) => !(entry.flags & (IMAGES | VIDEO)));
	if (params.excludeVideo) tests.push((entry) => !(entry.flags & VIDEO));
	if (params.repliesOnly) tests.push((entry) => !!(entry.flags & REPLY));
	if (params.excludeReplies) tests.push((entry) => !(entry.flags & REPLY));
	const { languages, excludeLanguages, domains, excludeDomains } = params;
	if (languages) tests.push((entry) => speaks(entry.langs, languages));
	if (excludeLanguages) tests.push((entry) => !speaks(entry.langs, excludeLanguages));
	if (domains) tests.push((entry) => within(entry.domains, domains));
	if (excludeDomains) tests.push((entry) => !within(entry.domains, excludeDomains));
	const since = params.since ? Date.parse(params.since) : undefined;
	const until = params.until ? Date.parse(params.until) : undefined;
	if (since !== undefined) tests.push((entry) => entry.created >= since);
	if (until !== undefined) tests.push((entry) => entry.created < until);
	for (const tag of params.hashtags ?? [])
		tests.push((entry) => !!entry.tags?.includes(tag.toLowerCase()));
	for (const tag of params.excludeHashtags ?? [])
		tests.push((entry) => !entry.tags?.includes(tag.toLowerCase()));

	return tests.length ? (entry) => tests.every((test) => test(entry)) : null;
}
