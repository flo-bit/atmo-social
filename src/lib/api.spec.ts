import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { APPVIEW, ApiError, get, post, setHandler, settleAuth } from './api.js';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', ...headers }
	});

describe('api get() proxy routing', () => {
	beforeAll(() => {
		settleAuth();
	});

	afterEach(() => {
		setHandler(null, null);
	});

	it('routes through options.proxy with the atproto-proxy header when signed in', async () => {
		const seen: { pathname: string; headers: Headers }[] = [];
		setHandler(
			{
				handle: async (pathname, init) => {
					seen.push({ pathname, headers: new Headers(init.headers) });
					return json({ feed: [{ record: 'at://did:plc:alice/site.standard.document/1' }] });
				}
			},
			'did:plc:viewer'
		);

		const data = await get(
			'club.foryou.feed.getFeedSkeleton' as any,
			{ nsid: 'site.standard.document', limit: 24, cursor: undefined },
			{ proxy: 'did:web:foryou.club#fy_club' }
		);

		expect(data).toEqual({
			feed: [{ record: 'at://did:plc:alice/site.standard.document/1' }]
		});
		expect(seen).toHaveLength(1);
		expect(seen[0].pathname).toBe(
			'/xrpc/club.foryou.feed.getFeedSkeleton?nsid=site.standard.document&limit=24'
		);
		expect(seen[0].headers.get('atproto-proxy')).toBe('did:web:foryou.club#fy_club');
		expect(seen[0].headers.get('atproto-accept-labelers')).toBeNull();
	});

	it('keeps routing regular app.bsky queries through appview with labelers', async () => {
		const seen: Headers[] = [];
		setHandler(
			{
				handle: async (_pathname, init) => {
					seen.push(new Headers(init.headers));
					return json({ profiles: [] });
				}
			},
			'did:plc:viewer'
		);

		await get('app.bsky.actor.getProfiles', { actors: ['did:plc:alice'] });

		expect(seen).toHaveLength(1);
		expect(seen[0].get('atproto-proxy')).toBe(APPVIEW);
		expect(seen[0].get('atproto-accept-labelers')).toContain('did:plc:ar7c4by46qjdydhdevvrndac');
	});

	it('rejects cleanly with AuthRequired (401) when signed out and options.proxy is set', async () => {
		setHandler(null, null);

		await expect(
			get(
				'club.foryou.feed.getFeedSkeleton' as any,
				{ nsid: 'site.standard.document' },
				{ proxy: 'did:web:foryou.club#fy_club' }
			)
		).rejects.toMatchObject({ error: 'AuthRequired', status: 401 });

		await expect(
			get(
				'app.bsky.feed.getFeedSkeleton',
				{ feed: 'at://did:plc:x/app.bsky.feed.generator/for-you' },
				{ proxy: 'did:web:foryou.club#fy_club' }
			)
		).rejects.toMatchObject({ error: 'AuthRequired', status: 401 });
	});

	it('rejects with AccountChanged when the signed-in account switches mid-request', async () => {
		let resolveRequest!: (response: Response) => void;
		setHandler(
			{
				handle: () =>
					new Promise<Response>((resolve) => {
						resolveRequest = resolve;
					})
			},
			'did:plc:first'
		);

		const pending = get(
			'club.foryou.feed.getFeedSkeleton' as any,
			{ limit: 10 },
			{ proxy: 'did:web:foryou.club#fy_club' }
		);

		// Wait a microtask so get() passes authPending and starts the request.
		await Promise.resolve();
		setHandler({ handle: vi.fn(async () => json({})) }, 'did:plc:second');
		resolveRequest(json({ feed: [] }));

		await expect(pending).rejects.toBeInstanceOf(ApiError);
		await expect(pending).rejects.toMatchObject({ error: 'AccountChanged', status: 409 });
	});

	it('does not send viewer-bound reads or writes after an account switch during auth', async () => {
		const handler = { handle: vi.fn(async () => json({})) };
		const account = 'did:plc:first';
		setHandler(handler, account);
		const reading = get('com.atproto.repo.listRecords', { repo: account }, { account });
		const writing = post('com.atproto.repo.applyWrites', { repo: account }, { account });
		setHandler(handler, 'did:plc:second');
		setHandler(handler, account);
		await expect(reading).rejects.toMatchObject({ error: 'AccountChanged' });
		await expect(writing).rejects.toMatchObject({ error: 'AccountChanged' });
		expect(handler.handle).not.toHaveBeenCalled();
	});

	it('fences direct same-DID reauthorization but preserves a refresh in the same login', async () => {
		const account = 'did:plc:first';
		const first = { handle: vi.fn(async () => json({})) };
		const second = { handle: vi.fn(async () => json({})) };
		setHandler(first, account);
		const reading = get('com.atproto.repo.listRecords', { repo: account }, { current: () => true });
		const writing = post(
			'com.atproto.repo.createRecord',
			{ repo: account },
			{ current: () => true }
		);
		const batch = post('com.atproto.repo.applyWrites', { repo: account }, { account });
		expect(setHandler(second, account)).toBe(true);
		for (const pending of [reading, writing, batch])
			await expect(pending).rejects.toMatchObject({ error: 'AccountChanged' });
		expect(first.handle).not.toHaveBeenCalled();
		expect(second.handle).not.toHaveBeenCalled();
		setHandler(first, account, 'login');
		const refresh = get('com.atproto.repo.listRecords', { repo: account }, { account });
		expect(setHandler(second, account, 'login')).toBe(false);
		await expect(refresh).resolves.toEqual({});
		expect(second.handle).toHaveBeenCalledTimes(1);
		let active = true;
		setHandler(second, account, 'login', () => active);
		const stale = post('com.atproto.repo.applyWrites', { repo: account }, { account });
		active = false;
		await expect(stale).rejects.toMatchObject({ error: 'AccountChanged' });
		expect(second.handle).toHaveBeenCalledTimes(1);
	});

	it('attaches retryAfter on 429 responses from a proxied endpoint', async () => {
		setHandler(
			{
				handle: async () =>
					json({ error: 'RateLimitExceeded', message: 'Slow down' }, 429, { 'retry-after': '12' })
			},
			'did:plc:viewer'
		);

		await expect(
			get(
				'club.foryou.feed.getFeedSkeleton' as any,
				{ limit: 10 },
				{ proxy: 'did:web:foryou.club#fy_club' }
			)
		).rejects.toMatchObject({
			error: 'RateLimitExceeded',
			status: 429,
			retryAfter: 12_000
		});
	});
});
