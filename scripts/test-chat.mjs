// Chat in a real browser against pnpm dev and the pretend chat service in chat-fixture.mjs.
// No real account, credentials or remote writes are used.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ada, ben, cleo, dan, me, openChat, world } from './chat-fixture.mjs';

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
const run = (name, body, options) =>
	test(name, async () => {
		const chat = world();
		const app = await openChat(chat, options);
		try {
			await body({ chat, ...app });
			assert.deepEqual(app.errors, []);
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
	async ({ chat, page, convo }) => {
		await convo('ada');
		await wait(1000);
		const before = calls(chat, 'getLog');
		const messagesBefore = calls(chat, 'getMessages');
		await wait(6500);
		const polls = calls(chat, 'getLog') - before;
		assert.ok(polls >= 2 && polls <= 3, `expected 2 to 3 polls in 6.5s, got ${polls}`);
		// The open conversation is fed by the log, not by fetching its messages again.
		assert.equal(calls(chat, 'getMessages'), messagesBefore);
		const hide = (hidden) =>
			page.evaluate((hidden) => {
				Object.defineProperty(document, 'visibilityState', {
					configurable: true,
					get: () => (hidden ? 'hidden' : 'visible')
				});
				document.dispatchEvent(new Event('visibilitychange'));
			}, hidden);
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
		// 3s pace doubled each time: about three attempts instead of three or more regular ones.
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
