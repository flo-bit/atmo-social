import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../state/session.svelte.js', () => ({ session: { did: 'did:plc:me' } }));
vi.mock('../state/toast.svelte.js', () => ({ toast: vi.fn() }));
vi.mock('../actions.js', () => ({ putRecord: vi.fn() }));
vi.mock('../api.js', async (original) => ({
	...(await original<typeof import('../api.js')>()),
	get: vi.fn(),
	post: vi.fn()
}));

import { putRecord } from '../actions.js';
import { ApiError, get, post } from '../api.js';
import { session } from '../state/session.svelte.js';
import { toast } from '../state/toast.svelte.js';
import type { Preferences } from './preferences.js';
import { notificationSettings as settings, withPending } from './settings.svelte.js';

const prefs = (): Preferences => {
	const filtered = { include: 'all', list: true, push: true };
	const plain = { list: true, push: true };
	return {
		chat: { include: 'all', push: true },
		follow: { ...filtered },
		like: { ...filtered },
		likeViaRepost: { ...filtered },
		mention: { ...filtered },
		quote: { ...filtered },
		reply: { ...filtered },
		repost: { ...filtered },
		repostViaRepost: { ...filtered },
		starterpackJoined: { ...plain },
		subscribedPost: { ...plain },
		unverified: { ...plain },
		verified: { ...plain }
	};
};
const deferred = <T>() => {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
};
/** What the service has, as a mock of it would keep it. */
let server: Preferences;
type Declaration = { value: { allowSubscriptions?: string } } | ApiError | Error;
async function load(declaration: Declaration = new ApiError('RecordNotFound', 'No record', 400)) {
	vi.mocked(get).mockImplementation((async (nsid: string) => {
		if (nsid === 'app.bsky.notification.getPreferences') return { preferences: server };
		if (declaration instanceof Error) throw declaration;
		return declaration;
	}) as any);
	await settings.load();
}

beforeEach(async () => {
	vi.resetAllMocks();
	server = prefs();
	// A new account each time, so nothing is carried over.
	session.did = `did:plc:${Math.random()}`;
	await load();
});

describe('withPending', () => {
	it('lays unsaved changes over the service’s state, in order', () => {
		const shown = withPending(prefs(), [
			{ names: ['like'], patch: { push: false } },
			{ names: ['like'], patch: { list: false } },
			{ names: ['reply'], patch: { include: 'follows' } }
		]);
		expect(shown.like).toEqual({ include: 'all', list: false, push: false });
		expect(shown.reply).toEqual({ include: 'follows', list: true, push: true });
		expect(shown.follow).toEqual(prefs().follow);
	});
});

