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
	SUBSCRIPTION_COLLECTION,
	bySubject,
	publicationUri,
	subscribeState,
	subscriptions
} from './subscriptions.svelte.js';

const publication = publicationUri('did:plc:writer', '3pub');
const other = publicationUri('did:plc:writer', '3other');
const listed = (rkey: string, subject: unknown) => ({
	uri: `at://did:plc:me/${SUBSCRIPTION_COLLECTION}/${rkey}`,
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
		uri: `at://me/${SUBSCRIPTION_COLLECTION}/3new`
	} as never);
	vi.mocked(deleteRecord).mockResolvedValue(undefined);
	serve();
});

describe('bySubject', () => {
	it('groups records by the publication they name and leaves out the rest', () => {
		const found = bySubject([
			listed('a', publication),
			listed('b', other),
			listed('c', publication),
			listed('d', 'at://did:plc:writer/site.standard.document/3doc'),
			listed('e', 42),
			{ uri: 'nonsense', value: { publication } }
		]);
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
		answer({ uri: `at://me/${SUBSCRIPTION_COLLECTION}/3new` });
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
		// The one that is left goes with the next try.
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

	it('shows one account nothing of another’s', async () => {
		serve(listed('a', publication));
		await subscriptions.load();
		expect(subscriptions.has(publication)).toBe(true);
		state.did = 'did:plc:someoneelse';
		expect(subscriptions.has(publication)).toBe(false);
		expect(subscriptions.loaded).toBe(false);
	});
});
