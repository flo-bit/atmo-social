// Streamplace in a real browser against pnpm dev. Every request is mocked, stream.place and its
// socket included: no real account, channel or chat is used. Logins are fixtures, and the one
// message written goes to a fixture server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	adult,
	alice,
	base,
	blocked,
	carol,
	channel,
	chatMessage,
	date,
	ghost,
	linkPost,
	lookedUp,
	muted,
	open,
	row,
	rude,
	say,
	streamer,
	tileUri,
	tiler,
	tilerDown,
	tilerGone,
	tilerHidden,
	tilerWarned
} from './fixtures/stream.mjs';

test('a signed-in viewer writes chat to their own repository', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await page.goto(`${base}/profile/streamer.test/live`);
		await page.getByText('Streamer live').waitFor();
		const box = page.getByRole('textbox').last();
		await box.waitFor();
		await box.fill('hello from a fixture');
		await box.press('Enter');
		await page.getByText('hello from a fixture').waitFor();
		for (let i = 0; i < 50 && !state.written.length; i++) await page.waitForTimeout(100);
		assert.equal(state.written.length, 1);
		assert.equal(state.written[0].host, 'alice.pds.fixture.invalid');
		assert.equal(state.written[0].repo, alice.did);
		assert.equal(state.written[0].collection, 'place.stream.chat.message');
		assert.equal(state.written[0].record.text, 'hello from a fixture');
		assert.equal(state.written[0].record.streamer, streamer.did);
		assert.deepEqual(errors, []);
		if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT });
	} finally {
		await browser.close();
	}
});

