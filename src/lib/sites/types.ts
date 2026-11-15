import { accentColors, baseColors } from '@atmo-dev/kit';
import { normaliseLocalFeed, type LocalFeedSource } from '../local-feeds.js';

/**
 * A page made on this device: a stack of sections, each a preset block with its content
 * or with a declared source of live data. Nothing here is code.
 *
 * The shape follows the atmo.page drafts so it can move there: a section is a top-level
 * node, authored blocks (hero, text, links) are content, and live blocks (posts, events,
 * people, records) are a node with one declared input and a presentation, here `view`.
 * Blocks never fetch for themselves; `sources.ts` resolves what a section declares.
 */
export type Site = {
	id: string;
	name: string;
	description?: string;
	theme?: { accent?: string; base?: string };
	/** False shows the page on its own, without the app's navigation. */
	sidebar?: boolean;
	sections: Section[];
	rev: number;
};

export type SiteLink = { label: string; url: string; description?: string };

/** Posts are chosen the same way as in a device feed. */
export type PostsSource = {
	sources: LocalFeedSource[];
	include?: string[];
	exclude?: string[];
	media?: 'images' | 'video' | 'any';
	languages?: string[];
	minLikes?: number;
	replies?: boolean;
	reposts?: boolean;
	order?: 'latest' | 'top';
};

export type EventsSource = {
	/** Words to look for in names and descriptions. */
	search?: string;
	/** Only events by this account. */
	actor?: string;
	when?: 'upcoming' | 'past' | 'all';
	sort?: 'soonest' | 'popular' | 'newest';
};

export type RecordsSource = {
	/** Handle or DID of the account whose records to list. */
	repo: string;
	/** The kind of record, e.g. sh.tangled.repo. */
	collection: string;
};

type Common = { id: string; title?: string };
export type Section = Common &
	(
		| { type: 'hero'; heading: string; text?: string; image?: string; links?: SiteLink[] }
		| { type: 'text'; markdown: string }
		| { type: 'links'; items: SiteLink[] }
		| { type: 'profile'; actor: string }
		| { type: 'posts'; source: PostsSource; view: 'list' | 'grid' | 'gallery'; limit: number }
		| { type: 'events'; source: EventsSource; view: 'cards' | 'calendar' | 'map'; limit: number }
		| { type: 'people'; actors: string[] }
		| {
				type: 'records';
				source: RecordsSource;
				/** Where in each record to find what to show, as dotted paths. */
				fields: { title: string; text?: string; url?: string; date?: string };
				limit: number;
		  }
	);

const fail = (message: string): never => {
	throw new Error(message);
};
const text = (value: unknown, max: number) =>
	typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;
