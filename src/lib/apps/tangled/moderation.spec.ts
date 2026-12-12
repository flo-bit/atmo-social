import { describe, expect, it } from 'vitest';
import { interpretLabelValueDefinition } from '@atcute/bluesky-moderation';
import { parseTangledLink } from '@atmo-dev/kit/tangled-data';
import { parsePrefs } from '#lib/state/prefs.js';
import {
	accountsIn,
	linkedAccount,
	mayName,
	sourceOwnerOf,
	tangledForm,
	withoutPictures,
	withoutSourceName
} from './moderation.js';

const viewer = 'did:plc:viewerviewerviewerviewer';
const owner = 'did:plc:ownerownerownerownerowne';
const writer = 'did:plc:writerwriterwriterwriter';
const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
const options = (viewerDid: string | null = viewer) => ({
	viewerDid: (viewerDid ?? undefined) as any,
	prefs: parsePrefs([]).moderation
});
const signedIn = options();
const signedOut = options(null);
const account = (did: string, extra: Record<string, unknown> = {}) => ({
	did,
	handle: `${did.slice(-5)}.test`,
	labels: [],
	viewer: {},
	...extra
});
const label = (did: string, val: string) => ({
	src: LABELER,
	uri: did,
	val,
	cts: '2026-01-01T00:00:00Z'
});

describe('linkedAccount', () => {
	it('is the repository’s owner, or the snippet’s author', () => {
		const at = (url: string) => linkedAccount(parseTangledLink(url)!);
		expect(at('https://tangled.org/tangled.org/core')).toBe('tangled.org');
		expect(at('https://tangled.org/@Oppi.li/core/issues/3')).toBe('oppi.li');
		expect(at(`https://tangled.org/${owner}/core/commit/c974f84`)).toBe(owner);
		expect(at('https://tangled.org/strings/oppi.li/3lvy2qbitmw22')).toBe('oppi.li');
	});
});

describe('accountsIn', () => {
	const repo = { did: 'did:plc:repo', name: 'core', owner: { did: owner }, url: '' };
	it('names everyone a card shows', () => {
		expect(accountsIn(repo as any)).toEqual([owner]);
		expect(accountsIn({ author: { did: writer }, repo } as any)).toEqual([writer, owner]);
		// A commit by an email address names nobody but the owner.
		expect(accountsIn({ author: { name: 'Someone' }, repo } as any)).toEqual([owner]);
		expect(accountsIn({ author: { name: 'x', did: writer }, repo } as any)).toEqual([
			writer,
			owner
		]);
		expect(accountsIn({ author: { did: writer } } as any)).toEqual([writer]);
	});
});

