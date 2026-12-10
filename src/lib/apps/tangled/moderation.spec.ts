import { describe, expect, it } from 'vitest';
import { parseTangledLink } from '@atmo-dev/kit/tangled-data';
import { parsePrefs } from '#lib/state/prefs.js';
import { accountsIn, linkedAccount, tangledForm, withoutPictures } from './moderation.js';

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

	it('has no pictures when an account’s media or the sharing post’s is covered', () => {
		expect(tangledForm([looked(account(owner))], signedIn, true)).toBe('plain');
		expect(
			tangledForm([looked(account(owner, { labels: [label(owner, '!warn')] }))], signedIn, false)
		).toBe('plain');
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
