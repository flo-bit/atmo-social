import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
	did: 'did:plc:me' as string | undefined,
	loginOpen: false
}));
vi.mock('#lib/state/session.svelte.js', () => ({
	session: {
		get did() {
			return state.did;
		},
		require() {
			if (state.did) return true;
			state.loginOpen = true;
			return false;
		}
	}
}));
vi.mock('#lib/state/account-change.js', () => ({ onAccountChange: vi.fn() }));
vi.mock('#lib/state/toast.svelte.js', () => ({ toast: vi.fn() }));
vi.mock('#lib/api.js', async (original) => ({
	...(await original<typeof import('#lib/api.js')>()),
	get: vi.fn()
}));
vi.mock('#lib/actions.js', () => ({ createRecord: vi.fn(), deleteRecord: vi.fn() }));

import { createRecord, deleteRecord } from '#lib/actions.js';
import { get } from '#lib/api.js';
import { toast } from '#lib/state/toast.svelte.js';
import {
	RECOMMEND_COLLECTION,
	recommendations,
	SUBSCRIPTION_COLLECTION,
	bySubject,
	publicationUri,
	subscribeState,
	subscriptions
} from './subscriptions.svelte.js';

const publication = publicationUri('did:plc:writer', '3pub');
const other = publicationUri('did:plc:writer', '3other');
const listed = (rkey: string, subject: unknown) => ({
	uri: `at://${state.did}/${SUBSCRIPTION_COLLECTION}/${rkey}`,
	cid: 'bafy',
	value: { $type: SUBSCRIPTION_COLLECTION, publication: subject, createdAt: '2026-12-01T00:00:00Z' }
});
const serve = (...records: ReturnType<typeof listed>[]) =>
	vi.mocked(get).mockResolvedValue({ records } as never);

let account = 0;
beforeEach(() => {
	vi.clearAllMocks();
	// A new account each time: the store starts over.
	state.did = `did:plc:me${account++}`;
	state.loginOpen = false;
	vi.mocked(createRecord).mockResolvedValue({
		uri: `at://${state.did}/${SUBSCRIPTION_COLLECTION}/3new`
	} as never);
	vi.mocked(deleteRecord).mockResolvedValue(undefined);
	serve();
});

describe('recommendations', () => {
	const document = 'at://did:plc:writer/site.standard.document/3doc';
	const uri = (key: string) => `at://${state.did}/${RECOMMEND_COLLECTION}/${key}`;
	const entry = (key: string) => ({ uri: uri(key), value: { document } });

	it('shares reads and optimistically creates one recommendation, then undoes it', async () => {
		await Promise.all([recommendations.load(), recommendations.load()]);
		expect(get).toHaveBeenCalledTimes(1);
		expect(get).toHaveBeenCalledWith(
			'com.atproto.repo.listRecords',
			expect.objectContaining({ repo: state.did, collection: RECOMMEND_COLLECTION })
		);
		vi.mocked(createRecord).mockResolvedValueOnce({ uri: uri('new') } as never);
		const saving = recommendations.set(document, true);
		expect(recommendations.has(document)).toBe(true);
		await Promise.all([saving, recommendations.set(document, true)]);
		expect(createRecord).toHaveBeenCalledTimes(1);
		expect(createRecord).toHaveBeenCalledWith(RECOMMEND_COLLECTION, {
			document,
			createdAt: expect.any(String)
		});
		await recommendations.set(document, false);
		expect(deleteRecord).toHaveBeenCalledWith(uri('new'));
	});

	it('rolls back a lost reply and reads before retrying instead of duplicating', async () => {
		vi.mocked(createRecord).mockRejectedValueOnce(new Error('Down'));
		await recommendations.set(document, true);
		expect(recommendations.has(document)).toBe(false);
		expect(toast).toHaveBeenCalledWith('Down');
		vi.mocked(get).mockResolvedValueOnce({ records: [entry('saved')] } as never);
		await recommendations.set(document, true);
		expect(recommendations.has(document)).toBe(true);
		expect(createRecord).toHaveBeenCalledTimes(1);
	});

	it('refuses partial lists, foreign records and malformed targets', async () => {
		for (const key of ['', '..', 'a/b', 'a?b'])
			await subscriptions.set(publicationUri('did:plc:writer', key), true);
		await subscriptions.set(publicationUri('invalid', 'key'), true);
		await recommendations.set(publication, true);
		expect(get).not.toHaveBeenCalled();
		vi.mocked(get).mockResolvedValue({ records: [], cursor: 'again' } as never);
		await recommendations.set(document, true);
		expect(get).toHaveBeenCalledTimes(10);
		vi.mocked(get).mockResolvedValueOnce({
			records: [{ uri: `at://did:plc:other/${RECOMMEND_COLLECTION}/a`, value: { document } }]
		} as never);
		await recommendations.set(document, true);
		expect(createRecord).not.toHaveBeenCalled();
		expect(recommendations.loaded).toBe(false);
	});

	it('ignores a stale read even when the same account signs back in', async () => {
		const pending = Promise.withResolvers<unknown>();
		vi.mocked(get).mockReturnValueOnce(pending.promise as never);
		const old = recommendations.set(document, true);
		recommendations.clear();
		await recommendations.load();
		pending.resolve({ records: [entry('old')] });
		await old;
		expect(recommendations.has(document)).toBe(false);
		expect(createRecord).not.toHaveBeenCalled();
	});

	it('stops a duplicate cleanup on account change', async () => {
		vi.mocked(get).mockResolvedValueOnce({ records: [entry('first'), entry('second')] } as never);
		await recommendations.load();
		const deleting = recommendations.set(document, false);
		state.did = 'did:plc:other';
		await recommendations.load();
		await deleting;
		expect(deleteRecord).toHaveBeenCalledTimes(1);
		expect(recommendations.has(document)).toBe(false);
	});
});

