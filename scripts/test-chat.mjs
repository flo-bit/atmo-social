// Chat in a real browser against pnpm dev and the pretend chat service in chat-fixture.mjs.
// No real account, credentials or remote writes are used.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ada, ben, cleo, dan, eve, fay, me, openChat, world } from './chat-fixture.mjs';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (check, what, timeout = 8000) => {
	const end = Date.now() + timeout;
	for (;;) {
		const value = await check();
		if (value) return value;
		if (Date.now() > end) assert.fail(`Timed out: ${what}`);
		await wait(100);
	}
};
const run = (name, body, options = {}) =>
	test(name, async () => {
		const chat = world();
		options.before?.(chat);
		const app = await openChat(chat, options);
		try {
			await body({ chat, ...app });
			assert.deepEqual(app.errors, []);
			// Every request followed the lexicons, and so did every answer of the pretend service.
			assert.deepEqual([...new Set(chat.invalid)], []);
		} finally {
			await app.browser.close();
		}
	});
const unread = (page, id) => page.locator(`a[href="/messages/${id}"]`).getByText('unread').count();
const calls = (chat, name) => chat.calls.filter((nsid) => nsid.endsWith(name)).length;

run(
	'reading a conversation clears its badge in the list and the navigation, and stays cleared',
	async ({ chat, page, list, convo, badge }) => {
		await list();
		await until(
			async () => (await badge()) === 2,
			'two unread chats (the muted one does not count)'
		);
		assert.equal(await unread(page, 'ada'), 1);
		await convo('ada');
		// At once, before the server has answered anything.
		await until(async () => (await badge()) === 1, 'navigation count drops');
		await until(() => chat.convos.get('ada').unreadCount === 0, 'the server was told');
		await page.goBack();
		await page.locator('a[href="/messages/ada"]').waitFor();
		assert.equal(await unread(page, 'ada'), 0);
		// Later refreshes of the list and the count do not bring it back.
		await wait(2500);
		assert.equal(await unread(page, 'ada'), 0);
		assert.equal(await badge(), 1);
	}
);

run(
	'a failed read is sent again until the server has it',
	async ({ chat, page, list, convo, badge }) => {
		await list();
		await until(async () => (await badge()) === 2, 'counts loaded');
		chat.failing.add('chat.bsky.convo.updateRead');
		await convo('ada');
		await until(() => calls(chat, 'updateRead') >= 2, 'a second attempt');
		assert.equal(chat.convos.get('ada').unreadCount, 3);
		// Meanwhile it reads as read here, and a refetched list does not undo that.
		await page.goBack();
		await page.locator('a[href="/messages/ada"]').waitFor();
		await wait(800);
		assert.equal(await unread(page, 'ada'), 0);
		chat.failing.clear();
		await until(
			() => chat.convos.get('ada').unreadCount === 0,
			'the read reaches the server',
			15000
		);
		await until(async () => (await badge()) === 1, 'count settles');
	}
);

run(
	'a conversation opened from cache and left quickly is still marked read',
	async ({ chat, page, list, badge }) => {
		await list();
		await page.locator('a[href="/messages/ada"]').hover();
		await until(() => calls(chat, 'getMessages') >= 1, 'prefetched');
		await wait(300);
		await page.locator('a[href="/messages/ada"]').click();
		await page.getByRole('log').getByText('HDMI cable').waitFor();
		await page.goBack();
		await until(() => chat.convos.get('ada').unreadCount === 0, 'the server was told');
		assert.equal(await unread(page, 'ada'), 0);
		await until(async () => (await badge()) === 1, 'count');
	}
);

run(
	'messages arriving in the open conversation are read as they come; elsewhere they count',
	async ({ chat, page, convo, home, list, badge }) => {
		await convo('ada');
		await until(() => chat.convos.get('ada').unreadCount === 0, 'read on open');
		chat.say('ada', ada, 'One more thing');
		await page.getByText('One more thing').waitFor();
		await until(() => chat.convos.get('ada').unreadCount === 0, 'read on arrival');
		await until(async () => (await badge()) === 1, 'only the group is unread');
		// Away from chat, the one poller still feeds the navigation.
		await home();
		chat.say('ben', ben, 'Are you there?');
		await until(async () => (await badge()) === 2, 'navigation count rises on Home', 40000);
		// A muted chat does not.
		chat.say('muted', cleo, 'Newsletter no. 43');
		await list();
		await page.getByText('Newsletter no. 43').waitFor();
		assert.equal(await badge(), 2);
		assert.equal(await unread(page, 'ben'), 1);
	}
);

