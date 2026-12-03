import { describe, expect, it } from 'vitest';
import { parsePrefs } from '#lib/state/prefs.js';
import {
	UNAVAILABLE,
	blogCard,
	blogVerdict,
	declaredVerdict,
	listable,
	listedPosts,
	revealed
} from './moderation.js';

const did = 'did:plc:authorauthorauthorauthor';
const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
const options = (
	raw: unknown[] = [],
	viewer: string | null = 'did:plc:viewerviewerviewerviewer'
) => ({
	viewerDid: (viewer ?? undefined) as any,
	prefs: parsePrefs(raw as any).moderation
});
const signedIn = options();
const signedOut = options([], null);
const adultOn = options([
	{ $type: 'app.bsky.actor.defs#adultContentPref', enabled: true },
	{
		$type: 'app.bsky.actor.defs#contentLabelPref',
		label: 'porn',
		visibility: 'warn',
		labelerDid: LABELER
	},
	// For labels an author puts on their own post: the reader's general setting.
	{ $type: 'app.bsky.actor.defs#contentLabelPref', label: 'porn', visibility: 'warn' }
]);
/** Adult content on, with the setting for it left at "hide". */
const adultHidden = options([{ $type: 'app.bsky.actor.defs#adultContentPref', enabled: true }]);
const author = (extra: Record<string, unknown> = {}) => ({
	$type: 'app.bsky.actor.defs#profileViewDetailed',
	did,
	handle: 'author.test',
	labels: [],
	...extra
});
const label = (val: string, src = LABELER) => ({ src, uri: did, val, cts: '2026-01-01T00:00:00Z' });
const open = { state: 'shown', muted: false, covered: false };