describe('tangledForm', () => {
	const looked = (author: unknown, did?: string) => ({ author: author as any, did });

	it('is the card for accounts nothing stands against', () => {
		expect(tangledForm([looked(account(owner))], signedIn, false)).toBe('card');
		expect(
			tangledForm([looked(account(owner)), looked(account(writer), writer)], signedOut, false)
		).toBe('card');
	});

	it('checks the actor, not unrelated profiles in viewer metadata', () => {
		const author = account(owner, {
			viewer: {
				knownFollowers: { followers: [account(writer, { labels: [label(writer, '!hide')] })] }
			}
		});
		expect(tangledForm([looked(author)], signedIn, false)).toBe('card');
	});

	it('respects informational, ignored, hidden and warning labels on accounts and profile records', () => {
		for (const did of [owner, viewer])
			for (const uri of [did, `at://${did}/app.bsky.actor.profile/self`]) {
				const form = (
					val: string,
					visibility: 'ignore' | 'warn' | 'hide',
					blurs: 'none' | 'content'
				) => {
					const author = account(did, { labels: [{ ...label(did, val), uri }] });
					const def = interpretLabelValueDefinition({
						identifier: val,
						severity: 'inform',
						blurs,
						locales: []
					});
					return tangledForm(
						[looked(author, did)],
						{
							...signedIn,
							prefs: parsePrefs([
								{
									$type: 'app.bsky.actor.defs#contentLabelPref',
									label: val,
									labelerDid: LABELER,
									visibility
								}
							]).moderation,
							labelDefs: { [LABELER]: { [val]: def } }
						},
						false
					);
				};
				expect(form('developer', 'warn', 'none')).toBe('card');
				expect(form('rude', 'ignore', 'content')).toBe('card');
				expect(form('rude', 'warn', 'content')).toBe('link');
				expect(form('developer', 'hide', 'none')).toBe('link');
				for (const val of [
					'!hide',
					'!warn',
					'!takedown',
					'porn',
					'sexual',
					'graphic-media',
					'nudity',
					'gore',
					'nsfl'
				]) {
					const author = account(did, { labels: [{ ...label(did, val), uri }] });
					expect(tangledForm([looked(author)], signedIn, false)).toBe('link');
				}
			}
	});

	it('fails closed on missing policy or malformed labels and requires sign-in where requested', () => {
		const form = (labels: unknown) =>
			tangledForm([looked(account(owner, { labels }))], signedIn, false);
		expect(form([label(owner, 'custom')])).toBe('link');
		const unrelated = interpretLabelValueDefinition({
			identifier: 'unrelated',
			severity: 'inform',
			blurs: 'none',
			locales: []
		});
		const mappings: Record<string, typeof unrelated>[] = [{}, { unrelated }];
		for (const mapping of mappings) {
			const author = account(owner, { labels: [label(owner, 'custom')] });
			expect(
				tangledForm([looked(author)], { ...signedIn, labelDefs: { [LABELER]: mapping } }, false)
			).toBe('link');
		}
		expect(form([{ val: 'developer' }])).toBe('link');
		expect(form([label(writer, 'bot')])).toBe('link');
		expect(form([{ ...label(owner, 'bot'), src: owner }])).toBe('card');
		expect(form([{ ...label(owner, '!no-unauthenticated'), src: owner }])).toBe('card');
	});

	it('waits for every account', () => {
		expect(tangledForm([looked(undefined)], signedIn, false)).toBe('pending');
		expect(tangledForm([looked(account(owner)), looked(undefined, writer)], signedIn, false)).toBe(
			'pending'
		);
	});

	it('is the link for blocked, muted, hidden, missing accounts, and failed lookups', () => {
		for (const who of [
			account(owner, { viewer: { blocking: 'at://x/app.bsky.graph.block/1' } }),
			account(owner, { viewer: { blockedBy: true } }),
			account(owner, { viewer: { muted: true } }),
			account(owner, { labels: [label(owner, '!hide')] }),
			null,
			false
		])
			expect(tangledForm([looked(who)], signedIn, false)).toBe('link');
		// An issue by a muted account on a repository nothing stands against.
		expect(
			tangledForm(
				[looked(account(owner)), looked(account(writer, { viewer: { muted: true } }), writer)],
				signedIn,
				false
			)
		).toBe('link');
		// An answer for another account than the one asked about is no answer.
		expect(
			tangledForm([looked(account(owner)), looked(account(owner), writer)], signedIn, false)
		).toBe('link');
		// Asking for sign-in, signed out.
		const noauth = account(owner, {
			labels: [{ ...label(owner, '!no-unauthenticated'), src: owner }]
		});
		expect(tangledForm([looked(noauth)], signedOut, false)).toBe('link');
	});

	it('has no pictures when the sharing post’s media is covered', () => {
		expect(tangledForm([looked(account(owner))], signedIn, true)).toBe('plain');
	});

	it('is the link for an account the reader is warned about: a card has no place for that', () => {
		expect(
			tangledForm([looked(account(owner, { labels: [label(owner, '!warn')] }))], signedIn, false)
		).toBe('link');
	});
});

describe('withoutPictures', () => {
	it('takes out every account’s picture and nothing else', () => {
		const repo = {
			did: 'did:plc:repo',
			name: 'core',
			owner: { did: owner, handle: 'o.test', avatar: 'https://cdn.example/a.jpg' },
			source: { kind: 'tangled', owner: { did: writer, avatar: 'https://cdn.example/b.jpg' } },
			topics: ['git']
		};
		expect(withoutPictures(repo)).toEqual({
			did: 'did:plc:repo',
			name: 'core',
			owner: { did: owner, handle: 'o.test' },
			source: { kind: 'tangled', owner: { did: writer } },
			topics: ['git']
		});
		expect(repo.owner.avatar).toBeDefined();
	});
});

describe('a fork’s source', () => {
	const source = {
		kind: 'tangled',
		did: 'did:plc:sourcerepo',
		name: 'jacquard',
		owner: { did: writer, handle: 'writer.test' },
		url: 'https://tangled.org/writer.test/jacquard'
	};
	const fork = {
		did: 'did:plc:fork',
		name: 'jacquard-fork',
		owner: { did: owner },
		url: '',
		source
	};

	it('names its owner, and loses that name for an account that may not be shown', () => {
		expect(sourceOwnerOf(fork as any)).toBe(writer);
		expect(
			sourceOwnerOf({ ...fork, source: { kind: 'external', url: 'https://x.test' } } as any)
		).toBe(undefined);
		expect(withoutSourceName(fork as any)).toEqual({
			...fork,
			source: { kind: 'tangled', did: 'did:plc:sourcerepo' }
		});
		expect(withoutSourceName({ ...fork, source: undefined } as any).source).toBeUndefined();
	});

	it('is named for accounts the reader may see, once known', () => {
		const ask = (author: unknown) => mayName({ author: author as any, did: writer }, signedIn);
		expect(ask(account(writer))).toBe(true);
		expect(ask(undefined)).toBeUndefined();
		expect(ask(account(writer, { viewer: { blocking: 'at://x/app.bsky.graph.block/1' } }))).toBe(
			false
		);
		expect(ask(account(writer, { viewer: { muted: true } }))).toBe(false);
		expect(ask(null)).toBe(false);
		expect(ask(false)).toBe(false);
	});
});