run(
	'the list follows the log: new messages, reads elsewhere, new chats and requests',
	async ({ chat, page, list, badge }) => {
		await list();
		await until(async () => (await badge()) === 2, 'counts loaded');
		const rows = () =>
			page
				.locator('a[href^="/messages/"]')
				.evaluateAll((links) => links.map((a) => a.getAttribute('href')));
		chat.say('ben', ben, 'Lunch?');
		await page.getByText('Lunch?').waitFor();
		assert.equal((await rows())[0], '/messages/ben');
		// Read on another device.
		chat.handle('chat.bsky.convo.updateRead', new URLSearchParams(), { convoId: 'ben' });
		await until(async () => (await unread(page, 'ben')) === 0, 'read elsewhere clears the row');
		await until(async () => (await badge()) === 2, 'and the count');
		// A chat nobody had before.
		chat.direct('fresh', dan);
		chat.log.push({
			$type: 'chat.bsky.convo.defs#logBeginConvo',
			convoId: 'fresh',
			rev: chat.convos.get('fresh').rev
		});
		chat.say('fresh', dan, 'Brand new chat');
		await page.getByText('Brand new chat').waitFor();
		// Removed from a group by its admin.
		chat.convos.delete('trip');
		chat.log.push({
			$type: 'chat.bsky.convo.defs#logLeaveConvo',
			convoId: 'trip',
			rev: chat.rev()
		});
		await page.locator('a[href="/messages/trip"]').waitFor({ state: 'detached' });
		await page.getByRole('tab', { name: /Requests \(1\)/ }).click();
		await page.getByText('We met at the meetup').waitFor();
	}
);

run(
	'one poller: a single log request per interval, paused when hidden, resumed at once',
	async ({ chat, page, convo, hide }) => {
		await convo('ada');
		await wait(1000);
		const before = calls(chat, 'getLog');
		const messagesBefore = calls(chat, 'getMessages');
		await wait(6500);
		const polls = calls(chat, 'getLog') - before;
		assert.ok(polls >= 1 && polls <= 2, `expected 1 to 2 polls in 6.5s at 4s, got ${polls}`);
		// The open conversation is fed by the log, not by fetching its messages again.
		assert.equal(calls(chat, 'getMessages'), messagesBefore);
		await hide(true);
		await wait(500);
		const hiddenAt = calls(chat, 'getLog');
		chat.say('ada', ada, 'Sent while the tab was hidden');
		await wait(5000);
		assert.equal(calls(chat, 'getLog'), hiddenAt);
		await hide(false);
		await page.getByText('Sent while the tab was hidden').waitFor({ timeout: 1500 });
		await until(() => chat.convos.get('ada').unreadCount === 0, 'read once seen');
	}
);

run(
	'errors back the poller off and it recovers without a reload',
	async ({ chat, page, convo }) => {
		await convo('ada');
		await wait(500);
		chat.failing.add('chat.bsky.convo.getLog');
		const before = calls(chat, 'getLog');
		await wait(9500);
		const failed = calls(chat, 'getLog') - before;
		// The 4 s pace doubled each time, not kept.
		assert.ok(failed >= 1 && failed <= 3, `expected backoff, got ${failed} attempts`);
		chat.failing.clear();
		chat.say('ada', ada, 'After the outage');
		await page.getByText('After the outage').waitFor({ timeout: 30000 });
	}
);

run(
	'reactions: quick row, instant, counted, own highlighted, rolled back on failure',
	async ({ chat, page, convo }) => {
		await convo('trip');
		const tent = page.locator('[data-message]').filter({ hasText: 'Who has the tent?' });
		const id = await tent.getAttribute('data-message');
		const pill = (emoji) => page.getByRole('button', { name: new RegExp(`^${emoji} \\d`) });
		await tent.hover();
		await tent.getByRole('button', { name: 'React', exact: true }).click();
		await page.getByRole('button', { name: 'React 👍', exact: true }).click();
		await pill('👍').waitFor();
		assert.equal(await pill('👍').getAttribute('aria-pressed'), 'true');
		await until(
			() => chat.messages.get('trip').find((m) => m.id === id).reactions?.length === 1,
			'saved'
		);
		// Someone else adds the same one: counted, with names.
		chat.react('trip', id, ada, '👍');
		await page.getByRole('button', { name: '👍 2: You, Ada' }).waitFor();
		// Tapping the pill takes mine back.
		await pill('👍').click();
		await page.getByRole('button', { name: '👍 1: Ada' }).waitFor();
		assert.equal(await pill('👍').getAttribute('aria-pressed'), 'false');
		// A failure shows, then rolls back and says so.
		chat.failing.add('chat.bsky.convo.addReaction');
		await page.route(/addReaction/, async (route) => {
			await wait(400);
			await route.fallback();
		});
		await tent.hover();
		await tent.getByRole('button', { name: 'React', exact: true }).click();
		await page.getByRole('button', { name: 'React ❤️', exact: true }).click();
		await pill('❤️').waitFor();
		await pill('❤️').waitFor({ state: 'detached' });
		await page.getByText(/Reaction not saved/).waitFor();
		chat.failing.clear();
		// Keyboard: open from the message menu, move along the row, choose.
		await tent.getByRole('button', { name: 'Message actions' }).focus();
		await page.keyboard.press('Enter');
		await page.getByRole('menuitem', { name: 'React', exact: true }).press('Enter');
		await page.getByRole('toolbar', { name: 'Reactions' }).waitFor();
		await page.getByRole('button', { name: 'React ❤️', exact: true }).focus();
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('Enter');
		await pill('😂').waitFor();
	}
);

