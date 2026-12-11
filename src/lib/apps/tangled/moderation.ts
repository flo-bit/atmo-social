import type { ModerationOptions } from '@atcute/bluesky-moderation';
import type { TangledLink, TangledLinkData, TangledRepo } from '@atmo-dev/kit/tangled-data';
import { blogCard, blogVerdict, type Author } from '../blog/moderation.js';

// What the reader's moderation does to a Tangled card in a post, an article or a chat. The
// rules are the blog cards' (`blogCard`), with the verdict on each account the streams' (through
// `blogVerdict`): the link as written until every account the card shows is known, and for
// good when one of them is hidden, blocked, muted, warned about or cannot be looked up; no
// pictures when the sharing post's media is covered.

/** The account a link names, looked up before Tangled is asked anything: a handle or DID. */
export const linkedAccount = (link: TangledLink) =>
	link.kind === 'snippet' ? link.actor : link.owner;

type Data = TangledLinkData[keyof TangledLinkData];

/** The accounts a card shows, by DID: the owner, an issue's author, a commit's author. */
export function accountsIn(data: Data): string[] {
	const dids = new Set<string>();
	if ('owner' in data) dids.add(data.owner.did);
	if ('author' in data && 'did' in data.author && data.author.did) dids.add(data.author.did);
	if ('repo' in data) dids.add(data.repo.owner.did);
	return [...dids];
}

/** The account a fork came from, when the card names it ("Forked from …"). */
export function sourceOwnerOf(data: Data): string | undefined {
	const source = 'source' in data ? data.source : undefined;
	return source?.kind === 'tangled' ? source.owner?.did : undefined;
}

/** A fork without the name of what it came from, for a source account that may not be shown. */
export function withoutSourceName<T extends Data>(data: T): T {
	const source = 'source' in data ? (data as TangledRepo).source : undefined;
	if (source?.kind !== 'tangled') return data;
	return { ...data, source: { kind: 'tangled', did: source.did } };
}

/** An account as looked up, with the DID it was looked up by, when it was. */
export type Looked = { author: Author; did?: string };

/**
 * How a Tangled link shows:
 * - `pending`: an account is not known yet; the link as written;
 * - `link`: the link as written, for good;
 * - `plain`: the card without pictures;
 * - `card`.
 *
 * A Kit card has no place for a warning, as a blog card has, so an account the reader is warned
 * about keeps the link too.
 */
export function tangledForm(
	accounts: readonly Looked[],
	options: ModerationOptions,
	covered: boolean
): 'pending' | 'link' | 'plain' | 'card' {
	const verdicts = accounts.map(({ author, did }) => blogVerdict(author, options, [], did));
	if (verdicts.some((verdict) => verdict.state === 'pending')) return 'pending';
	if (verdicts.some((verdict) => verdict.state === 'shown' && verdict.warning)) return 'link';
	const forms = verdicts.map((verdict) => blogCard(verdict, covered));
	if (forms.includes('link')) return 'link';
	return forms.includes('plain') ? 'plain' : 'card';
}

/** Whether a card may name an account (a fork's source); undefined while it is not known. */
export function mayName(account: Looked, options: ModerationOptions): boolean | undefined {
	const form = tangledForm([account], options, false);
	return form === 'pending' ? undefined : form !== 'link';
}

/** The same data without any account's picture. */
export function withoutPictures<T>(value: T): T {
	if (Array.isArray(value)) return value.map(withoutPictures) as T;
	if (!value || typeof value !== 'object') return value;
	return Object.fromEntries(
		Object.entries(value)
			.filter(([key]) => key !== 'avatar')
			.map(([key, entry]) => [key, withoutPictures(entry)])
	) as T;
}