describe('preferences', () => {
	it('shows a change at once and keeps the service’s answer', async () => {
		const answer = deferred<{ preferences: Preferences }>();
		vi.mocked(post).mockReturnValue(answer.promise as any);
		const done = settings.set(['like'], { push: false });
		expect(settings.preferences!.like.push).toBe(false);
		await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
		expect(vi.mocked(post).mock.calls[0][1]).toEqual({
			like: { include: 'all', list: true, push: false }
		});
		answer.resolve({
			preferences: { ...server, like: { include: 'all', list: true, push: false } }
		});
		await done;
		expect(settings.preferences!.like.push).toBe(false);
		expect(toast).not.toHaveBeenCalled();
	});

	it('takes a failed change back', async () => {
		vi.mocked(post).mockRejectedValue(
			new ApiError('InternalServerError', 'Temporary failure', 500)
		);
		await settings.set(['like'], { push: false });
		expect(settings.preferences).toEqual(prefs());
		expect(toast).toHaveBeenCalledWith('Temporary failure');
	});

	it('sends two quick changes to one setting one after the other', async () => {
		const first = deferred<{ preferences: Preferences }>();
		vi.mocked(post).mockReturnValueOnce(first.promise as any);
		const a = settings.set(['like'], { push: false });
		const b = settings.set(['like'], { list: false });
		// Both are on screen; only the first has been sent.
		expect(settings.preferences!.like).toEqual({ include: 'all', list: false, push: false });
		await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
		await Promise.resolve();
		expect(post).toHaveBeenCalledTimes(1);
		vi.mocked(post).mockResolvedValueOnce(undefined as any);
		first.resolve({
			preferences: { ...server, like: { include: 'all', list: true, push: false } }
		});
		await Promise.all([a, b]);
		expect(vi.mocked(post).mock.calls[1][1]).toEqual({
			like: { include: 'all', list: false, push: false }
		});
	});

	it('leaves a failed change out of the one after it, on screen and on the service', async () => {
		// The first change fails, the second is saved: the service must have the second only.
		vi.mocked(post).mockImplementation((async (_nsid: string, input: Partial<Preferences>) => {
			if (vi.mocked(post).mock.calls.length === 1) throw new Error('Lost');
			server = { ...server, ...input } as Preferences;
			return { preferences: server };
		}) as any);
		const a = settings.set(['like'], { push: false });
		const b = settings.set(['like'], { list: false });
		await Promise.all([a, b]);
		expect(vi.mocked(post).mock.calls[1][1]).toEqual({
			like: { include: 'all', list: false, push: true }
		});
		expect(server.like).toEqual({ include: 'all', list: false, push: true });
		expect(settings.preferences!.like).toEqual(server.like);
		expect(toast).toHaveBeenCalledTimes(1);
	});

	it('keeps a later change on screen when an earlier one fails', async () => {
		const first = deferred<never>();
		vi.mocked(post).mockReturnValueOnce(first.promise as any);
		const a = settings.set(['like'], { push: false });
		const b = settings.set(['reply'], { include: 'follows' });
		const second = deferred<undefined>();
		vi.mocked(post).mockReturnValueOnce(second.promise as any);
		first.reject(new Error('Lost'));
		await a;
		expect(settings.preferences!.like.push).toBe(true);
		expect(settings.preferences!.reply.include).toBe('follows');
		second.resolve(undefined);
		await b;
		expect(settings.preferences!.reply.include).toBe('follows');
	});

	it('takes what the service answers over what was sent', async () => {
		vi.mocked(post).mockResolvedValue({
			preferences: { ...prefs(), like: { include: 'follows', list: true, push: false } }
		} as any);
		await settings.set(['like'], { push: false });
		expect(settings.preferences!.like).toEqual({ include: 'follows', list: true, push: false });
	});
});

describe('who can get alerts', () => {
	it('is followers when the account has no record', () => {
		expect(settings.allowed).toBe('followers');
		expect(settings.allowedError).toBeNull();
	});

	it('reads the record', async () => {
		session.did = 'did:plc:other';
		await load({ value: { allowSubscriptions: 'mutuals' } });
		expect(settings.allowed).toBe('mutuals');
	});

	it('is unknown when the record could not be read, and cannot be changed then', async () => {
		session.did = 'did:plc:offline';
		await load(new TypeError('Failed to fetch'));
		expect(settings.allowed).toBeNull();
		expect(settings.allowedError).toBe('Network error');
		// The preferences loaded all the same.
		expect(settings.preferences).toEqual(prefs());
		await settings.allow('none');
		expect(putRecord).not.toHaveBeenCalled();
		expect(settings.allowed).toBeNull();
	});

	it('drops a value read earlier when a later read fails', async () => {
		await load({ value: { allowSubscriptions: 'mutuals' } });
		expect(settings.allowed).toBe('mutuals');
		await load(new TypeError('Failed to fetch'));
		expect(settings.allowed).toBeNull();
		expect(settings.allowedError).toBe('Network error');
		await settings.allow('none');
		expect(putRecord).not.toHaveBeenCalled();
		// Read again, it is known and can be changed.
		await load({ value: { allowSubscriptions: 'mutuals' } });
		expect(settings.allowed).toBe('mutuals');
	});

	it('goes back to what the account has when saving fails', async () => {
		vi.mocked(putRecord).mockRejectedValueOnce(new Error('Lost'));
		await settings.allow('none');
		expect(settings.allowed).toBe('followers');
		vi.mocked(putRecord).mockResolvedValue({} as any);
		await settings.allow('mutuals');
		expect(settings.allowed).toBe('mutuals');
		vi.mocked(putRecord).mockRejectedValueOnce(new Error('Lost'));
		await settings.allow('none');
		expect(settings.allowed).toBe('mutuals');
	});
});