run('reactions: five per message, and the full picker', async ({ chat, page, convo }) => {
	const id = chat.messages.get('trip').at(-1).id;
	for (const emoji of ['❤️', '👍', '😂', '😮']) chat.react('trip', id, me, emoji);
	chat.log.length = 0;
	await convo('trip');
	const tent = page.locator('[data-message]').filter({ hasText: 'Who has the tent?' });
	const open = async () => {
		await tent.hover();
		await tent.getByRole('button', { name: 'React', exact: true }).click();
	};
	await open();
	await page.getByRole('button', { name: 'More emoji' }).click();
	const picker = page.locator('emoji-picker');
	await picker.waitFor();
	await picker.locator('button[id^="emo-"]').first().click();
	await until(
		() => chat.messages.get('trip').find((m) => m.id === id).reactions.length === 5,
		'fifth saved'
	);
	await open();
	await page.getByText('Up to 5 reactions per message').waitFor();
	assert.ok(await page.getByRole('button', { name: 'React 😢', exact: true }).isDisabled());
	assert.ok(await page.getByRole('button', { name: 'More emoji' }).isDisabled());
	// One of mine can still be taken back.
	await page.getByRole('button', { name: 'Remove ❤️', exact: true }).click();
	await until(
		() => chat.messages.get('trip').find((m) => m.id === id).reactions.length === 4,
		'removed'
	);
	assert.equal(calls(chat, 'addReaction'), 1);
});

run(
	'reactions by touch: press and hold a bubble',
	async ({ chat, page, convo }) => {
		await convo('ada');
		const bubble = page.getByText('Can you also bring an HDMI cable?');
		const box = await bubble.boundingBox();
		const point = [box.x + 20, box.y + 10];
		const fire = (type) =>
			page.evaluate(
				([type, x, y]) =>
					document.elementFromPoint(x, y).dispatchEvent(
						new PointerEvent(type, {
							bubbles: true,
							pointerType: 'touch',
							clientX: x,
							clientY: y
						})
					),
				[type, ...point]
			);
		// A short tap does nothing.
		await fire('pointerdown');
		await fire('pointerup');
		await wait(600);
		assert.equal(await page.getByRole('toolbar', { name: 'Reactions' }).count(), 0);
		await fire('pointerdown');
		await page.getByRole('toolbar', { name: 'Reactions' }).waitFor();
		await fire('pointerup');
		await page.getByRole('button', { name: 'React 👍', exact: true }).tap();
		await until(() => chat.messages.get('ada').at(-1).reactions?.[0]?.value === '👍', 'saved');
	},
	{ mobile: true }
);

