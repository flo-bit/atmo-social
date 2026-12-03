import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ did: 'did:plc:me' as string | null }));
vi.mock('#lib/state/session.svelte.js', () => ({ session }));
const api = vi.hoisted(() => {
	class ApiError extends Error {
		constructor(
			public error: string,
			message: string | undefined,
			public status: number,
			public retryAfter?: number
		) {
			super(message || error);
		}
	}
	return { ApiError, get: vi.fn() };
});
vi.mock('#lib/api.js', () => api);

const { lookUp, resetLookUps } = await import('./authors.js');

const did = (n: number) => `did:plc:${String(n).padStart(24, 'a')}`;
const answer = async (_nsid: string, { actors }: { actors: string[] }) => ({
	profiles: actors.map((actor) => ({ did: actor, handle: `${actor}.test` }))
});

beforeEach(() => {
	vi.useFakeTimers();
	resetLookUps();
	session.did = 'did:plc:me';
	api.get.mockReset();
	api.get.mockImplementation(answer);
});
afterEach(() => vi.useRealTimers());

describe('looking up the accounts of mini-app cards', () => {
	it('gathers accounts that come in over a short while into one request', async () => {
		const first = lookUp(did(1));
		await vi.advanceTimersByTimeAsync(100);
		const second = lookUp(did(2));
		await vi.advanceTimersByTimeAsync(300);
		await Promise.all([first, second]);
		expect(api.get).toHaveBeenCalledTimes(1);
		expect(api.get.mock.calls[0][1].actors).toEqual([did(1), did(2)]);
	});

	it('asks at most two requests at a time, however many accounts come at once', async () => {
		let open = 0;
		let most = 0;
		api.get.mockImplementation(async (nsid: string, params: { actors: string[] }) => {
			most = Math.max(most, ++open);
			await new Promise((resolve) => setTimeout(resolve, 100));
			open--;
			return answer(nsid, params);
		});
		const all = Array.from({ length: 250 }, (_, n) => lookUp(did(n)));
		await vi.advanceTimersByTimeAsync(5000);
		await Promise.all(all);
		expect(api.get).toHaveBeenCalledTimes(10);
		expect(most).toBe(2);
	});

	it('asks nothing while the app view asked for a pause, and fails those lookups', async () => {
		api.get.mockRejectedValueOnce(new api.ApiError('RateLimit', undefined, 429, 20_000));
		const limited = lookUp(did(1));
		limited.catch(() => {});
		await vi.advanceTimersByTimeAsync(300);
		await expect(limited).rejects.toThrow();
		const meanwhile = lookUp(did(2));
		meanwhile.catch(() => {});
		await vi.advanceTimersByTimeAsync(300);
		await expect(meanwhile).rejects.toThrow();
		expect(api.get).toHaveBeenCalledTimes(1);
		// After the pause, asked again.
		await vi.advanceTimersByTimeAsync(20_000);
		const later = lookUp(did(3));
		await vi.advanceTimersByTimeAsync(300);
		await expect(later).resolves.toMatchObject({ did: did(3) });
		expect(api.get).toHaveBeenCalledTimes(2);
	});

	it('pauses after another failure too', async () => {
		api.get.mockRejectedValueOnce(new Error('down'));
		const failed = lookUp(did(1));
		failed.catch(() => {});
		await vi.advanceTimersByTimeAsync(300);
		await expect(failed).rejects.toThrow();
		const meanwhile = lookUp(did(2));
		meanwhile.catch(() => {});
		await vi.advanceTimersByTimeAsync(300);
		await expect(meanwhile).rejects.toThrow();
		expect(api.get).toHaveBeenCalledTimes(1);
	});

	it('asks for a new account in a batch of its own, not one gathered for the last', async () => {
		const old = lookUp(did(1));
		old.catch(() => {});
		session.did = 'did:plc:other';
		const fresh = lookUp(did(2));
		await vi.advanceTimersByTimeAsync(300);
		await expect(old).rejects.toThrow('Signed in as someone else');
		await expect(fresh).resolves.toMatchObject({ did: did(2) });
	});
});
