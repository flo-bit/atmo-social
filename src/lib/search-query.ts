/**
 * Post search filters written into the query itself: `from:alice.example`, `has:video`,
 * `since:2026-11-01`, `#tag`, with `-` in front to exclude. A token only counts as a filter
 * once its value is valid; until then it is searched for as ordinary text, and the search box
 * colors exactly the tokens that apply.
 */

export type FilterKind = 'person' | 'date' | 'language' | 'site' | 'choice';
export type Filter = {
	name: string;
	label: string;
	kind: FilterKind;
	/** `-name:value` excludes instead. */
	negatable?: boolean;
	/** Can be excluded only where posts are searched on this device. */
	localNegatable?: boolean;
	/** Offered as toggles rather than as something to fill in. */
	choices?: string[];
};

export const FILTERS: Filter[] = [
	{ name: 'from', label: 'From…', kind: 'person', negatable: true },
	{ name: 'mentions', label: 'Mentioning…', kind: 'person', negatable: true },
	{ name: 'since', label: 'Since…', kind: 'date' },
	{ name: 'until', label: 'Until…', kind: 'date' },
	{ name: 'lang', label: 'In language…', kind: 'language', negatable: true },
	{ name: 'domain', label: 'Linking to…', kind: 'site', negatable: true },
	{
		name: 'has',
		label: 'With…',
		kind: 'choice',
		localNegatable: true,
		choices: ['media', 'video']
	},
	{ name: 'is', label: 'Is…', kind: 'choice', negatable: true, choices: ['reply'] }
];
const byName = new Map(FILTERS.map((filter) => [filter.name, filter]));

/** Complete filters switched on and off as a whole; each replaces its opposite. */
export type Toggle = {
	token: string;
	label: string;
	replaces: string;
	account?: boolean;
	/** Offered only where posts are searched on this device. */
	local?: boolean;
};
export const TOGGLES: Toggle[] = [
	{ token: 'from:me', label: 'From you', replaces: 'from:following', account: true },
	{ token: 'from:following', label: 'Following', replaces: 'from:me', account: true },
	{ token: 'has:media', label: 'With media', replaces: 'has:video' },
	{ token: 'has:video', label: 'With video', replaces: 'has:media' },
	{ token: '-has:media', label: 'No media', replaces: 'has:media', local: true },
	{ token: '-has:video', label: 'No video', replaces: 'has:video', local: true },
	{ token: 'is:reply', label: 'Replies', replaces: '-is:reply' },
	{ token: '-is:reply', label: 'No replies', replaces: 'is:reply' }
];

/** Parameters of app.bsky.feed.searchPostsV2 that a query can set. */
export type SearchParams = {
	query?: string;
	authors?: string[];
	excludeAuthors?: string[];
	following?: boolean;
	mentions?: string[];
	excludeMentions?: string[];
	hasMedia?: boolean;
	hasVideo?: boolean;
	repliesOnly?: boolean;
	excludeReplies?: boolean;
	languages?: string[];
	excludeLanguages?: string[];
	since?: string;
	until?: string;
	domains?: string[];
	excludeDomains?: string[];
	hashtags?: string[];
	excludeHashtags?: string[];
	/** Not parameters of the network search: only set for a search on this device. */
	excludeMedia?: boolean;
	excludeVideo?: boolean;
};

/** Words and quoted phrases, each with its position. */
export function tokenize(text: string): { token: string; start: number; end: number }[] {
	return [...text.matchAll(/-?"[^"]*"?|\S+/g)].map((match) => ({
		token: match[0],
		start: match.index,
		end: match.index + match[0].length
	}));
}

/**
 * The parts of `name:value`, when the name is a known filter. Says nothing about the value.
 * `local` is for a search on this device, which can exclude more than the network search.
 */
export function filterOf(token: string, local = false) {
	const match = /^(-?)([a-z]+):(.*)$/.exec(token);
	const filter = match && byName.get(match[2]);
	if (!match || !filter) return undefined;
	if (match[1] && !filter.negatable && !(local && filter.localNegatable)) return undefined;
	return { filter, negated: !!match[1], value: match[3] };
}

const HANDLE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const DID = /^did:[a-z]+:[\w.:%-]+$/;
const LANGUAGE = /^[a-z]{2,3}(-[a-z0-9]+)*$/i;
const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });
/** A language code the platform can name; `ger` or `xx` are searched for as text. */
function knownLanguage(code: string): boolean {
	if (!LANGUAGE.test(code)) return false;
	try {
		const name = languageNames.of(code);
		return !!name && name.toLowerCase() !== code.toLowerCase();
	} catch {
		return false;
	}
}

/** Local midnight of a `YYYY-MM-DD` day, plus `days`; undefined unless it is a real date. */
function dayStart(value: string, days = 0): string | undefined {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!match) return undefined;
	const [year, month, day] = match.slice(1).map(Number);
	const date = new Date(year, month - 1, day);
	if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day)
		return undefined;
	date.setDate(day + days);
	return date.toISOString();
}