run(
	'groups: header, senders, system lines, members and what an admin can do',
	async ({ chat, page, list, convo }) => {
		await list();
		const row = page.locator('a[href="/messages/trip"]');
		await row.getByText('Cleo: Who has the tent?').waitFor();
		await convo('trip');
		await page.getByRole('heading', { name: 'Lake trip' }).waitFor();
		await page.getByText('4 members').waitFor();
		// A name once per run of messages, a picture at its end.
		const log = page.getByRole('log');
		assert.equal(await log.getByText('Ada', { exact: true }).count(), 1);
		assert.equal(await log.getByRole('link', { name: "Ada's profile" }).count(), 1);
		// Someone joins: a line in the conversation, and the header follows.
		chat.addMember('trip', ada, dan);
		await page.getByText('Ada added Dan').waitFor();
		await page.getByText('5 members').waitFor();
		chat.say('trip', dan, 'Hello all');
		await log.getByText('Dan', { exact: true }).waitFor();
		chat.removeMember('trip', dan, dan, true);
		await page.getByText('Dan left').waitFor();
		await page.getByText('4 members').waitFor();

		await page.getByRole('button', { name: 'Members', exact: true }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByText('@cleo.test').waitFor();
		await dialog.getByText('@me.test · admin').waitFor();
		// Add
		await dialog.getByRole('button', { name: 'Add people' }).click();
		await dialog.getByRole('searchbox').fill('dan');
		await dialog.getByRole('button', { name: 'Add', exact: true }).click();
		await dialog.getByRole('button', { name: 'Added' }).waitFor();
		await dialog.getByRole('button', { name: 'Back' }).click();
		await dialog.getByText('@dan.test').waitFor();
		await page.getByText('You added Dan').waitFor();
		// Remove
		page.once('dialog', (d) => d.accept());
		await dialog
			.locator('li')
			.filter({ hasText: '@ben.test' })
			.getByRole('button', { name: 'Remove' })
			.click();
		await dialog.getByText('@ben.test').waitFor({ state: 'detached' });
		// Rename
		await dialog.getByRole('button', { name: 'Rename' }).click();
		await dialog.getByRole('textbox', { name: 'Group name' }).fill('Lake weekend');
		await dialog.getByRole('button', { name: 'Save' }).click();
		await page.getByRole('heading', { name: 'Lake weekend' }).first().waitFor();
		await page.getByText('Renamed to “Lake weekend”').waitFor();
		// Lock: nobody can write.
		page.once('dialog', (d) => d.accept());
		await dialog.getByRole('button', { name: 'Lock chat' }).click();
		await dialog.getByRole('button', { name: 'Unlock chat' }).waitFor();
		await page.keyboard.press('Escape');
		await page.getByText('This chat is locked.').waitFor();
		assert.equal(await page.getByRole('textbox', { name: 'Message' }).count(), 0);
	}
);

run(
	'a member who is not the admin sees members but no management',
	async ({ chat, page, convo }) => {
		chat.group('book', 'Book club', [ada, ben], ada);
		chat.say('book', ada, 'Chapter three by Sunday', { quiet: true });
		await convo('book');
		await page.getByRole('button', { name: 'Members', exact: true }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByText('@ada.test · admin').waitFor();
		for (const name of ['Add people', 'Rename', 'Remove', 'Lock chat'])
			assert.equal(await dialog.getByRole('button', { name }).count(), 0, name);
		page.once('dialog', (d) => d.accept());
		await dialog.getByRole('button', { name: 'Leave group' }).click();
		await page.getByRole('heading', { name: 'Messages' }).waitFor();
		await page.locator('a[href="/messages/book"]').waitFor({ state: 'detached' });
		assert.equal(calls(chat, 'lockConvo'), 0);
	}
);

run('new group, and mentions of people in it', async ({ chat, page, list }) => {
	await list();
	await page.getByRole('button', { name: 'New chat' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: 'New group' }).click();
	await dialog.getByRole('textbox', { name: 'Group name' }).fill('Dinner');
	await dialog.getByRole('searchbox').fill('a');
	await dialog
		.locator('li')
		.filter({ hasText: '@ada.test' })
		.getByRole('button', { name: 'Add' })
		.click();
	await dialog.getByRole('searchbox').fill('ben');
	await dialog
		.locator('li')
		.filter({ hasText: '@ben.test' })
		.getByRole('button', { name: 'Add' })
		.click();
	await dialog.getByRole('button', { name: 'Create group' }).click();
	await page.getByRole('heading', { name: 'Dinner' }).waitFor();
	await page.getByText('3 members').waitFor();
	const field = page.getByRole('textbox', { name: 'Message', exact: true });
	await field.fill('@ada.test are you in?');
	await field.press('Enter');
	const id = [...chat.convos.values()].find((c) => c.kind.name === 'Dinner').id;
	await until(() => chat.messages.get(id).length === 1, 'sent');
	assert.equal(chat.messages.get(id)[0].facets[0].features[0].did, ada.did);
	await page.getByRole('log').getByRole('link', { name: '@ada.test' }).waitFor();
});

run(
	'scroll: stays at the bottom only if it was there, with a hint otherwise; older messages keep their place',
	async ({ chat, page, convo }) => {
		for (let i = 0; i < 90; i++)
			chat.say('ben', i % 3 ? ben : me, `Earlier ${i}`, { ago: 900 - i, quiet: true });
		chat.convos.get('ben').unreadCount = 0;
		await convo('ben');
		const atBottom = () =>
			page.evaluate(() => innerHeight + scrollY >= document.documentElement.scrollHeight - 4);
		await until(atBottom, 'opens at the newest message');
		chat.say('ben', ben, 'Arrives at the bottom');
		await page.getByText('Arrives at the bottom').waitFor();
		await until(atBottom, 'follows while at the bottom');
		// Reading further up: the view stays put.
		await page.evaluate(() => scrollTo({ top: 300 }));
		await wait(200);
		chat.say('ben', ben, 'Arrives while reading');
		await page.getByRole('button', { name: 'New message' }).waitFor();
		assert.equal(await page.evaluate(() => scrollY), 300);
		chat.say('ben', ben, 'And another');
		await page.getByRole('button', { name: '2 new messages' }).click();
		await until(atBottom, 'the hint goes to the newest');
		assert.equal(await page.getByRole('button', { name: /new message/ }).count(), 0);
		// Older history is added above without moving what is being read.
		await page.evaluate(() => scrollTo({ top: 0 }));
		const anchor = page.getByText('Earlier 53', { exact: true });
		const before = (await anchor.boundingBox()).y;
		await page.getByRole('button', { name: 'Earlier messages' }).click();
		await page.getByText('Earlier 20', { exact: true }).waitFor();
		const after = (await anchor.boundingBox()).y;
		assert.ok(Math.abs(after - before) < 3, `moved by ${after - before}`);
		// My own message always goes to the bottom.
		const field = page.getByRole('textbox', { name: 'Message', exact: true });
		await field.fill('On my way');
		await field.press('Enter');
		await until(atBottom, 'own message scrolls down');
	}
);

run(
	'offline: messages wait and go out when the connection is back',
	async ({ chat, page, convo }) => {
		await convo('ben');
		const online = (on) =>
			page.evaluate((on) => {
				Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => on });
				dispatchEvent(new Event(on ? 'online' : 'offline'));
			}, on);
		chat.down = true;
		await online(false);
		const field = page.getByRole('textbox', { name: 'Message', exact: true });
		await field.fill('Written offline');
		await field.press('Enter');
		await field.fill('And a second');
		await field.press('Enter');
		await page.getByText('Sends when you’re back online').first().waitFor();
		const polls = calls(chat, 'getLog');
		await wait(4000);
		assert.equal(calls(chat, 'sendMessage'), 0);
		assert.equal(calls(chat, 'getLog'), polls);
		assert.equal(await page.getByText('Delivery unconfirmed').count(), 0);
		chat.down = false;
		await online(true);
		await until(() => chat.messages.get('ben').length === 4, 'both sent');
		assert.deepEqual(
			chat.messages
				.get('ben')
				.slice(-2)
				.map((m) => m.text),
			['Written offline', 'And a second']
		);
		await page.getByText('Sends when you’re back online').waitFor({ state: 'detached' });
		// Each shows once: the log delivers them too.
		await wait(3500);
		assert.equal(await page.getByText('Written offline', { exact: true }).count(), 1);
	}
);

