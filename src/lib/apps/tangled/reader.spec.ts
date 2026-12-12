import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getActivity } from '@atmo-dev/kit/tangled-data';
import { parsePrefs } from '#lib/state/prefs.js';
import { activityOf } from './api.js';
import { tangledFetch, tangledReader } from './reader.js';

const { get, session } = vi.hoisted(() => ({
	get: vi.fn(),
	session: { moderationContext: 'login', moderation: {} }
}));
vi.mock('#lib/state/session.svelte.js', () => ({ session }));
vi.mock('#lib/api.js', async (original) => ({
	...(await original<typeof import('#lib/api.js')>()),
	get
}));

const owner = 'did:plc:ownerownerownerownerowne';
const profile = { did: owner, handle: 'owner.test', labels: [] };
const transport = vi.fn(async (input: RequestInfo | URL) => {
	const url = new URL(String(input));
	expect(url.origin).toBe('https://api.tangled.org');
	return Response.json({ months: [{ start: '2026-10-01', commits: 4 }] });
});

describe('Kit Tangled getProfiles contract', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		session.moderationContext = 'login';
		session.moderation = { prefs: parsePrefs([]).moderation };
	});

	it('only supplies requested, confirmed actors to the installed reader', async () => {
		for (const profiles of [
			[],
			[{ ...profile, did: 'did:plc:other' }],
			[{ ...profile, viewer: { muted: true } }],
			[profile]
		]) {
			get.mockResolvedValueOnce({ profiles });
			const result = await getActivity(owner, {}, { fetch: tangledFetch(transport) });
			expect(result.months.length).toBe(profiles[0] === profile ? 1 : 0);
		}
		expect(get).toHaveBeenCalledWith(
			'app.bsky.actor.getProfiles',
			{ actors: [owner] },
			expect.objectContaining({ signal: expect.any(AbortSignal) })
		);
		expect(transport).toHaveBeenCalledTimes(4);
	});

	it('drops in-flight and subsequent reads on a login change', async () => {
		const fetch = tangledFetch(transport);
		get.mockImplementationOnce(async () => {
			session.moderationContext = 'next login';
			return { profiles: [profile] };
		});
		await expect(
			fetch(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles?actors=${owner}`)
		).rejects.toMatchObject({ name: 'AbortError' });
		await expect(fetch('https://api.tangled.org/')).rejects.toMatchObject({ name: 'AbortError' });
		expect(transport).not.toHaveBeenCalled();
	});

	it('guards every related-owner batch with the reader created for the original viewer', async () => {
		const repos = Array.from({ length: 26 }, (_, index) => ({
			kind: 'forked',
			repo: { name: 'project', ownerDid: `did:web:actor${index}.test` }
		}));
		const reader = tangledReader(async () =>
			Response.json({ months: [{ start: '2026-10-01', repos }] })
		);
		get
			.mockResolvedValueOnce({ profiles: [profile] })
			.mockImplementationOnce(async (_method, params, options) => {
				expect(params.actors).toHaveLength(25);
				expect(options.current).toBe(reader.active);
				session.moderationContext = 'next login';
				return { profiles: [] };
			});
		await expect(activityOf(owner, reader)).rejects.toMatchObject({ name: 'AbortError' });
		expect(get).toHaveBeenCalledTimes(2);
	});

	it('propagates the Kit deadline to the viewer lookup', async () => {
		get.mockImplementationOnce(
			(_method, _params, { signal }) =>
				new Promise((_resolve, reject) =>
					signal.addEventListener('abort', () => reject(signal.reason))
				)
		);
		await expect(
			getActivity(owner, {}, { fetch: tangledFetch(transport), timeout: 50 })
		).rejects.toThrow();
		expect(get.mock.calls[0][2].signal.aborted).toBe(true);
	});
});
