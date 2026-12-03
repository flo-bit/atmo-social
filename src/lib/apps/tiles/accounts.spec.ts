import { afterEach, describe, expect, it, vi } from 'vitest';
import { parsePrefs } from '#lib/state/prefs.js';
import { patchProfile } from '#lib/state/shadow.svelte.js';

const viewer = 'did:plc:viewerviewerviewerviewer';
const session = vi.hoisted(() => ({
	did: 'did:plc:viewerviewerviewerviewer' as string | null,
	prefsReady: true,
	moderation: {} as any
}));
vi.mock('#lib/state/session.svelte.js', () => ({ session }));
const lookUp = vi.hoisted(() => vi.fn());
vi.mock('./authors.js', () => ({ lookUp }));

const { RETRY_AFTER, accountOf, cardVerdict, rememberAccount, standing } =
	await import('./accounts.svelte.js');

const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
const adult = { $type: 'app.bsky.actor.defs#adultContentPref', enabled: true };
const pornWarns = {
	$type: 'app.bsky.actor.defs#contentLabelPref',
	label: 'porn',
	visibility: 'warn',
	labelerDid: LABELER
};
session.moderation = { viewerDid: viewer, prefs: parsePrefs([adult, pornWarns] as any).moderation };

let next = 0;
const someone = (extra: Record<string, unknown> = {}) => {
	const did = `did:plc:${String(next++).padStart(24, 'a')}`;
	return {
		$type: 'app.bsky.actor.defs#profileViewDetailed',
		did,
		handle: `${did.slice(-4)}.test`,
		labels: [],
		viewer: {},
		...extra
	} as any;
};
const label = (val: string, did: string) => ({
	src: LABELER,
	uri: did,
	val,
	cts: '2026-01-01T00:00:00Z'
});
const settle = () => new Promise((resolve) => setTimeout(resolve));

afterEach(() => {
	lookUp.mockReset();
	session.prefsReady = true;
	vi.useRealTimers();
});

describe('the accounts a mini-app card depends on', () => {
	it('are looked up after the read that wanted them, once, and answered later', async () => {
		const author = someone();
		lookUp.mockResolvedValue(author);
		expect(accountOf(author.did)).toBeUndefined();
		expect(accountOf(author.did)).toBeUndefined();
		// Not while the card works out its verdict: a moment later.
		expect(lookUp).not.toHaveBeenCalled();
		await settle();
		expect(lookUp).toHaveBeenCalledTimes(1);
		expect(lookUp).toHaveBeenCalledWith(author.did);
		expect(accountOf(author.did)).toBe(author);
	});

	it('count a failed lookup as failed, keep it while asking again later, and take the answer', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const author = someone();
		lookUp.mockRejectedValueOnce(new Error('down'));
		accountOf(author.did);
		await settle();
		expect(accountOf(author.did)).toBeNull();
		expect(lookUp).toHaveBeenCalledTimes(1);
		// Not asked again at once.
		await settle();
		accountOf(author.did);
		await settle();
		expect(lookUp).toHaveBeenCalledTimes(1);
		// Later it is, and the failure stands until the answer comes.
		vi.setSystemTime(Date.now() + RETRY_AFTER + 1);
		lookUp.mockResolvedValueOnce(author);
		expect(accountOf(author.did)).toBeNull();
		await settle();
		expect(lookUp).toHaveBeenCalledTimes(2);
		expect(accountOf(author.did)).toBe(author);
	});

	it('take an account the app read anyway, without asking', async () => {
		const sender = someone();
		rememberAccount(sender);
		expect(accountOf(sender.did)).toBe(sender);
		await settle();
		expect(lookUp).not.toHaveBeenCalled();
	});

	it('are asked again for another reader', async () => {
		const author = someone();
		rememberAccount(author);
		session.did = 'did:plc:someoneelsesomeoneelseso';
		try {
			lookUp.mockResolvedValue(author);
			expect(accountOf(author.did)).toBeUndefined();
			await settle();
			expect(lookUp).toHaveBeenCalledTimes(1);
		} finally {
			session.did = viewer;
		}
	});
});

describe('standing', () => {
	it('is not known while the account is not, nor before the reader’s own preferences are in', () => {
		expect(standing(undefined)).toBeUndefined();
		session.prefsReady = false;
		expect(standing(someone())).toBeUndefined();
	});

	it('shows nothing for a failed lookup, a block either way, a mute, or labels that hide', () => {
		const blocked = someone({ viewer: { blocking: 'at://x/app.bsky.graph.block/1' } });
		const hidden = someone();
		hidden.labels = [label('!hide', hidden.did)];
		for (const profile of [
			null,
			blocked,
			someone({ viewer: { blockedBy: true } }),
			someone({ viewer: { muted: true } }),
			hidden
		])
			expect(standing(profile)).toEqual({ hidden: true });
	});

	it('covers the card under a label that warns, and clears the rest', () => {
		const adult = someone();
		adult.labels = [label('porn', adult.did)];
		expect(standing(adult)).toEqual({ warning: 'Adult content' });
		expect(standing(someone())).toEqual({});
	});

	it('counts a block or mute made in this session at once', () => {
		const profile = someone();
		expect(standing(profile)).toEqual({});
		patchProfile(profile.did, { muted: true });
		expect(standing(profile)).toEqual({ hidden: true });
	});
});

describe('cardVerdict', () => {
	it('shows nothing of the mini-app before both the writer and the author are known', () => {
		expect(cardVerdict(undefined, {})).toEqual({ pending: true });
		expect(cardVerdict({}, undefined)).toEqual({ pending: true });
		expect(cardVerdict({ warning: 'Rude' }, undefined)).toEqual({ pending: true });
	});

	it('leaves the link as written when either says so, without waiting for the other', () => {
		expect(cardVerdict(undefined, { hidden: true })).toEqual({ hidden: true });
		expect(cardVerdict({ hidden: true }, undefined)).toEqual({ hidden: true });
		expect(cardVerdict({ hidden: true }, {})).toEqual({ hidden: true });
		expect(cardVerdict({}, { hidden: true })).toEqual({ hidden: true });
		expect(cardVerdict({ warning: 'Adult content' }, { hidden: true })).toEqual({ hidden: true });
	});

	it('covers the card under either’s warning, the writer’s first', () => {
		expect(cardVerdict({ warning: 'Rude' }, {})).toEqual({ warning: 'Rude' });
		expect(cardVerdict({}, { warning: 'Adult content' })).toEqual({ warning: 'Adult content' });
		expect(cardVerdict({ warning: 'Rude' }, { warning: 'Adult content' })).toEqual({
			warning: 'Rude'
		});
		expect(cardVerdict({}, {})).toEqual({});
	});
});