run(
	'a sent message shows once, and its reply quotes what it answers',
	async ({ chat, page, convo, list }) => {
		await convo('ada');
		await page.route(/sendMessage/, async (route) => {
			// The log gets there before the send is confirmed.
			await route.fallback();
		});
		const bubble = page.locator('[data-message]').filter({ hasText: 'HDMI cable' });
		await bubble.hover();
		await bubble.getByRole('button', { name: 'Message actions' }).click();
		await page.getByRole('menuitem', { name: 'Reply' }).click();
		await page.getByText('Replying to Ada').waitFor();
		const field = page.getByRole('textbox', { name: 'Message', exact: true });
		await field.fill('Yes, two of them');
		await field.press('Enter');
		await until(() => chat.messages.get('ada').at(-1).replyTo, 'sent as a reply');
		await wait(3500);
		assert.equal(await page.getByText('Yes, two of them', { exact: true }).count(), 1);
		assert.equal(await page.getByText('Can you also bring an HDMI cable?').count(), 2);
		await list();
		await page.locator('a[href="/messages/ada"]').getByText('You: Yes, two of them').waitFor();
	}
);

run(
	'requests: accepting moves the chat and allows a reply; long text and links wrap',
	async ({ chat, page, list }) => {
		chat.say(
			'request',
			dan,
			`See https://example.com/${'a'.repeat(200)} and ${'word'.repeat(80)}`,
			{ quiet: true }
		);
		await list();
		await page.getByRole('tab', { name: /Requests/ }).click();
		await page.locator('a[href="/messages/request"]').click();
		await page.getByText('Accept to reply.').waitFor();
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		assert.equal(overflow, 0);
		assert.equal(
			await page
				.getByRole('log')
				.getByRole('link', { name: /example\.com/ })
				.count(),
			1
		);
		await page.getByRole('button', { name: 'Accept' }).click();
		await page.getByRole('textbox', { name: 'Message', exact: true }).waitFor();
		await page.goBack();
		await page.getByRole('tab', { name: 'Requests', exact: true }).click();
		await page.getByText('No chat requests').waitFor();
		await page.getByRole('tab', { name: 'Chats' }).click();
		await page.locator('a[href="/messages/request"]').waitFor();
	},
	{ mobile: true }
);

// ---- After review: the log's cursor, request volume, tabs, reading, blocks, invites ----

const since = (chat, from, name) =>
	chat.requests.filter((r) => r.at >= from && r.nsid.endsWith(name));

run(
	'S1: a log that names no cursor is never asked with an empty one, and chat still updates',
	async ({ chat, page, convo }) => {
		await convo('ada');
		await wait(4500);
		chat.say('ada', ada, 'Arrives without a cursor from the service');
		await page.getByText('Arrives without a cursor from the service').waitFor({ timeout: 12000 });
		const logs = chat.requests.filter((r) => r.nsid.endsWith('getLog'));
		assert.ok(logs.length >= 2);
		assert.ok(!logs.some((r) => /cursor=(&|$)/.test(r.params)), 'an empty cursor was sent');
		// The place was taken from the newest conversation held, since the log gave none.
		assert.ok(logs.some((r) => /cursor=\d+/.test(r.params)));
	},
	{ before: (chat) => (chat.noCursor = true) }
);

run(
	'S2: a refused cursor resets and resyncs, and does not fail forever',
	async ({ chat, page, convo }) => {
		await convo('ada');
		await until(
			() => chat.requests.some((r) => r.nsid.endsWith('getLog') && r.params),
			'reading from a cursor'
		);
		chat.expire();
		// Not in the log from any cursor still valid: only a resync can show it.
		chat.say('ada', ada, 'While the cursor was dead', { quiet: true });
		const from = Date.now();
		await page.getByText('While the cursor was dead').waitFor({ timeout: 12000 });
		chat.say('ada', ada, 'And the log works again');
		await page.getByText('And the log works again').waitFor({ timeout: 12000 });
		// One refusal, then a fresh start: no backoff spiral.
		assert.ok(Date.now() - from < 20000);
		const after = chat.requests.filter((r) => r.at >= from && r.nsid.endsWith('getLog'));
		assert.ok(
			after.some((r) => r.params === ''),
			'asked for the end of the log again'
		);
	}
);

