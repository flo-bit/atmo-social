// Streamplace chat while signed in, in a real browser against pnpm dev. The stored login is a
// fixture and every request is mocked, stream.place and its socket included: no real account,
// channel or chat is used, and the message written goes to a fixture server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const alice = { did: 'did:plc:alice', handle: 'alice.test', displayName: 'Alice' };
const streamer = { did: 'did:plc:streamer', handle: 'streamer.test', displayName: 'Streamer' };
const date = '2026-11-18T12:00:00.000Z';

async function login() {
	const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
		'sign',
		'verify'
	]);
	return {
		value: {
			dpopKey: { ...(await crypto.subtle.exportKey('jwk', pair.privateKey)), alg: 'ES256' },
			info: {
				sub: alice.did,
				aud: 'https://alice.pds.fixture.invalid',
				server: {
					issuer: 'https://as.fixture.invalid',
					authorization_endpoint: 'https://as.fixture.invalid/authorize',
					pushed_authorization_request_endpoint: 'https://as.fixture.invalid/par',
					revocation_endpoint: 'https://as.fixture.invalid/revoke',
					token_endpoint: 'https://as.fixture.invalid/token'
				}
			},
			token: {
				scope: 'atproto transition:generic transition:chat.bsky',
				type: 'DPoP',
				access: 'TEST-ONLY-access-alice',
				refresh: 'TEST-ONLY-refresh-alice',
				expires_at: Date.now() + 3600_000
			}
		},
		expiresAt: null,
		revision: 1
	};
}

const livestream = {
	uri: `at://${streamer.did}/place.stream.livestream/one`,
	cid: 'bafyreidummy',
	author: streamer,
	record: { $type: 'place.stream.livestream', title: 'Fixture stream', createdAt: date },
	indexedAt: date
};

test('a signed-in viewer writes chat to their own repository', async () => {
	const browser = await chromium.launch();
	const context = await browser.newContext({
		viewport: { width: 1200, height: 900 },
		serviceWorkers: 'block'
	});
	const written = [];
	const json = (route, body) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
	await context.route(/^https:\/\//, async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const nsid = url.pathname.split('/').at(-1);
		if (url.hostname === 'stream.place') {
			if (url.pathname.startsWith('/api/livestream/')) return json(route, livestream);
			if (nsid === 'place.stream.live.getLiveUsers') return json(route, { streams: [] });
			return route.fulfill({ status: 404, body: '' });
		}
		if (nsid === 'com.atproto.repo.createRecord') {
			const body = JSON.parse(request.postData() ?? '{}');
			written.push({ host: url.hostname, ...body });
			return json(route, {
				uri: `at://${alice.did}/${body.collection}/three`,
				cid: 'bafyreidummy'
			});
		}
		if (nsid === 'app.bsky.actor.getProfile')
			return json(route, url.searchParams.get('actor') === alice.did ? alice : streamer);
		if (nsid === 'com.atproto.identity.resolveHandle') return json(route, { did: streamer.did });
		if (nsid === 'app.bsky.labeler.getServices') return json(route, { views: [] });
		if (nsid === 'app.bsky.notification.getUnreadCount') return json(route, { count: 0 });
		if (nsid === 'chat.bsky.convo.getUnreadCounts') return json(route, { unreadAcceptedConvos: 0 });
		return json(route, {});
	});
	// The channel's socket: nothing arrives, nothing leaves.
	await context.routeWebSocket(/stream\.place/, () => {});
	const errors = [];
	const page = await context.newPage();
	page.on('pageerror', (error) => errors.push(String(error)));
	await page.goto(`${base}/favicon.svg`);
	const stored = await login();
	await page.evaluate((stored) => {
		localStorage.setItem('atcute-oauth:version', '2');
		localStorage.setItem(`atcute-oauth:sessions:did:plc:alice`, JSON.stringify(stored));
		localStorage.setItem('atproto-current-login', 'did:plc:alice');
	}, stored);
	await page.goto(`${base}/profile/streamer.test/live`);
	await page.getByText('Fixture stream').waitFor();
	const box = page.getByRole('textbox').last();
	await box.waitFor();
	await box.fill('hello from a fixture');
	await box.press('Enter');
	await page.getByText('hello from a fixture').waitFor();
	await assert.doesNotReject(async () => {
		for (let i = 0; i < 50 && !written.length; i++) await page.waitForTimeout(100);
	});
	assert.equal(written.length, 1);
	assert.equal(written[0].host, 'alice.pds.fixture.invalid');
	assert.equal(written[0].repo, alice.did);
	assert.equal(written[0].collection, 'place.stream.chat.message');
	assert.equal(written[0].record.text, 'hello from a fixture');
	assert.equal(written[0].record.streamer, streamer.did);
	assert.deepEqual(errors, []);
	await page.screenshot({ path: process.env.SCREENSHOT ?? '/dev/null' }).catch(() => {});
	await browser.close();
});