test('a stream link in a post with covered media shows no picture and nothing to play', async () => {
	const { browser, page, errors } = await open({
		signedIn: false,
		posts: { open: linkPost('open'), adult: linkPost('adult', ['porn']) }
	});
	try {
		// Uncovered: the card has its picture and a play button.
		await page.goto(`${base}/profile/streamer.test/post/open`);
		const card = page.locator('[data-stream-embed]');
		await card.waitFor();
		assert.equal(await card.getAttribute('data-stream-embed'), 'card');
		assert.equal(await card.getByRole('button', { name: /^Play/ }).count(), 1);
		// Adult content, signed out: covered for good, so no picture and nothing that plays.
		await page.goto(`${base}/profile/streamer.test/post/adult`);
		const covered = page.locator('[data-stream-embed="row"]');
		await covered.waitFor();
		assert.equal(await covered.locator('img').count(), 0);
		assert.equal(await covered.locator('button').count(), 0);
		assert.equal(await page.getByRole('button', { name: /^Play/ }).count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a blocked account has no Live link, no channel and no place on Live', async () => {
	const { browser, page, state, errors } = await open({ live: [streamer, blocked, muted] });
	try {
		await page.goto(`${base}/profile/blocked.test`);
		await page.getByText('You have blocked this account.').waitFor();
		await page.waitForTimeout(1000);
		assert.equal(await page.getByRole('link', { name: /^Live/ }).count(), 0);

		await page.goto(`${base}/profile/streamer.test`);
		await page.getByRole('link', { name: /Streamer live/ }).waitFor();

		const sockets = state.sockets;
		await page.goto(`${base}/profile/blocked.test/live`);
		await page.getByText('Blocked account').waitFor();
		assert.equal(state.sockets, sockets, 'no socket for a blocked channel');

		await page.goto(`${base}/profile/muted.test/live`);
		await page.getByRole('button', { name: 'Show' }).waitFor();
		assert.equal(state.sockets, sockets, 'no socket before Show');

		await page.goto(`${base}/live`);
		await page.getByText('Streamer live').waitFor();
		assert.equal(await page.getByText('Blocked live').count(), 0);
		assert.equal(await page.getByText('Muted live').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a node that never answers ends in a calm error, not a spinner', async () => {
	const { browser, page, errors } = await open({ signedIn: false, hang: true });
	try {
		await page.goto(`${base}/live`);
		await page.getByText('Streamplace did not answer').waitFor({ timeout: 15_000 });
		await page.getByRole('button', { name: 'Try again' }).waitFor();

		await page.goto(`${base}/profile/streamer.test/video/abc`);
		await page.getByText('Streamplace did not answer').waitFor({ timeout: 15_000 });

		// The channel goes on without the node's answer and lets the socket decide.
		await page.goto(`${base}/profile/streamer.test/live`);
		await page.getByRole('heading', { name: 'Chat' }).waitFor({ timeout: 15_000 });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('an adult-labelled streamer shows nothing of theirs, and nothing is asked before Show', async () => {
	const { browser, page, state, errors } = await open({ signedIn: false, live: [streamer, adult] });
	try {
		// Their profile: no Live link, and the Streamplace section is a notice, not pictures.
		await page.goto(`${base}/profile/adult.test`);
		await page.getByRole('radio', { name: 'Video' }).click();
		await page.locator('[data-stream-gate="hidden"]').waitFor();
		assert.equal(await page.locator('main img[src*="bafkreithumb"]').count(), 0);
		assert.equal(await page.getByRole('link', { name: /Adult live/ }).count(), 0);

		// Their channel and video pages: the notice, and no request to stream.place at all.
		const before = state.node.length;
		await page.goto(`${base}/profile/adult.test/live`);
		await page.locator('[data-stream-gate="hidden"]').waitFor();
		await page.goto(`${base}/profile/adult.test/video/v1`);
		await page.locator('[data-stream-gate="hidden"]').waitFor();
		await page.waitForTimeout(500);
		const asked = state.node.slice(before).filter((path) => !path.endsWith('getLiveUsers'));
		assert.deepEqual(asked, []);

		// A muted channel: nothing asked until Show, then the channel is read.
		const { browser: second, page: muting, state: seen } = await open({ live: [muted] });
		try {
			await muting.goto(`${base}/profile/muted.test/live`);
			await muting.getByRole('button', { name: 'Show' }).waitFor();
			await muting.waitForTimeout(500);
			assert.equal(seen.node.filter((path) => path.startsWith('/api/livestream/')).length, 0);
			await muting.getByRole('button', { name: 'Show' }).click();
			await muting.getByRole('heading', { name: 'Chat' }).waitFor();
			assert.ok(seen.node.some((path) => path.startsWith('/api/livestream/')));
		} finally {
			await second.close();
		}
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a stream link whose author cannot be looked up shows no picture', async () => {
	const { browser, page, errors } = await open({
		signedIn: false,
		failProfiles: true,
		posts: { open: linkPost('open') }
	});
	try {
		await page.goto(`${base}/profile/streamer.test/post/open`);
		const card = page.locator('[data-stream-embed="row"]');
		await card.waitFor();
		assert.equal(await card.locator('img').count(), 0);
		assert.equal(await card.locator('button').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('on a phone the channel fits the screen: the message box in view, no bottom bar, no New post', async () => {
	for (const signedIn of [true, false]) {
		const { browser, page, errors } = await open({ signedIn, mobile: true });
		try {
			await page.goto(`${base}/profile/streamer.test/live`);
			await page.getByRole('heading', { name: 'Chat' }).waitFor();
			const field = signedIn
				? page.getByRole('textbox', { name: 'Chat message' })
				: page.getByRole('button', { name: 'Sign in to chat' });
			await field.waitFor();
			await page.waitForTimeout(300);
			const inView = async (height) => {
				const box = await field.boundingBox();
				assert.ok(
					box.y > 0 && box.y + box.height <= height,
					`the field ends at ${box.y + box.height} of ${height}`
				);
				return box;
			};
			// At the bottom of the window, with nothing to scroll and nothing over it.
			const box = await inView(844);
			assert.ok(box.y + box.height > 844 - 40, `the field sits at ${box.y}, not at the bottom`);
			assert.equal(
				await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
				0,
				'the page scrolls'
			);
			assert.equal(await page.getByRole('navigation', { name: 'Navigation' }).count(), 0);
			assert.equal(await page.getByRole('button', { name: 'New post' }).count(), 0);
			const top = await page.evaluate(
				([x, y]) => !!document.elementFromPoint(x, y)?.closest('[aria-label="Chat"]'),
				[box.x + box.width / 2, box.y + box.height / 2]
			);
			assert.ok(top, 'something covers the field');
			if (signedIn)
				assert.ok(
					(await field.evaluate((node) => parseFloat(getComputedStyle(node).fontSize))) >= 16,
					'the field is small enough for a phone to zoom in on it'
				);

			// The keyboard opens: the window keeps its size, only what can be seen of it shrinks.
			await page.evaluate(() => {
				Object.defineProperty(window.visualViewport, 'height', { value: 500, configurable: true });
				window.visualViewport.dispatchEvent(new Event('resize'));
			});
			await page.waitForTimeout(200);
			await inView(500);
			// The page is no taller than what can be seen: there is nothing to pan into.
			assert.ok(
				(await page.evaluate(() => document.querySelector('main').offsetHeight)) <= 500,
				'the page is taller than the channel'
			);
			const height = () =>
				page
					.locator('[data-channel]')
					.evaluate((node) => node.style.getPropertyValue('--channel-height'));
			const open = await height();
			assert.equal(open, '443px');
			// Where the browser pans what is seen under the keyboard, the channel follows.
			await page.evaluate(() => {
				Object.defineProperty(window.visualViewport, 'offsetTop', {
					value: 120,
					configurable: true
				});
				window.visualViewport.dispatchEvent(new Event('scroll'));
			});
			await page.waitForTimeout(100);
			// Further events while panned (the browser sends many) do not eat into its height.
			for (let again = 0; again < 3; again++) {
				await page.evaluate(() => window.visualViewport.dispatchEvent(new Event('scroll')));
				await page.waitForTimeout(50);
			}
			assert.equal(await height(), open, 'the channel shrank while panned');
			const panned = await field.boundingBox();
			assert.ok(
				panned.y >= 120 && panned.y + panned.height <= 620,
				`panned, the field is at ${panned.y}`
			);
			await page.evaluate(() => {
				delete window.visualViewport.offsetTop;
				window.visualViewport.dispatchEvent(new Event('scroll'));
			});
			await page.waitForTimeout(100);
			assert.equal(await height(), open, 'the channel stayed short after the pan');
			const back = await field.boundingBox();
			assert.ok(back.y + back.height > 500 - 40, `the field is at ${back.y}, not at the bottom`);
			// The player gives way too: never more than two fifths of the room.
			const player = await page.locator('[data-channel-player]').boundingBox();
			assert.ok(player.height <= (500 - 57) * 0.4 + 1, `the player is ${player.height}px tall`);
			// The player stays; the title makes room for the chat.
			assert.ok(await page.locator('[data-channel-player]').isVisible());
			assert.equal(await page.getByRole('heading', { name: 'Streamer live' }).isVisible(), false);
			await page.evaluate(() => {
				delete window.visualViewport.height;
				window.visualViewport.dispatchEvent(new Event('resize'));
			});
			await page.waitForTimeout(200);
			await inView(844);
			await page.getByRole('heading', { name: 'Streamer live' }).waitFor();

			// The video page keeps the bottom bar, without New post; Live has both.
			await page.goto(`${base}/profile/streamer.test/video/v1`);
			await page.getByRole('navigation', { name: 'Navigation' }).waitFor();
			await page.getByRole('heading', { name: 'Video', exact: true }).waitFor();
			await page.waitForTimeout(300);
			assert.equal(await page.getByRole('button', { name: 'New post' }).count(), 0);
			await page.goto(`${base}/live`);
			await page.getByText('Streamer live').waitFor();
			assert.equal(await page.getByRole('button', { name: 'New post' }).count(), signedIn ? 1 : 0);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
});

test('on a wide screen the channel keeps chat beside the player without a floating button over it', async () => {
	const { browser, page, errors } = await open();
	try {
		await page.goto(`${base}/profile/streamer.test/live`);
		await page.getByRole('heading', { name: 'Chat' }).waitFor();
		const chat = await page.getByRole('region', { name: 'Chat' }).boundingBox();
		const player = await page.locator('[data-channel-player]').boundingBox();
		assert.ok(chat.x >= player.x + player.width - 1, 'the chat is not beside the player');
		assert.equal(Math.round(chat.height), 900 - 56);
		const compose = page.getByRole('button', { name: 'New post', exact: true });
		assert.equal(await compose.count(), 0);
		await page.goto(`${base}/live`);
		await compose.waitFor();
		const box = await compose.boundingBox();
		const { width, height } = page.viewportSize();
		assert.equal(width - box.x - box.width, 16);
		assert.equal(height - box.y - box.height, 16);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a phone on its side has the chat beside the player, both in view', async () => {
	for (const viewport of [
		{ width: 844, height: 390 },
		{ width: 932, height: 430 }
	]) {
		const { browser, page, errors } = await open({ mobile: true, viewport });
		try {
			await page.goto(`${base}/profile/streamer.test/live`);
			await page.getByRole('heading', { name: 'Chat' }).waitFor();
			const field = page.getByRole('textbox', { name: 'Chat message' });
			await field.waitFor();
			await page.waitForTimeout(300);
			const box = await field.boundingBox();
			assert.ok(box.y + box.height <= viewport.height, `the field ends at ${box.y + box.height}`);
			const chat = await page.getByRole('region', { name: 'Chat' }).boundingBox();
			const player = await page.locator('[data-channel-player]').boundingBox();
			assert.ok(chat.x >= player.x + player.width - 1, 'the chat is not beside the player');
			assert.ok(player.y + player.height <= viewport.height, 'the player does not fit');
			assert.ok(player.height > 150, `the player is ${player.height}px tall`);
			assert.equal(
				await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
				0,
				'the page scrolls'
			);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
});

test('a mini-app in a chat message is a small card, read from the app, that opens over the stream', async () => {
	const { browser, page, state, errors } = await channel();
	try {
		const message = chatMessage(carol, `Try this ${tileUri(tiler)}`);
		await say(page, state, message);
		const card = row(page, message).locator('[data-tile]');
		await card.getByText('Tiler’s game').waitFor();
		await card.getByText('Mini-app by @tiler.test').waitFor();
		assert.match(await card.locator('img').getAttribute('src'), /bafkreishot/);
		// The at-URI is left out of the text it ends.
		assert.equal(await row(page, message).getByText('at://').count(), 0);
		await row(page, message).getByText('Try this').waitFor();
		// One row, in the chat's column.
		const box = await card.boundingBox();
		const chat = await page.getByRole('region', { name: 'Chat' }).boundingBox();
		assert.equal(Math.round(box.height), 56);
		assert.ok(box.x >= chat.x && box.x + box.width <= chat.x + chat.width, 'the card is wider');
		// The card is the app's: the author's directory and server are never asked.
		assert.deepEqual(state.cards, [tileUri(tiler)]);
		assert.ok(!state.hosts.has('plc.directory'), 'the DID directory was asked');

		// Opened, it is over the stream, which stays as it was.
		await page
			.locator('[data-channel-player] > *')
			.first()
			.evaluate((node) => {
				node.dataset.kept = 'yes';
			});
		await card.getByRole('button', { name: /^Play mini-app by @tiler\.test/ }).click();
		const tile = page.getByRole('dialog', { name: /mini-app by @tiler\.test/i });
		await tile.waitFor();
		const area = await tile.boundingBox();
		assert.ok(
			area.width >= 1199 && area.height >= 899,
			`the mini-app is ${area.width}×${area.height}`
		);
		// The chat goes on underneath.
		const later = chatMessage(carol, 'still chatting');
		await say(page, state, later);
		await row(page, later).waitFor({ state: 'attached' });
		await tile.getByRole('button', { name: 'Stop mini-app' }).click();
		await tile.waitFor({ state: 'hidden' });
		await row(page, later).getByText('still chatting').waitFor();
		assert.equal(
			await page.locator('[data-channel-player] [data-kept="yes"]').count(),
			1,
			'the player was started again'
		);
		// The keyboard is back on the card.
		assert.equal(
			await page.evaluate(() => document.activeElement?.getAttribute('aria-label')),
			'Play mini-app by @tiler.test'
		);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a mini-app card in chat shows nothing of the mini-app unless the sender and its author may be shown', async () => {
	const { browser, page, state, errors } = await channel();
	try {
		const hidden = chatMessage(carol, `Hidden author ${tileUri(tilerHidden)}`);
		const warned = chatMessage(carol, `Warned author ${tileUri(tilerWarned)}`);
		const rudeSender = chatMessage(rude, `Warned sender ${tileUri(tiler, 'rude')}`);
		const unknownSender = chatMessage(ghost, `Unknown sender ${tileUri(tiler, 'ghost')}`);
		const blockedSender = chatMessage(blocked, `Blocked sender ${tileUri(tiler, 'blocked')}`);
		const gone = chatMessage(carol, `Gone ${tileUri(tilerGone)}`);
		const down = chatMessage(carol, `Down ${tileUri(tilerDown)}`);
		const several = chatMessage(
			carol,
			['a', 'b', 'c', 'd'].map((rkey) => tileUri(tiler, `3n3p2o7y7g22${rkey}`)).join(' ')
		);
		await say(
			page,
			state,
			hidden,
			warned,
			rudeSender,
			unknownSender,
			blockedSender,
			gone,
			down,
			several
		);
		await row(page, several).locator('[data-tile]').first().waitFor();
		await lookedUp(page, state, [carol, rude, ghost, blocked, tiler, tilerHidden, tilerWarned]);

		// Labels that hide the author: the at-URI as written, nothing of theirs asked for.
		assert.equal(await row(page, hidden).locator('[data-tile]').count(), 0);
		await row(page, hidden).getByText(tileUri(tilerHidden)).waitFor();
		assert.ok(!state.cards.includes(tileUri(tilerHidden)), 'a hidden author’s card was asked for');

		// A label that warns, on the author or on the sender: covered, with the reason and Show.
		for (const message of [warned, rudeSender]) {
			const card = row(page, message).locator('[data-tile]');
			await card.getByText('Content warning').waitFor();
			assert.equal(await card.locator('img').count(), 0);
			assert.equal(await card.getByText('’s game').count(), 0);
			await card.getByRole('button', { name: 'Show' }).click();
			await card.getByText(/’s game/).waitFor();
		}

		// A sender who could not be looked up: the at-URI as written, and no card asked for.
		assert.equal(await row(page, unknownSender).locator('[data-tile]').count(), 0);
		await row(page, unknownSender).getByText(tileUri(tiler, 'ghost')).waitFor();
		assert.ok(!state.cards.includes(tileUri(tiler, 'ghost')));

		// A blocked sender's message is not there at all, nor its card.
		assert.equal(await row(page, blockedSender).count(), 0);
		assert.ok(!state.cards.includes(tileUri(tiler, 'blocked')));

		// No such mini-app, or its card could not be had: the at-URI as written.
		for (const [message, who] of [
			[gone, tilerGone],
			[down, tilerDown]
		]) {
			assert.equal(await row(page, message).locator('[data-tile]').count(), 0);
			await row(page, message).getByText(tileUri(who)).waitFor();
		}

		// Several: a card each, three at most; the fourth stays in the text.
		assert.equal(await row(page, several).locator('[data-tile]').count(), 3);
		await row(page, several).getByText(tileUri(tiler, '3n3p2o7y7g22d')).waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a sender not checked yet shows only the card’s room, and the chat does not jump when it comes', async () => {
	const { browser, page, state, errors } = await channel({ holdProfiles: [carol.did] });
	try {
		const message = chatMessage(carol, `Look ${tileUri(tiler)}`);
		await say(page, state, message);
		const room = row(page, message).locator('[data-embed-pending]');
		await room.waitFor();
		await lookedUp(page, state, [tiler]);
		// Nothing of the mini-app, and its card not even asked for.
		assert.equal(await row(page, message).locator('[data-tile]').count(), 0);
		assert.equal(await row(page, message).locator('img').count(), 0);
		assert.deepEqual(state.cards, []);
		const before = await row(page, message).boundingBox();
		assert.equal(Math.round((await room.boundingBox()).height), 56);

		state.release();
		await row(page, message).locator('[data-tile]').getByText('Tiler’s game').waitFor();
		const after = await row(page, message).boundingBox();
		assert.equal(after.height, before.height, 'the message changed its height');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a chat message hidden by the streamer takes its mini-app card with it', async () => {
	const { browser, page, state, errors } = await channel();
	try {
		const message = chatMessage(carol, `Play ${tileUri(tiler)}`);
		await say(page, state, message);
		await row(page, message).locator('[data-tile]').getByText('Tiler’s game').waitFor();
		await say(page, state, {
			$type: 'place.stream.chat.gate',
			hiddenMessage: message.uri,
			streamer: streamer.did,
			createdAt: date
		});
		await row(page, message).waitFor({ state: 'detached' });
		assert.equal(await page.locator('[data-tile]').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('on a phone the chat’s mini-app card fits its column and opens over the whole screen', async () => {
	const { browser, page, state, errors } = await channel({ mobile: true });
	try {
		const message = chatMessage(carol, `On a phone ${tileUri(tiler)}`);
		await say(page, state, message);
		const card = row(page, message).locator('[data-tile]');
		await card.getByText('Tiler’s game').waitFor();
		const box = await card.boundingBox();
		assert.equal(Math.round(box.height), 56);
		assert.ok(box.x >= 0 && box.x + box.width <= 390, `the card ends at ${box.x + box.width}`);
		await card.getByRole('button', { name: /^Play mini-app/ }).tap();
		const tile = page.getByRole('dialog', { name: /mini-app by @tiler\.test/i });
		await tile.waitFor();
		const area = await tile.boundingBox();
		assert.ok(
			area.width >= 389 && area.height >= 843,
			`the mini-app is ${area.width}×${area.height}`
		);
		await page.goBack();
		await tile.waitFor({ state: 'hidden' });
		await page.getByRole('heading', { name: 'Chat' }).waitFor();
		assert.match(page.url(), /\/profile\/streamer\.test\/live$/);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a mini-app in a video’s description is the small card, unless its author may not be shown', async () => {
	const description = `Made with this:\n${tileUri(tiler)}\nand this one:\n${tileUri(tilerHidden)}`;
	const { browser, page, state, errors } = await open({ video: { description } });
	try {
		await page.goto(`${base}/profile/streamer.test/video/v1`);
		const card = page.locator(`[data-tile-line="${tileUri(tiler)}"] [data-tile]`);
		await card.getByText('Tiler’s game').waitFor();
		assert.equal(Math.round((await card.boundingBox()).height), 56);
		await page.getByText('Made with this:').waitFor();
		await page.getByText(tileUri(tilerHidden)).waitFor();
		assert.equal(await page.locator('[data-tile]').count(), 1);
		assert.deepEqual(state.cards, [tileUri(tiler)]);
		await card.getByRole('button', { name: /^Play mini-app by @tiler\.test/ }).click();
		await page.getByRole('dialog', { name: /mini-app by @tiler\.test/i }).waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

/** Follows a link inside the app, as a click on one would. */
const follow = (page, href) =>
	page.evaluate((href) => {
		const link = Object.assign(document.createElement('a'), { href });
		document.body.append(link);
		link.click();
		link.remove();
	}, href);

for (const mobile of [false, true]) {
	test(`a stream left playing goes on in the corner (${mobile ? 'phone' : 'desktop'})`, async () => {
		const { browser, page, state, errors } = await channel({ mobile });
		// Segments keep coming, as from a stream that is live.
		const segment = () =>
			state.socket?.send(
				JSON.stringify({
					$type: 'place.stream.segment',
					id: String(Date.now()),
					creator: streamer.did,
					startTime: new Date().toISOString(),
					duration: 2e9
				})
			);
		const segments = setInterval(segment, 1000);
		try {
			const mini = page.locator('[data-mini-player]');
			await page.locator('[data-channel-player] video').waitFor();
			await page.evaluate(() => (document.querySelector('video').dataset.mark = 'kept'));
			assert.equal(await mini.isHidden(), true, 'not on the stream’s own page');
			const before = state.sockets;
			await follow(page, '/profile/carol.test');
			await mini.waitFor();
			// The same player, moved: not a new one.
			assert.equal(await mini.locator('video').getAttribute('data-mark'), 'kept');
			// Chat that comes now shows over it, after its sender's check; a blocked one never.
			const hi = chatMessage(carol, 'hello from carol');
			const no = chatMessage(blocked, 'from a blocked account');
			await say(page, state, no, hi);
			await mini.locator(`[data-pop="${hi.uri}"]`).getByText('hello from carol').waitFor();
			assert.equal(await mini.locator(`[data-pop="${no.uri}"]`).count(), 0);
			if (process.env.SCREENSHOTS)
				await page.screenshot({
					path: `${process.env.SCREENSHOTS}/mini-player-${mobile ? 'phone' : 'desktop'}.png`
				});
			await mini.locator(`[data-pop="${hi.uri}"]`).waitFor({ state: 'detached', timeout: 8000 });
			if (mobile) {
				// Above the bottom bar.
				const box = await mini.boundingBox();
				const bar = await page.getByRole('navigation', { name: 'Navigation' }).boundingBox();
				assert.ok(box.y + box.height <= bar.y, `the player ends at ${box.y + box.height}`);
			}
			// Back to the stream: the page takes the player over, on the same socket.
			await mini.locator('> a').click();
			await page.waitForURL(/\/profile\/streamer\.test\/live$/);
			await page.locator('[data-channel-player] video[data-mark="kept"]').waitFor();
			assert.equal(await mini.isHidden(), true);
			assert.equal(state.sockets, before);
			// A channel page that does not take the player (behind its warning) leaves it here.
			await follow(page, '/profile/streamer.test');
			await mini.waitFor();
			await follow(page, '/profile/muted.test/live');
			await page.locator('[data-stream-gate]').waitFor();
			assert.equal(await mini.isVisible(), true);
			// Closed: nothing plays and the socket goes.
			await follow(page, '/profile/carol.test');
			await mini.waitFor();
			await mini.getByRole('button', { name: 'Close' }).click();
			await mini.waitFor({ state: 'hidden' });
			assert.equal(await page.locator('video').count(), 0);
			assert.deepEqual(errors, []);
		} finally {
			clearInterval(segments);
			await browser.close();
		}
	});
}

test('a stream that stops goes from the corner by itself', async () => {
	const { browser, page, errors } = await channel();
	try {
		const mini = page.locator('[data-mini-player]');
		await page.locator('[data-channel-player] video').waitFor();
		await follow(page, '/profile/carol.test');
		await mini.waitFor();
		// No segments: no longer live after 15 s, and the socket goes with it.
		await mini.waitFor({ state: 'hidden', timeout: 25_000 });
		assert.equal(await page.locator('video').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});