run(
	'R1: a service that refuses every cursor is asked less and less, not resynced for ever',
	async ({ chat, page, convo }) => {
		await convo('ada');
		await until(
			() => chat.requests.some((r) => r.nsid.endsWith('getLog') && r.params),
			'reading from a cursor'
		);
		chat.expireAll = true;
		await until(() => chat.requests.at(-1).nsid.endsWith('getLog'), 'a refused poll', 8000);
		const from = Date.now();
		await wait(45000);
		// One resync at the first refusal (lists and the open conversation), then none.
		assert.ok(since(chat, from, 'listConvos').length <= 2, 'lists read again and again');
		assert.ok(since(chat, from, 'getMessages').length <= 1, 'messages read again and again');
		// 4 s, then 8, 16, 32: a handful of requests instead of eleven.
		const logs = since(chat, from, 'getLog').length;
		assert.ok(logs <= 7, `expected a slowing pace, got ${logs} getLog in 45 s`);
		// Accepted again, it picks up without a reload.
		chat.expireAll = false;
		chat.say('ada', ada, 'Cursors work again');
		await page.evaluate(() => dispatchEvent(new Event('focus')));
		// Within the slowed pace it had reached, at most.
		await page.getByText('Cursors work again').waitFor({ timeout: 70000 });
	}
);

run(
	'S3: the real pace, one log request per poll and no count requests in a busy conversation',
	async ({ chat, page, list, convo }) => {
		await list();
		await wait(2500);
		let from = Date.now();
		await wait(12000);
		// 30 s on the list.
		assert.ok(since(chat, from, 'getLog').length <= 1, 'the list polls every 30 s');
		await convo('ada');
		await wait(1500);
		from = Date.now();
		for (let i = 0; i < 8; i++) {
			chat.say('ada', ada, `Busy ${i}`);
			await wait(1000);
		}
		await page.getByText('Busy 7').waitFor({ timeout: 6000 });
		const logs = since(chat, from, 'getLog').length;
		assert.ok(logs >= 2 && logs <= 4, `about one getLog per 4 s, got ${logs} in 9 s`);
		assert.equal(since(chat, from, 'getUnreadCounts').length, 0);
		assert.ok(since(chat, from, 'updateRead').length <= logs, 'one read per poll at most');
		assert.equal(since(chat, from, 'getMessages').length, 0);
		// The server's count is only asked for before the list has loaded.
		assert.ok(calls(chat, 'getUnreadCounts') <= 1);
	},
	{ pace: {} }
);

run('S3: a 429 is waited out for as long as Retry-After says', async ({ chat, page, convo }) => {
	await convo('ada');
	await wait(1000);
	chat.limit(14, 'chat.bsky.convo.getLog');
	await until(() => chat.requests.at(-1).nsid.endsWith('getLog'), 'the refused poll', 6000);
	const from = Date.now() + 200;
	// Kicks do not get through either.
	await page.evaluate(() => dispatchEvent(new Event('focus')));
	await wait(11000);
	assert.equal(since(chat, from, 'getLog').length, 0, 'polled during Retry-After');
	chat.say('ada', ada, 'After the rate limit');
	await page.getByText('After the rate limit').waitFor({ timeout: 12000 });
});

run(
	'S3: with two tabs showing, one reads the log and both stay current',
	async ({ chat, page, convo, hide, tab }) => {
		await convo('ada');
		const second = await tab();
		await second.convo('ada');
		await wait(3000);
		const from = Date.now();
		chat.say('ada', ada, 'Seen in both tabs');
		await page.getByText('Seen in both tabs').waitFor({ timeout: 8000 });
		await second.page.getByText('Seen in both tabs').waitFor({ timeout: 8000 });
		await wait(8000 - Math.min(8000, Date.now() - from));
		const polls = since(chat, from, 'getLog').length;
		assert.ok(polls >= 1 && polls <= 3, `one tab's worth of polls in 8 s, got ${polls}`);
		// The reading tab goes to the background: the other takes over, and goes on from there.
		await hide(true);
		await wait(1000);
		chat.say('ada', ada, 'After the first tab hid');
		await second.page.getByText('After the first tab hid').waitFor({ timeout: 10000 });
		const hiddenFrom = Date.now();
		await wait(9000);
		const later = since(chat, hiddenFrom, 'getLog').length;
		assert.ok(later >= 1 && later <= 3, `still one tab's worth, got ${later}`);
	}
);

run(
	'S4: what the log leaves out still arrives, with the periodic resync',
	async ({ chat, page, convo, list }) => {
		await convo('ada');
		await wait(1000);
		// Never in the log: as if its revision had sorted before the cursor.
		chat.say('ada', ada, 'The log never mentioned this', { quiet: true });
		chat.say('ben', ben, 'Nor this one', { quiet: true });
		await page.getByText('The log never mentioned this').waitFor({ timeout: 12000 });
		await page.goBack();
		await list();
		await page.locator('a[href="/messages/ben"]').getByText('Nor this one').waitFor({
			timeout: 12000
		});
		assert.equal(await unread(page, 'ben'), 1);
	},
	{ resyncEvery: 5000 }
);