describe('what a post’s author does to it', () => {
	it('shows nothing before the author is known, and nothing when they cannot be', () => {
		expect(blogVerdict(undefined, signedIn)).toEqual({ state: 'pending' });
		expect(blogVerdict(false, signedIn)).toEqual({ state: 'unknown' });
		for (const verdict of [blogVerdict(undefined, signedIn), blogVerdict(false, signedIn)]) {
			expect(revealed(verdict, false)).toBe(false);
			// No click gets past what is not known.
			expect(revealed(verdict, true)).toBe(false);
			expect(blogCard(verdict, false)).toBe('link');
		}
		expect(listable(undefined, signedIn)).toBe(false);
		expect(listable(false, signedIn)).toBe(false);
	});

	it('does not show an account the app view does not have: taken down, deactivated', () => {
		const verdict = blogVerdict(null, signedIn);
		expect(verdict).toEqual({ state: 'hidden', reason: UNAVAILABLE });
		expect(revealed(verdict, true)).toBe(false);
		expect(listable(null, signedIn)).toBe(false);
	});

	it('does not take another account’s profile, or something that is not one, as the author’s', () => {
		expect(blogVerdict(author(), signedIn, [], 'did:plc:someoneelse')).toEqual({
			state: 'hidden',
			reason: UNAVAILABLE
		});
		expect(blogVerdict({} as never, signedIn).state).toBe('hidden');
		// A profile the moderation code cannot read is not a pass.
		expect(blogVerdict({ did, labels: 'nonsense' } as never, signedIn).state).not.toBe('pending');
		expect(revealed(blogVerdict({ did, labels: 5 } as never, signedIn), false)).toBe(
			revealed(blogVerdict(author(), signedIn), false)
		);
	});

	it('shows an account nothing is known against', () => {
		expect(blogVerdict(author(), signedIn)).toEqual(open);
		expect(blogVerdict(author(), signedOut)).toEqual(open);
		expect(revealed(blogVerdict(author(), signedIn), false)).toBe(true);
		expect(blogCard(blogVerdict(author(), signedIn), false)).toBe('card');
		expect(listable(author(), signedIn, [], did)).toBe(true);
	});

	it('has no way past !hide, signed in or out', () => {
		for (const who of [signedIn, signedOut, adultOn]) {
			const verdict = blogVerdict(author({ labels: [label('!hide')] }), who);
			expect(verdict).toEqual({ state: 'hidden', reason: 'Hidden by moderators' });
			expect(revealed(verdict, true)).toBe(false);
			expect(blogCard(verdict, false)).toBe('link');
		}
	});

	it('has no way past !no-unauthenticated when signed out, and shows it signed in', () => {
		const account = author({ labels: [label('!no-unauthenticated', did)] });
		const out = blogVerdict(account, signedOut);
		expect(out).toEqual({ state: 'hidden', reason: 'Sign-in required' });
		expect(revealed(out, true)).toBe(false);
		expect(listable(account, signedOut)).toBe(false);
		expect(blogVerdict(account, signedIn)).toEqual(open);
	});

	it('does not show blocked and blocking accounts', () => {
		expect(
			blogVerdict(author({ viewer: { blocking: 'at://x/app.bsky.graph.block/1' } }), signedIn)
		).toEqual({ state: 'hidden', reason: 'Blocked account' });
		expect(blogVerdict(author({ viewer: { blockedBy: true } }), signedIn)).toEqual({
			state: 'hidden',
			reason: 'This account has blocked you'
		});
	});

	it('puts a muted account behind a click that names the mute, and out of lists and cards', () => {
		const account = author({ viewer: { muted: true } });
		const verdict = blogVerdict(account, signedIn);
		expect(verdict).toEqual({
			state: 'shown',
			warning: 'Muted account',
			muted: true,
			covered: false
		});
		expect(revealed(verdict, false)).toBe(false);
		expect(revealed(verdict, true)).toBe(true);
		expect(blogCard(verdict, false)).toBe('link');
		expect(listable(account, signedIn)).toBe(false);
	});

	it('does not show an adult-labelled account with adult content off: its pictures have no Show', () => {
		for (const who of [signedIn, signedOut]) {
			const verdict = blogVerdict(author({ labels: [label('porn')] }), who);
			expect(verdict).toEqual({ state: 'hidden', reason: 'Adult content' });
			expect(revealed(verdict, true)).toBe(false);
		}
	});

	it('covers an adult-labelled account’s pictures behind one click with adult content on', () => {
		const account = author({ labels: [label('porn')] });
		const verdict = blogVerdict(account, adultOn);
		expect(verdict).toEqual({
			state: 'shown',
			warning: 'Adult content',
			muted: false,
			covered: true
		});
		expect(revealed(verdict, false)).toBe(false);
		expect(revealed(verdict, true)).toBe(true);
		// A card has no Show: it stays without pictures.
		expect(blogCard(verdict, false)).toBe('plain');
		// A list for everyone leaves it out, whatever this reader allows.
		expect(listable(account, adultOn)).toBe(false);
	});

	it('covers a card whose sharing post’s media is covered', () => {
		expect(blogCard(blogVerdict(author(), signedIn), true)).toBe('plain');
	});

	it('moderates what the author declared about the post as the reader’s settings say', () => {
		// Adult content off, or signed out: no Show, as for the same label on a Bluesky post.
		for (const who of [signedIn, signedOut])
			for (const [declared, reason] of [
				['porn', 'Adult content'],
				['sexual', 'Sexually suggestive'],
				['nudity', 'Nudity'],
				['graphic-media', 'Graphic media']
			]) {
				const verdict = blogVerdict(author(), who, [declared]);
				expect(verdict, declared).toEqual({ state: 'hidden', reason });
				expect(revealed(verdict, true)).toBe(false);
				expect(blogCard(verdict, false)).toBe('link');
				expect(listable(author(), who, [declared])).toBe(false);
			}
		// Adult content on, and set to warn: one Show, with the pictures covered until then.
		const warned = blogVerdict(author(), adultOn, ['porn']);
		expect(warned).toEqual({
			state: 'shown',
			warning: 'Adult content',
			muted: false,
			covered: true
		});
		expect(revealed(warned, false)).toBe(false);
		expect(revealed(warned, true)).toBe(true);
		expect(blogCard(warned, false)).toBe('plain');
		expect(listable(author(), adultOn, ['porn'])).toBe(false);
		// Adult content on but set to hide: hidden, as that setting says.
		expect(blogVerdict(author(), adultHidden, ['porn'])).toEqual({
			state: 'hidden',
			reason: 'Adult content'
		});
	});

	it('gives the two verdicts one rule: declared labels and the account’s', () => {
		expect(declaredVerdict(did, [], signedOut)).toEqual({});
		expect(declaredVerdict(did, ['porn'], signedOut)).toEqual({ hidden: 'Adult content' });
		expect(declaredVerdict(did, ['porn'], adultOn)).toEqual({ warning: 'Adult content' });
		expect(declaredVerdict(did, ['!no-unauthenticated'], signedOut)).toEqual({
			hidden: 'Sign-in required'
		});
		expect(declaredVerdict(did, ['!no-unauthenticated'], signedIn)).toEqual({});
		// Labels no preference covers keep atmo.blog's reading of them.
		expect(declaredVerdict(did, ['!hide'], adultOn)).toEqual({ hidden: UNAVAILABLE });
		expect(declaredVerdict(did, ['gore', '!warn'], signedIn)).toEqual({
			warning: 'Graphic media, Content warning'
		});
		expect(declaredVerdict(did, ['something-else'], signedIn)).toEqual({});
		// The account's own reasons come first.
		expect(blogVerdict(author({ viewer: { muted: true } }), adultOn, ['porn'])).toMatchObject({
			warning: 'Muted account',
			covered: true
		});
		expect(blogVerdict(author(), signedIn, ['!hide'])).toEqual({
			state: 'hidden',
			reason: UNAVAILABLE
		});
	});

	it('keeps account labels atmo.blog keeps out of its lists out of this one', () => {
		expect(listable(author({ labels: [label('sexual')] }), adultOn)).toBe(false);
		expect(listable(author({ labels: [label('some-custom-label')] }), signedIn)).toBe(true);
		// Shown to a signed-in reader who opens it, but not listed for everyone.
		const asksSignIn = author({ labels: [label('!no-unauthenticated', did)] });
		expect(blogVerdict(asksSignIn, signedIn).state).toBe('shown');
		expect(listable(asksSignIn, signedIn)).toBe(false);
	});
});