describe('bySubject', () => {
	it('groups records by the publication they name and leaves out the rest', () => {
		const found = bySubject(
			[
				listed('a', publication),
				listed('b', other),
				listed('c', publication),
				listed('d', 'at://did:plc:writer/site.standard.document/3doc'),
				listed('e', 42)
			],
			state.did!
		);
		expect([...found]).toEqual([
			[publication, ['a', 'c']],
			[other, ['b']]
		]);
	});
});

describe('subscribeState', () => {
	it('is the way in when signed out, waits for the records, then says which', () => {
		expect(subscribeState({ signedIn: false, loaded: false, subscribed: false })).toEqual({
			label: 'Subscribe',
			pressed: false,
			disabled: false
		});
		expect(subscribeState({ signedIn: true, loaded: false, subscribed: false }).disabled).toBe(
			true
		);
		expect(subscribeState({ signedIn: true, loaded: true, subscribed: false })).toEqual({
			label: 'Subscribe',
			pressed: false,
			disabled: false
		});
		expect(subscribeState({ signedIn: true, loaded: true, subscribed: true })).toEqual({
			label: 'Subscribed',
			pressed: true,
			disabled: false
		});
	});
});

describe('subscriptions', () => {
	it('reads the reader’s own records, only that collection', async () => {
		serve(listed('a', publication));
		await subscriptions.load();
		expect(get).toHaveBeenCalledWith('com.atproto.repo.listRecords', {
			repo: state.did,
			collection: SUBSCRIPTION_COLLECTION,
			limit: 100,
			cursor: undefined
		});
		expect(subscriptions.has(publication)).toBe(true);
		expect(subscriptions.has(other)).toBe(false);
		await subscriptions.load();
		expect(get).toHaveBeenCalledTimes(1);
	});

	it('writes the record atmo.blog writes, and shows it at once', async () => {
		await subscriptions.load();
		let answer!: (value: { uri: string }) => void;
		vi.mocked(createRecord).mockReturnValue(new Promise((resolve) => (answer = resolve)) as never);
		const saving = subscriptions.set(publication, true);
		await vi.waitFor(() => expect(createRecord).toHaveBeenCalled());
		expect(subscriptions.has(publication)).toBe(true);
		const [collection, record, rkey] = vi.mocked(createRecord).mock.calls[0];
		expect(collection).toBe('site.standard.graph.subscription');
		expect(Object.keys(record).sort()).toEqual(['createdAt', 'publication']);
		expect(record.publication).toBe(publication);
		expect(new Date(record.createdAt as string).toISOString()).toBe(record.createdAt);
		// The server chooses the key, as for atmo.blog's.
		expect(rkey).toBeUndefined();
		answer({ uri: `at://${state.did}/${SUBSCRIPTION_COLLECTION}/3new` });
		await saving;
		expect(subscriptions.has(publication)).toBe(true);
	});

	it('writes one record however often it is clicked', async () => {
		await subscriptions.load();
		await Promise.all([
			subscriptions.set(publication, true),
			subscriptions.set(publication, true),
			subscriptions.set(publication, true)
		]);
		await subscriptions.set(publication, true);
		expect(createRecord).toHaveBeenCalledTimes(1);
	});

	it('writes none when the reader already subscribes, also when asked before that is known', async () => {
		serve(listed('a', publication));
		await subscriptions.set(publication, true);
		expect(get).toHaveBeenCalledTimes(1);
		expect(createRecord).not.toHaveBeenCalled();
		expect(subscriptions.has(publication)).toBe(true);
	});

	it('deletes every record for the publication, and no other', async () => {
		serve(listed('a', publication), listed('b', other), listed('c', publication));
		await subscriptions.load();
		await subscriptions.set(publication, false);
		expect(vi.mocked(deleteRecord).mock.calls.map(([uri]) => uri)).toEqual([
			`at://${state.did}/${SUBSCRIPTION_COLLECTION}/a`,
			`at://${state.did}/${SUBSCRIPTION_COLLECTION}/c`
		]);
		expect(subscriptions.has(publication)).toBe(false);
		expect(subscriptions.has(other)).toBe(true);
	});

	it('deletes the record it has just written', async () => {
		await subscriptions.load();
		await subscriptions.set(publication, true);
		await subscriptions.set(publication, false);
		expect(deleteRecord).toHaveBeenCalledWith(`at://${state.did}/${SUBSCRIPTION_COLLECTION}/3new`);
	});

	it('takes a failed subscribe back, with a notice', async () => {
		await subscriptions.load();
		vi.mocked(createRecord).mockRejectedValue(new Error('Down'));
		await subscriptions.set(publication, true);
		expect(subscriptions.has(publication)).toBe(false);
		expect(toast).toHaveBeenCalledWith('Down');
	});

	it('keeps what a failed unsubscribe did not remove', async () => {
		serve(listed('a', publication), listed('c', publication));
		await subscriptions.load();
		vi.mocked(deleteRecord)
			.mockResolvedValueOnce(undefined)
			.mockRejectedValueOnce(new Error('Down'));
		await subscriptions.set(publication, false);
		expect(subscriptions.has(publication)).toBe(true);
		expect(toast).toHaveBeenCalledWith('Down');
		// Read again after the uncertain write. Only the remaining key is retried.
		serve(listed('c', publication));
		await subscriptions.set(publication, false);
		expect(vi.mocked(deleteRecord).mock.calls.at(-1)?.[0]).toMatch(/\/c$/);
		expect(subscriptions.has(publication)).toBe(false);
	});

	it('writes nothing when the reader’s records cannot be read', async () => {
		vi.mocked(get).mockRejectedValue(new Error('Down'));
		await subscriptions.set(publication, true);
		expect(createRecord).not.toHaveBeenCalled();
		expect(subscriptions.has(publication)).toBe(false);
		expect(toast).toHaveBeenCalled();
	});

	it('asks for sign-in when signed out, and writes nothing', async () => {
		state.did = undefined;
		await subscriptions.set(publication, true);
		expect(state.loginOpen).toBe(true);
		expect(get).not.toHaveBeenCalled();
		expect(createRecord).not.toHaveBeenCalled();
	});

	it('lists a publication subscribed to just now first, before those the server listed', async () => {
		serve(listed('a', other));
		await subscriptions.load();
		const third = publicationUri('did:plc:writer', '3third');
		await subscriptions.set(publication, true);
		await subscriptions.set(third, true);
		expect(subscriptions.publications).toEqual([third, publication, other]);
		// One that failed, or was taken back, is not listed.
		await subscriptions.set(third, false);
		expect(subscriptions.publications).toEqual([publication, other]);
		vi.mocked(createRecord).mockRejectedValueOnce(new Error('Down'));
		await subscriptions.set(third, true);
		expect(subscriptions.publications).toEqual([publication, other]);
	});

	it('lets a click try again when the reader’s records could not be read', async () => {
		vi.mocked(get).mockRejectedValueOnce(new Error('Down'));
		await subscriptions.load();
		expect(subscriptions.loaded).toBe(false);
		expect(subscriptions.error).toBe('Down');
		// Not stuck: the button is enabled, and the click reads again before it writes.
		expect(
			subscribeState({ signedIn: true, loaded: false, failed: true, subscribed: false }).disabled
		).toBe(false);
		await subscriptions.set(publication, true);
		expect(subscriptions.loaded).toBe(true);
		expect(createRecord).toHaveBeenCalledTimes(1);
		expect(subscriptions.has(publication)).toBe(true);
	});

	it('forgets everything when the account leaves, also for the same account coming back', async () => {
		serve(listed('a', publication));
		await subscriptions.load();
		expect(subscriptions.has(publication)).toBe(true);
		subscriptions.clear();
		expect(subscriptions.has(publication)).toBe(false);
		expect(subscriptions.loaded).toBe(false);
		// Signed in again as the same account: read afresh.
		serve();
		await subscriptions.load();
		expect(get).toHaveBeenCalledTimes(2);
		expect(subscriptions.has(publication)).toBe(false);
	});

	it('shows one account nothing of another’s', async () => {
		serve(listed('a', publication));
		await subscriptions.load();
		expect(subscriptions.has(publication)).toBe(true);
		state.did = 'did:plc:someoneelse';
		expect(subscriptions.has(publication)).toBe(false);
		expect(subscriptions.loaded).toBe(false);
	});
});