run(
	'S5: messages are marked read only at the bottom, in a focused window',
	async ({ chat, page, convo, list, focus, badge }) => {
		for (let i = 0; i < 60; i++)
			chat.say('ben', ben, `Earlier ${i}`, { ago: 900 - i, quiet: true });
		chat.convos.get('ben').unreadCount = 0;
		await convo('ben');
		await wait(800);
		const reads = () => calls(chat, 'updateRead');
		const start = reads();
		// Reading further up: announced, not read.
		await page.evaluate(() => scrollTo({ top: 200 }));
		await wait(300);
		chat.say('ben', ben, 'Arrives while scrolled up');
		await page.getByRole('button', { name: 'New message' }).waitFor({ timeout: 8000 });
		await wait(4500);
		assert.equal(reads(), start);
		assert.equal(chat.convos.get('ben').unreadCount, 1);
		await until(async () => (await badge()) === 3, 'still counted in the navigation');
		// Going to it reads it.
		await page.getByRole('button', { name: 'New message' }).click();
		await until(() => chat.convos.get('ben').unreadCount === 0, 'read at the bottom');
		// At the bottom, but the window is not the one being used.
		await focus(false);
		chat.say('ben', ben, 'Arrives without focus');
		await page.getByText('Arrives without focus').waitFor({ timeout: 8000 });
		await wait(4500);
		assert.equal(chat.convos.get('ben').unreadCount, 1);
		await focus(true);
		await until(() => chat.convos.get('ben').unreadCount === 0, 'read on focus');
		// And the list agrees.
		await page.goBack();
		await list();
		assert.equal(await unread(page, 'ben'), 0);
	}
);

run(
	'S6: in a group, messages and quoted messages of blocked accounts are placeholders',
	async ({ chat, page, convo, list }) => {
		// R2: the list row does not show it either.
		await list();
		await page.locator('a[href="/messages/crowd"]').getByText('Hidden message').waitFor();
		assert.equal(await page.getByText('Eve last').count(), 0);
		await convo('crowd');
		const log = page.getByRole('log');
		await log.getByText('Visible to all').waitFor();
		await log.getByText('Hidden: you block this account').first().waitFor();
		await log.getByText('Hidden: this account blocks you').waitFor();
		assert.equal(await page.getByText('Eve says something').count(), 0);
		assert.equal(await page.getByText('Fay says something').count(), 0);
		// Ada's answer shows, what it quotes does not.
		await log.getByText('Answering Eve').waitFor();
		assert.equal(await log.getByText('Hidden: you block this account').count(), 3);
		// Nothing to react to or act on.
		const hidden = page.locator('[data-message]').filter({ hasText: 'Hidden: you block' }).first();
		assert.equal(await hidden.getByRole('button').count(), 0);
		// One arriving live is hidden too.
		chat.say('crowd', eve, 'Eve again');
		await until(
			async () => (await log.getByText('Hidden: you block this account').count()) === 4,
			'live'
		);
		assert.equal(await page.getByText('Eve again').count(), 0);
	},
	{
		before: (chat) => {
			chat.group('crowd', 'Crowd', [ada, eve, fay]);
			chat.say('crowd', ada, 'Visible to all', { ago: 9, quiet: true });
			const hers = chat.say('crowd', eve, 'Eve says something', { ago: 8, quiet: true });
			chat.say('crowd', fay, 'Fay says something', { ago: 7, quiet: true });
			chat.say('crowd', ada, 'Answering Eve', { ago: 6, quiet: true, replyTo: { ...hers } });
			chat.say('crowd', eve, 'Eve last', { ago: 5, quiet: true });
		}
	}
);