describe('the rows of a list for everyone', () => {
	const other = 'did:plc:otherotherotherotherotho';
	const gone = 'did:plc:gonegonegonegonegonegone';
	const row = (of: string, rkey: string, labels: string[] = []) => ({
		post: {
			did: of,
			rkey,
			publication: '3pub',
			title: rkey,
			publishedAt: '2026-12-01T10:00:00.000Z',
			url: `https://x.example/${rkey}`,
			publicationName: 'X',
			elsewhere: true,
			readable: true,
			labels
		}
	});
	const profile = (of: string, extra: Record<string, unknown> = {}) => ({
		...author(extra),
		did: of,
		handle: `${of.slice(8, 13)}.test`
	});
	const rkeys = (rows: { post: { rkey: string } }[]) => rows.map((entry) => entry.post.rkey);

	it('lists only posts whose author came back, under the name the app view gives', () => {
		const rows = [row(did, '3one'), row(gone, '3gone'), row(other, '3two')];
		const authors = new Map([
			[did, profile(did, { displayName: 'Author' })],
			[other, profile(other)]
		]);
		const listed = listedPosts(rows, authors, signedIn);
		expect(rkeys(listed)).toEqual(['3one', '3two']);
		expect(listed[0]).toMatchObject({ author: 'Author', handle: 'autho.test' });
		expect(listed[1].author).toBe('other.test');
	});

	it('lists nothing when no author is known', () => {
		expect(listedPosts([row(did, '3one'), row(other, '3two')], new Map(), signedIn)).toEqual([]);
	});

	it('leaves out muted, blocked, hidden, labelled and bridged authors, and labelled posts', () => {
		const dids = ['m', 'b', 'h', 'p', 'g', 'ok'].map((name) => `did:plc:${name.padEnd(24, 'x')}`);
		const [muted, blocked, hidden, adult, bridged, fine] = dids;
		const authors = new Map([
			[muted, profile(muted, { viewer: { muted: true } })],
			[blocked, profile(blocked, { viewer: { blocking: 'at://x/app.bsky.graph.block/1' } })],
			[hidden, profile(hidden, { labels: [{ ...label('!hide'), uri: hidden }] })],
			[adult, profile(adult, { labels: [{ ...label('porn'), uri: adult }] })],
			[bridged, { ...profile(bridged), handle: 'example.com.web.brid.gy' }],
			[fine, profile(fine)]
		]);
		const rows = [
			...dids.map((of) => row(of, `3${of.slice(8, 10)}`)),
			row(fine, '3warned', ['porn'])
		];
		for (const who of [signedIn, signedOut, adultOn])
			expect(rkeys(listedPosts(rows, authors, who))).toEqual(['3ok']);
	});

	it('does not list a post under another account’s profile', () => {
		const authors = new Map([[did, profile(other)]]);
		expect(listedPosts([row(did, '3one')], authors, signedIn)).toEqual([]);
	});
});