const need = (value: unknown, max: number, what: string) => text(value, max) ?? fail(what);
/** Links leave the page, so only web addresses and paths within the app are kept. */
const href = (value: unknown) => {
	const url = text(value, 500);
	return url && (/^https:\/\//i.test(url) || (url.startsWith('/') && !url.startsWith('//')))
		? url
		: fail('A link needs a url starting with https:// or /.');
};
const links = (value: unknown): SiteLink[] =>
	(Array.isArray(value) ? value : []).slice(0, 24).map((item) => ({
		label: need(item?.label, 80, 'A link needs a label.'),
		url: href(item?.url),
		description: text(item?.description, 200)
	}));
const count = (value: unknown, fallback: number, max: number) =>
	Math.min(Math.max(Math.round(Number(value)) || fallback, 1), max);
const pick = <T extends string>(value: unknown, options: readonly T[]): T =>
	options.includes(value as T) ? (value as T) : options[0];

function section(value: unknown, index: number): Section {
	const input = (value ?? {}) as Record<string, any>;
	const common = { id: text(input.id, 40) ?? `s${index}`, title: text(input.title, 80) };
	switch (input.type) {
		case 'hero':
			return {
				...common,
				type: 'hero',
				heading: need(input.heading, 120, 'A hero needs a heading.'),
				text: text(input.text, 600),
				image: input.image ? href(input.image) : undefined,
				links: links(input.links)
			};
		case 'text':
			return {
				...common,
				type: 'text',
				markdown: need(input.markdown, 20_000, 'A text section needs markdown.')
			};
		case 'links': {
			const items = links(input.items);
			return items.length
				? { ...common, type: 'links', items }
				: fail('A links section needs items.');
		}
		case 'profile':
			return {
				...common,
				type: 'profile',
				actor: need(input.actor, 300, 'A profile needs an actor.')
			};
		case 'posts': {
			// Checked like a device feed, which this is.
			const feed = normaliseLocalFeed({ ...input.source, name: 'posts' });
			const source: PostsSource = {
				sources: feed.sources,
				include: feed.include,
				exclude: feed.exclude,
				media: feed.media,
				languages: feed.languages,
				minLikes: feed.minLikes,
				replies: feed.replies,
				reposts: feed.reposts,
				order: feed.order
			};
			return {
				...common,
				type: 'posts',
				source,
				view: pick(input.view, ['list', 'grid', 'gallery'] as const),
				limit: count(input.limit, 10, 50)
			};
		}
		case 'events': {
			const from = (input.source ?? {}) as Record<string, unknown>;
			return {
				...common,
				type: 'events',
				source: {
					search: text(from.search, 120),
					actor: text(from.actor, 300),
					when: pick(from.when, ['upcoming', 'past', 'all'] as const),
					sort: pick(from.sort, ['soonest', 'popular', 'newest'] as const)
				},
				view: pick(input.view, ['cards', 'calendar', 'map'] as const),
				limit: count(input.limit, 12, 100)
			};
		}
		case 'people': {
			const actors = (Array.isArray(input.actors) ? input.actors : [])
				.flatMap((actor) => text(actor, 300)?.replace(/^@/, '') ?? [])
				.slice(0, 25);
			return actors.length
				? { ...common, type: 'people', actors }
				: fail('A people section needs actors.');
		}
		case 'records':
			return {
				...common,
				type: 'records',
				source: {
					repo: need(input.source?.repo, 300, 'A records section needs source.repo.'),
					collection: /^[a-zA-Z0-9.-]+$/.test(String(input.source?.collection))
						? String(input.source.collection)
						: fail('A records section needs source.collection, a record type.')
				},
				fields: {
					title: need(input.fields?.title, 120, 'A records section needs fields.title.'),
					text: text(input.fields?.text, 120),
					url: text(input.fields?.url, 120),
					date: text(input.fields?.date, 120)
				},
				limit: count(input.limit, 12, 50)
			};
		default:
			return fail('A section is hero, text, links, profile, posts, events, people or records.');
	}
}

/** Checks a page that came from outside (storage, or a request to create one). */
export function normaliseSite(value: unknown): Omit<Site, 'id' | 'rev'> {
	const input = (value ?? {}) as Record<string, any>;
	if (!Array.isArray(input.sections) || !input.sections.length || input.sections.length > 30)
		fail('The page needs one to thirty sections.');
	const accent = input.theme?.accent;
	const base = input.theme?.base;
	if (accent !== undefined && !accentColors.includes(accent))
		fail(`accent is one of ${accentColors.join(', ')}.`);
	if (base !== undefined && !baseColors.includes(base))
		fail(`base is one of ${baseColors.join(', ')}.`);
	return {
		name: need(input.name, 60, 'The page needs a name.'),
		description: text(input.description, 300),
		theme: accent || base ? { accent, base } : undefined,
		sidebar: input.sidebar === true ? true : undefined,
		sections: (input.sections as unknown[]).map(section)
	};
}

/** One line saying what a page holds, for the list of pages. */
export const describeSite = (site: Omit<Site, 'id' | 'rev'>) =>
	site.description ?? [...new Set(site.sections.map((entry) => entry.type))].join(', ');