run(
	'S7: an invite never joins on one click, and cannot be joined from a message request',
	async ({ chat, page, convo, list }) => {
		await convo('ada');
		const card = page
			.getByRole('log')
			.locator('div')
			.filter({ hasText: /^Climbing/ })
			.last();
		await card.getByRole('button', { name: 'Join', exact: true }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByRole('heading', { name: 'Join “Climbing”?' }).waitFor();
		await dialog.getByText(/12 members/).waitFor();
		assert.equal(calls(chat, 'requestJoin'), 0);
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await dialog.waitFor({ state: 'detached' });
		assert.equal(calls(chat, 'requestJoin'), 0);
		await card.getByRole('button', { name: 'Join', exact: true }).click();
		await dialog.getByRole('button', { name: 'Join', exact: true }).click();
		await until(() => calls(chat, 'requestJoin') === 1, 'joined after confirming');
		// From someone not accepted: the card, and nothing to press.
		await page.goBack();
		await list();
		await page.getByRole('tab', { name: /Requests/ }).click();
		await page.locator('a[href="/messages/request"]').click();
		await page.getByText('Accept to reply.').waitFor();
		await page.getByRole('log').getByText('Strangers', { exact: true }).waitFor();
		assert.equal(await page.getByRole('log').getByRole('button', { name: /join/i }).count(), 0);
	},
	{
		before: (chat) => {
			chat.invite('ada', ada);
			chat.invite('request', dan, { name: 'Strangers' });
			chat.log.length = 0;
		}
	}
);

run('S8: a send whose answer was lost is not sent twice', async ({ chat, page, convo }) => {
	await convo('ben');
	const field = page.getByRole('textbox', { name: 'Message', exact: true });
	// The log is down too, so only Retry can find out.
	chat.failing.add('chat.bsky.convo.getLog');
	chat.lost.add('chat.bsky.convo.sendMessage');
	await field.fill('Did this arrive?');
	await field.press('Enter');
	await page.getByText('Delivery unconfirmed').waitFor();
	assert.equal(chat.messages.get('ben').filter((m) => m.text === 'Did this arrive?').length, 1);
	chat.lost.clear();
	await page.getByRole('button', { name: 'Retry', exact: true }).click();
	await page.getByText('Delivery unconfirmed').waitFor({ state: 'detached' });
	assert.equal(calls(chat, 'sendMessage'), 1);
	assert.equal(chat.messages.get('ben').filter((m) => m.text === 'Did this arrive?').length, 1);
	assert.equal(await page.getByText('Did this arrive?', { exact: true }).count(), 1);
	// With the log working, it is recognised without a tap.
	chat.failing.clear();
	chat.lost.add('chat.bsky.convo.sendMessage');
	await field.fill('And this?');
	await field.press('Enter');
	await page.getByText('Delivery unconfirmed').waitFor();
	await until(
		async () =>
			(await page.getByText('And this?', { exact: true }).count()) === 1 &&
			(await page.getByText('Delivery unconfirmed').count()) === 0 &&
			(await page.getByText('Sending…').count()) === 0,
		'adopted from the log',
		// The poller slowed down while the log was failing.
		40000
	);
	assert.equal(chat.messages.get('ben').filter((m) => m.text === 'And this?').length, 1);
});

run(
	'S9: the badge has one source and does not flip to the service’s own count',
	async ({ chat, page, list, convo, badge }) => {
		await list();
		// The service would say 3 (it counts the muted chat); the loaded list says 2.
		const seen = new Set();
		for (let i = 0; i < 25; i++) {
			seen.add(await badge());
			await wait(200);
		}
		seen.delete(0);
		assert.deepEqual([...seen], [2]);
		chat.say('ben', ben, 'One more unread chat');
		await until(async () => (await badge()) === 3, 'follows the log');
		await convo('ben');
		const after = new Set();
		for (let i = 0; i < 25; i++) {
			after.add(await badge());
			await wait(200);
		}
		after.delete(3);
		assert.deepEqual([...after], [2]);
		assert.ok(calls(chat, 'getUnreadCounts') <= 1);
		// The page's own label agrees with it.
		await page.goBack();
		await page.getByRole('tab', { name: 'Requests (1)' }).waitFor();
	},
	{ before: (chat) => (chat.countsMuted = true) }
);

run(
	'N3, and roles only in the member list: join requests are fetched once per change',
	async ({ chat, page, convo }) => {
		await convo('trip');
		await page.getByRole('button', { name: 'Members', exact: true }).click();
		const dialog = page.getByRole('dialog');
		// The conversation itself did not say who the admin is; the member list does.
		await dialog.getByText('@me.test · admin').waitFor();
		await dialog.getByText('Asking to join').waitFor();
		await dialog.getByRole('button', { name: 'Let Dan in' }).waitFor();
		const before = calls(chat, 'listJoinRequests');
		assert.equal(before, 1);
		for (let i = 0; i < 3; i++) chat.say('trip', ada, `Chatter ${i}`);
		await page.getByText('Chatter 2').waitFor({ timeout: 8000 });
		await wait(1500);
		assert.equal(calls(chat, 'listJoinRequests'), before);
		assert.ok(calls(chat, 'updateJoinRequestsRead') <= 1);
	},
	{
		before: (chat) => {
			chat.noRoles = true;
			chat.group('trip', 'Lake trip', [ada, ben, cleo]);
			chat.say('trip', cleo, 'Who has the tent?', { ago: 5, quiet: true });
			const convo = chat.convos.get('trip');
			convo.kind = { ...convo.kind, joinRequestCount: 1, unreadJoinRequestCount: 1 };
			chat.joinRequests.set('trip', [
				{ convoId: 'trip', requestedAt: new Date().toISOString(), requestedBy: dan }
			]);
		}
	}
);

run(
	'a long absence is caught up over several log pages, one request each',
	async ({ chat, page, convo, hide }) => {
		await convo('ada');
		await wait(1000);
		await hide(true);
		for (let i = 0; i < 12; i++) chat.say('ada', ada, `Missed ${i}`);
		await page.evaluate(() => {
			// As if two and a half minutes had passed in the background.
			const real = Date.now.bind(Date);
			Date.now = () => real() + 150_000;
		});
		await hide(false);
		await page.getByText('Missed 11').waitFor({ timeout: 10000 });
		await page.getByText('Missed 0', { exact: true }).waitFor();
	},
	{ before: (chat) => (chat.logPage = 5) }
);
