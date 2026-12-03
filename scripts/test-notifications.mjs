// The notifications screens in a real browser against pnpm dev, with a fixture account and a
// mocked network (see fixtures/notifications.mjs). No real account or remote writes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { me, mine, open, people } from './fixtures/notifications.mjs';

const rows = (page, kind) => page.locator(`[data-notification${kind ? `="${kind}"` : ''}]`);
const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
let serial = 0;
/** A notification as the service lists it, `minutes` old. */
const notification = (reason, author, minutes, extra = {}) => {
	const indexedAt = new Date(Date.now() - minutes * 60_000).toISOString();
	return {
		uri: extra.uri ?? `at://${author.did}/app.bsky.feed.like/added${serial++}`,
		cid: 'bafyreidummy',
		author,
		reason,
		reasonSubject: extra.subject,
		record: { createdAt: indexedAt, ...extra.record },
		isRead: true,
		indexedAt
	};
};
const likeOf = (uri, author, minutes) =>
	notification('like', author, minutes, { subject: uri, record: { subject: { uri } } });
const listRequests = (state) => state.requests.length;
const toList = async (page) => {
	await page.locator('a[href="/notifications"]').first().click();
	await rows(page).first().waitFor();
};
const until = async (check, message) => {
	for (let i = 0; i < 50; i++) {
		if (await check()) return;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	assert.fail(message);
};

test('rows are grouped, unread ones are marked, and opening the list marks it as seen', async () => {
	const { browser, page, state, errors } = await open();
	try {
		const badge = page.locator('a[href="/notifications"]').first();
		await until(
			async () => /6 unread/.test((await badge.getAttribute('aria-label')) ?? ''),
			'the unread count is in the navigation'
		);
		assert.equal(state.seenAt, null);
		await toList(page);

		// Nine people liked one post: one row, named and counted.
		const likes = rows(page, 'like').first();
		assert.match(await likes.innerText(), /Ada Wren\s+and 8 others\s+liked your post/);
		assert.match(await likes.innerText(), /raised beds/);
		assert.equal(await likes.getAttribute('data-unread'), 'true');
		// Cleo is followed by the reader, which does not make her follow a "follow back": the
		// service's list does not say who followed first.
		assert.match(
			await rows(page, 'follow').first().innerText(),
			/Fern Castell\s+and 4 others\s+followed you/
		);
		assert.equal(await rows(page, 'follow-back').count(), 0);
		assert.equal(await page.getByText('followed you back').count(), 0);
		// One person, several posts.
		assert.match(await page.getByText('liked 3 of your posts').innerText(), /3/);
		// Newer reasons, and one this app has never heard of.
		for (const text of [
			'liked your repost',
			'reposted your repost',
			'verified you',
			'joined through your starter pack',
			'liked your feed',
			'removed their verification of you',
			'sent you a notification',
			'posted 3 times'
		])
			assert.equal(await page.getByText(text).count(), 1, text);
		assert.equal(await rows(page, 'reply').first().getAttribute('data-unread'), 'true');

		// Seen: told to the service once, and the count in the navigation is gone.
		await until(() => state.seenAt, 'the list is marked as seen');
		assert.ok(Date.parse(state.seenAt) <= Date.now());
		await until(
			async () => !/unread/.test((await badge.getAttribute('aria-label')) ?? ''),
			'the unread count is cleared'
		);
		// What was new when the list opened stays marked while it is read.
		assert.equal(await likes.getAttribute('data-unread'), 'true');

		// The people in a row can be listed.
		await likes.getByRole('button', { name: 'Show all 9 people' }).click();
		assert.equal(await likes.getByRole('listitem').count(), 9);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('tabs filter on the service by reason', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await toList(page);
		const reasons = () =>
			state.requests.map((search) => new URLSearchParams(search).getAll('reasons').join(','));
		assert.deepEqual([...new Set(reasons())], ['']);

		await page.getByRole('tab', { name: 'Mentions' }).click();
		await rows(page, 'reply').first().waitFor();
		assert.ok(reasons().includes('mention,reply,quote'));
		assert.equal(await rows(page, 'like').count(), 0);
		assert.ok((await rows(page, 'mention').count()) > 0);
		assert.ok((await rows(page, 'quote').count()) > 0);

		await page.getByRole('tab', { name: 'Follows' }).click();
		await rows(page, 'follow').first().waitFor();
		assert.ok(reasons().includes('follow'));
		// Here every follower has a row and a button.
		assert.match(
			await rows(page, 'follow').first().innerText(),
			/^\s*\S.*\n?.*Fern Castell\s+followed you/s
		);
		assert.ok((await page.getByRole('button', { name: 'Follow', exact: true }).count()) > 1);

		await page.getByRole('tab', { name: 'Post alerts' }).click();
		await rows(page, 'subscribed-post').first().waitFor();
		assert.ok(reasons().includes('subscribed-post'));
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('notifications arriving while the list is open: loaded at the top, offered further down', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await toList(page);
		await until(() => state.seenAt, 'the list is marked as seen');
		const arrive = (id, person) =>
			state.list.unshift({
				uri: `at://${people[person].did}/app.bsky.feed.post/reply-${id}`,
				cid: 'bafyreidummy',
				author: people[person],
				reason: 'reply',
				record: { $type: 'app.bsky.feed.post' },
				isRead: false,
				indexedAt: new Date().toISOString()
			});

		// At the top the new reply simply appears, and counts as seen.
		const first = state.seenAt;
		arrive('live1', 2);
		await page.evaluate(() => window.poll());
		await until(
			async () => (await rows(page).first().getAttribute('data-notification')) === 'reply',
			'the new reply is first in the list'
		);
		assert.match(await rows(page).first().innerText(), /Cleo Marsh/);
		await until(() => state.seenAt !== first, 'the new reply is marked as seen');

		// Further down nothing moves; a button offers the new rows.
		await page.evaluate(() => scrollTo(0, 1200));
		await page.waitForTimeout(200);
		const before = await rows(page).count();
		const second = state.seenAt;
		arrive('live2', 4);
		await page.evaluate(() => window.poll());
		const offer = page.getByRole('button', { name: 'New notifications' });
		await offer.waitFor();
		assert.equal(await rows(page).count(), before);
		assert.equal(state.seenAt, second, 'nothing unseen is marked as seen');
		await offer.click();
		await until(
			async () => /Eli Brandt/.test(await rows(page).first().innerText()),
			'the offered reply is first in the list'
		);
		assert.equal(await page.evaluate(() => scrollY), 0);
		await until(() => state.seenAt !== second, 'the offered reply is marked as seen');
		assert.equal(await offer.count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a long list pages in batches and loads each post once a page', async () => {
	const { browser, page, state, errors } = await open();
	try {
		const posts = [];
		page.on('request', (request) => {
			if (request.url().includes('app.bsky.feed.getPosts'))
				posts.push(new URL(request.url()).searchParams.getAll('uris'));
		});
		await toList(page);
		await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
		await until(() => state.requests.length >= 3, 'further pages are loaded');
		for (const uris of posts) {
			assert.ok(uris.length <= 25, 'at most 25 posts a request');
			assert.equal(new Set(uris).size, uris.length);
		}
		const keys = await rows(page).count();
		assert.ok(keys > 40, `${keys} rows`);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('settings are saved one preference at a time, and taken back when saving fails', async () => {
	const { browser, page, state, errors } = await open({ mobile: true });
	try {
		await toList(page);
		await page.getByRole('link', { name: 'Notification settings' }).click();
		const push = page.getByRole('checkbox', { name: 'Likes as push' });
		await push.waitFor();
		assert.equal(await push.isChecked(), true);
		await push.uncheck();
		await until(() => state.saved.length === 1, 'the change is saved');
		assert.deepEqual(state.saved[0], { like: { include: 'all', list: true, push: false } });

		await page.getByRole('combobox', { name: 'Replies from' }).selectOption('follows');
		await until(() => state.saved.length === 2, 'the filter is saved');
		assert.deepEqual(state.saved[1], { reply: { include: 'follows', list: true, push: true } });

		// One row for three preferences.
		await page.getByRole('checkbox', { name: 'Everything else in app' }).uncheck();
		await until(() => state.saved.length === 3, 'the group is saved');
		assert.deepEqual(Object.keys(state.saved[2]).sort(), [
			'starterpackJoined',
			'unverified',
			'verified'
		]);

		state.failPreferences = true;
		const mentions = page.getByRole('checkbox', { name: 'Mentions in app' });
		await mentions.uncheck();
		await page.getByText('Temporary failure').waitFor();
		await until(() => mentions.isChecked(), 'a failed change is taken back');
		assert.equal(state.saved.length, 3);

		// Who may get alerts for this account's posts is a record in its repository.
		await page
			.getByRole('combobox', { name: 'Who can get alerts for my posts' })
			.selectOption('mutuals');
		await until(() => state.writes.length === 1, 'the declaration is written');
		assert.equal(state.writes[0].collection, 'app.bsky.notification.declaration');
		assert.equal(state.writes[0].rkey, 'self');
		assert.equal(state.writes[0].record.allowSubscriptions, 'mutuals');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('accounts with post alerts are listed and can be turned off', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await toList(page);
		await page.getByRole('link', { name: 'Notification settings' }).click();
		await page.getByRole('link', { name: 'Accounts with post alerts' }).click();
		await page.getByText('Dana Okafor').waitFor();
		assert.equal(await page.getByRole('button', { name: 'Post notifications on' }).count(), 2);
		await page.getByRole('button', { name: 'Post notifications on' }).first().click();
		await page.getByRole('menuitem', { name: 'Off', exact: true }).click();
		await until(() => state.subscriptionWrites.length === 1, 'the change is sent');
		assert.deepEqual(state.subscriptionWrites[0], {
			subject: people[3].did,
			activitySubscription: { post: false, reply: false }
		});
		// It stays listed, so it can be turned on again.
		assert.equal(await page.getByText('Dana Okafor').count(), 1);
		assert.equal(
			await page.getByRole('button', { name: 'Post notifications', exact: true }).count(),
			1
		);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('the bell on a profile turns post alerts on', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await toList(page);
		// Ada is followed, so her profile offers the bell.
		await page.getByRole('link', { name: 'Ada Wren', exact: true }).first().click();
		const bell = page.getByRole('button', { name: 'Post notifications', exact: true });
		await bell.click();
		await page.getByRole('menuitem', { name: 'Posts and replies', exact: true }).click();
		await until(() => state.subscriptionWrites.length === 1, 'the change is sent');
		assert.deepEqual(state.subscriptionWrites[0], {
			subject: people[0].did,
			activitySubscription: { post: true, reply: true }
		});
		await page.getByRole('button', { name: 'Post notifications on' }).waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a row covers a post that a feed covers: warnings, adult content, muted words', async () => {
	const theirs = `at://${people[5].did}/app.bsky.feed.post/adult`;
	const repost = `at://${me.did}/app.bsky.feed.repost/r9`;
	const alert = (id, person, minutes) =>
		notification('subscribed-post', people[person], minutes, {
			uri: `at://${people[person].did}/app.bsky.feed.post/${id}`
		});
	const { browser, page, errors } = await open({
		prefs: [
			{
				$type: 'app.bsky.actor.defs#mutedWordsPref',
				items: [{ id: '1', value: 'spoilers', targets: ['content'] }]
			}
		],
		setup: (state) => {
			state.list = [
				likeOf(mine('warned'), people[6], 1),
				notification('like-via-repost', people[7], 2, {
					subject: repost,
					record: { subject: { uri: theirs }, via: { uri: repost } }
				}),
				// Dana and Ada are followed, as accounts with alerts on are.
				alert('spoiler1', 3, 3),
				alert('alert-fine', 3, 4),
				alert('spoiler2', 3, 5),
				alert('spoiler3', 0, 6),
				// A followed account that moderators have hidden.
				notification(
					'follow',
					{
						did: 'did:plc:hidden',
						handle: 'hidden.test',
						displayName: 'Hidden Person',
						viewer: { following: `at://${me.did}/app.bsky.graph.follow/h` },
						labels: [
							{ src: LABELER, uri: 'did:plc:hidden', val: '!hide', cts: '2026-01-01T00:00:00Z' }
						]
					},
					7
				),
				likeOf(mine('photo'), people[8], 8)
			];
		}
	});
	try {
		await toList(page);
		const text = await page.locator('main').innerText();

		// A post under a moderator's warning: the row says so, without its words or picture.
		const warned = rows(page, 'like').first();
		assert.match(await warned.innerText(), /Gus Hartley\s+liked your post/);
		assert.match(await warned.innerText(), /Content warning/);
		assert.equal(await warned.locator('img[class*="size-11"]').count(), 0);
		// Someone else's adult post, liked through a repost.
		const adult = rows(page, 'like-via-repost').first();
		assert.match(await adult.innerText(), /Hana Sato\s+liked your repost/);
		assert.equal(await adult.locator('img[class*="size-11"]').count(), 0);
		assert.doesNotMatch(text, /Words that a feed keeps covered/);

		// Post alerts with a muted word are left out, though the accounts are followed.
		assert.doesNotMatch(text, /spoilers/i);
		assert.equal(await rows(page, 'subscribed-post').count(), 1);
		assert.match(await rows(page, 'subscribed-post').innerText(), /alert-fine/);
		assert.doesNotMatch(text, /Hidden Person/);

		// An ordinary post still shows its words and its picture.
		const plain = rows(page, 'like').nth(1);
		assert.match(await plain.innerText(), /Morning light over the harbour/);
		assert.equal(await plain.locator('img[class*="size-11"]').count(), 1);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('posts that fail to load keep their rows, and nothing is marked as seen', async () => {
	const { browser, page, state, errors } = await open({
		setup: (state) => (state.failPosts = true)
	});
	try {
		await toList(page);
		// The reply is there as a plain row that leads to the post.
		const reply = rows(page, 'reply').first();
		assert.match(await reply.innerText(), /Bo Lindqvist\s+replied to you/);
		assert.equal(await reply.getAttribute('data-unread'), 'true');
		assert.match(await reply.locator('a').first().getAttribute('href'), /\/post\/reply1$/);
		await page.getByText('Some posts could not be loaded').waitFor();
		await page.waitForTimeout(1200);
		assert.equal(state.seenAt, null, 'what was not shown is not marked as seen');
		const badge = page.locator('a[href="/notifications"]').first();
		assert.match(await badge.getAttribute('aria-label'), /6 unread/);

		// Once the posts can be had, the rows fill in and the list counts as seen.
		state.failPosts = false;
		await page.getByRole('button', { name: 'Try again' }).click();
		await until(
			async () => /most sun in the afternoon/.test(await rows(page, 'reply').first().innerText()),
			'the reply shows its post'
		);
		await until(() => state.seenAt, 'the list is marked as seen');
		assert.equal(await page.getByText('Some posts could not be loaded').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('coming back to the list later keeps the place, and asks for nothing', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await toList(page);
		await until(() => state.seenAt, 'the list is marked as seen');
		assert.ok((await page.locator('[data-unread]').count()) > 0);
		await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
		await until(() => listRequests(state) >= 3, 'further pages are loaded');
		await page.waitForTimeout(500);
		await page.evaluate(() => scrollTo(0, 5000));
		await page.waitForTimeout(300);
		const before = await page.evaluate(() => scrollY);
		assert.ok(before > 3000, `scrolled to ${before}`);
		const requests = listRequests(state);

		// Open a profile from a row in view, stay a while, and go back.
		await page.evaluate(() => {
			const link = [
				...document.querySelectorAll('[data-notification] p a[href^="/profile/"]')
			].find(
				(a) => a.getBoundingClientRect().top > 120 && a.getBoundingClientRect().top < innerHeight
			);
			link.click();
		});
		await page.waitForURL(/\/profile\//);
		await page.waitForTimeout(16_000);
		await page.goBack();
		await rows(page).first().waitFor();
		await page.waitForTimeout(800);
		const after = await page.evaluate(() => scrollY);
		assert.ok(Math.abs(after - before) < 3, `scroll ${before} -> ${after}`);
		assert.equal(listRequests(state), requests, 'no list request on return');
		// What was new before has been seen: the mark is gone, without a request.
		assert.equal(await page.locator('[data-unread]').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a filtered tab does not refetch for a notification that arrives further down', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await toList(page);
		await until(() => state.seenAt, 'the list is marked as seen');
		await page.getByRole('tab', { name: 'Follows' }).click();
		await rows(page, 'follow').first().waitFor();
		await page.evaluate(() => scrollTo(0, 900));
		await page.waitForTimeout(400);
		const requests = listRequests(state);
		const count = await rows(page).count();
		const seenAt = state.seenAt;

		state.list.unshift({ ...likeOf(mine('garden'), people[9], 0), isRead: false });
		await page.evaluate(() => window.poll());
		await page.getByRole('button', { name: 'New notifications' }).waitFor();
		await page.waitForTimeout(500);
		assert.equal(listRequests(state), requests, 'nothing is fetched');
		assert.equal(await rows(page).count(), count);
		assert.equal(await page.evaluate(() => scrollY), 900);
		assert.equal(state.seenAt, seenAt, 'a filtered tab marks nothing as seen');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a tab with nothing in it stops paging after three empty pages and offers more', async () => {
	const { browser, page, state, errors } = await open({
		setup: (state) => (state.sparse = true)
	});
	try {
		await toList(page);
		const alerts = () =>
			state.requests.filter((search) => search.includes('reasons=subscribed-post')).length;
		await page.getByRole('tab', { name: 'Post alerts' }).click();
		const more = page.getByRole('button', { name: 'Load more' });
		await more.waitFor();
		await page.getByText('Use the bell on a profile to get its posts here').waitFor();
		await page.waitForTimeout(800);
		assert.equal(alerts(), 3);
		// Asking goes on from where it stopped, for three pages more.
		await more.click();
		await until(() => alerts() === 6, 'three more pages');
		await more.waitFor();
		await page.waitForTimeout(800);
		assert.equal(alerts(), 6);
		assert.match(state.requests.at(-1), /cursor=5/);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('settings that could not be read are not shown as set, and cannot be saved over', async () => {
	const { browser, page, state, errors } = await open({
		setup: (state) => {
			state.failDeclaration = true;
			state.failPreferencesRead = true;
		}
	});
	try {
		await toList(page);
		await page.getByRole('link', { name: 'Notification settings' }).click();
		// The preferences failed too; the rest of the page is still there.
		await page.getByText('Temporary failure').waitFor();
		await page.getByRole('link', { name: 'Accounts with post alerts' }).waitFor();
		const who = page.getByRole('combobox', { name: /Who can get alerts for my posts/ });
		await page.getByText('Could not be loaded').waitFor();
		assert.equal(await who.isDisabled(), true);
		assert.equal(await who.inputValue(), '');
		assert.equal(state.writes.length, 0);

		// Read again once the service answers: the default, now known, can be changed.
		state.failDeclaration = state.failPreferencesRead = false;
		await page.getByRole('button', { name: 'Try again' }).click();
		await page.getByRole('checkbox', { name: 'Likes as push' }).waitFor();
		await until(async () => !(await who.isDisabled()), 'the setting is known');
		assert.equal(await who.inputValue(), 'followers');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('two quick changes to one setting are saved in order, each on the last answer', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await toList(page);
		await page.getByRole('link', { name: 'Notification settings' }).click();
		const push = page.getByRole('checkbox', { name: 'Likes as push' });
		const list = page.getByRole('checkbox', { name: 'Likes in app' });
		await push.waitFor();
		// The first fails, the second is saved: the service must not get the first with it.
		state.failPreferences = true;
		await push.uncheck();
		state.failPreferences = false;
		await list.uncheck();
		await until(() => state.saved.length === 1, 'the second change is saved');
		assert.deepEqual(state.saved[0], { like: { include: 'all', list: false, push: true } });
		await until(async () => await push.isChecked(), 'the failed change is taken back');
		assert.equal(await list.isChecked(), false);
		assert.deepEqual(state.preferences.like, { include: 'all', list: false, push: true });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('opening a tab while something is unread loads it once', async () => {
	// The full list cannot be completed, so nothing is marked as seen and the count stays up.
	const { browser, page, state, errors } = await open({
		setup: (state) => (state.failPosts = true)
	});
	try {
		await toList(page);
		await page.getByText('Some posts could not be loaded').waitFor();
		await page.getByRole('tab', { name: 'Follows' }).click();
		await rows(page, 'follow').first().waitFor();
		await page.waitForTimeout(1000);
		const firstPages = state.requests.filter(
			(search) => search.includes('reasons=follow') && !search.includes('cursor=')
		).length;
		assert.equal(firstPages, 1, 'the tab is not fetched again for being opened');
		assert.equal(state.seenAt, null);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});