/** `YYYY-MM-DD` of the local day `days` before `now`. */
export function daysAgo(days: number, now = new Date()): string {
	const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const add = (list: string[] | undefined, value: string) => [...(list ?? []), value];

/** Apply one token to `params`; false when it is not a valid filter. `me` is the viewer's DID. */
function apply(params: SearchParams, token: string, me?: string, local = false): boolean {
	const tag = /^(-?)#([^\s#]+)$/.exec(token);
	if (tag) {
		if (tag[1]) params.excludeHashtags = add(params.excludeHashtags, tag[2]);
		else params.hashtags = add(params.hashtags, tag[2]);
		return true;
	}
	const typed = filterOf(token, local);
	if (!typed) return false;
	const { filter, negated } = typed;
	const value = typed.value;
	switch (filter.name) {
		case 'from':
		case 'mentions': {
			let who = value.replace(/^@/, '');
			if (who === 'following' && filter.name === 'from' && !negated) {
				if (!me) return false;
				params.following = true;
				return true;
			}
			if (who === 'me') {
				if (!me) return false;
				who = me;
			} else if (!HANDLE.test(who) && !DID.test(who)) return false;
			const key = (
				filter.name === 'from'
					? negated
						? 'excludeAuthors'
						: 'authors'
					: negated
						? 'excludeMentions'
						: 'mentions'
			) satisfies keyof SearchParams;
			params[key] = add(params[key], who);
			return true;
		}
		case 'since':
		case 'until': {
			// Days are the searcher's own; `until` includes the whole day it names.
			const at = dayStart(value, filter.name === 'until' ? 1 : 0);
			if (!at) return false;
			params[filter.name] = at;
			return true;
		}
		case 'lang': {
			if (!knownLanguage(value)) return false;
			const key = negated ? 'excludeLanguages' : 'languages';
			params[key] = add(params[key], value.toLowerCase());
			return true;
		}
		case 'domain': {
			const host = value
				.replace(/^https?:\/\//i, '')
				.split('/')[0]
				.toLowerCase();
			if (!HANDLE.test(host)) return false;
			const key = negated ? 'excludeDomains' : 'domains';
			params[key] = add(params[key], host);
			return true;
		}
		case 'has':
			if (value !== 'media' && value !== 'video') return false;
			if (negated) params[value === 'media' ? 'excludeMedia' : 'excludeVideo'] = true;
			else params[value === 'media' ? 'hasMedia' : 'hasVideo'] = true;
			return true;
		case 'is':
			if (value !== 'reply') return false;
			if (negated) params.excludeReplies = true;
			else params.repliesOnly = true;
			return true;
	}
	return false;
}

/** The search a query asks for: valid filters as parameters, everything else as its words. */
export function readQuery(text: string, me?: string, local = false): SearchParams {
	const params: SearchParams = {};
	const words: string[] = [];
	for (const { token } of tokenize(text)) if (!apply(params, token, me, local)) words.push(token);
	if (words.length) params.query = words.join(' ');
	// Replies cannot be both required and excluded; the later token wins in `toggle`, and
	// a hand-typed pair falls back to no reply filter at all.
	if (params.repliesOnly && params.excludeReplies) {
		delete params.repliesOnly;
		delete params.excludeReplies;
	}
	return params;
}

/** Positions of the tokens that apply as filters, for coloring them in the search box. */
export function filterSpans(
	text: string,
	me?: string,
	local = false
): { start: number; end: number }[] {
	return tokenize(text)
		.filter(({ token }) => apply({}, token, me, local))
		.map(({ start, end }) => ({ start, end }));
}

/** The query cut into runs of filter and plain text, for drawing it. */
export function queryParts(
	text: string,
	me?: string,
	local = false
): { text: string; filter: boolean }[] {
	const parts: { text: string; filter: boolean }[] = [];
	let from = 0;
	for (const { start, end } of filterSpans(text, me, local)) {
		if (start > from) parts.push({ text: text.slice(from, start), filter: false });
		parts.push({ text: text.slice(start, end), filter: true });
		from = end;
	}
	if (from < text.length) parts.push({ text: text.slice(from), filter: false });
	return parts;
}

/** The whitespace-delimited token around the caret. */
export function tokenAt(text: string, caret: number) {
	let start = caret;
	while (start > 0 && !/\s/.test(text[start - 1])) start--;
	let end = caret;
	while (end < text.length && !/\s/.test(text[end])) end++;
	return { token: text.slice(start, end), start, end };
}

/**
 * Replace `start…end` with `by`. A finished token is followed by one space; an `open` one
 * (a filter name awaiting its value) leaves the caret right after it.
 */
export function replaceToken(text: string, start: number, end: number, by: string, open = false) {
	if (open) return { text: text.slice(0, start) + by + text.slice(end), caret: start + by.length };
	const next = `${text.slice(0, start)}${by} ${text.slice(end).replace(/^\s+/, '')}`;
	return { text: next, caret: start + by.length + 1 };
}

/** The query with a toggle flipped: removed if present, otherwise added in place of its opposite. */
export function toggle(text: string, { token, replaces }: Toggle): string {
	const tokens = tokenize(text).map((each) => each.token);
	const next = tokens.includes(token)
		? tokens.filter((each) => each !== token)
		: [...tokens.filter((each) => each !== replaces), token];
	return next.length ? `${next.join(' ')} ` : '';
}
