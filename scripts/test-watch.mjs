// Movies & TV in a real browser against pnpm dev. Every request is mocked, atmo.watch's index
// included: no real account is used and nothing is written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	adult,
	alice,
	base,
	blocked,
	critic,
	follows,
	friend,
	hidden,
	muted,
	open,
	reader,
	reviewPost,
	warned
} from './fixtures/watch.mjs';

const rows = (page) => page.locator('[data-watch-review-row]');
const texts = async (page) => (await rows(page).allInnerTexts()).join('\n');
const sectionOf = async (page, handle, tab) => {
	await page.goto(`${base}/profile/${handle}`);
	await page.getByRole('radio', { name: 'Movies & TV' }).click();
	if (tab) await page.getByRole('tab', { name: tab }).click();
};

test('signed out, the page lists recent reviews of films and shows by accounts that may be shown', async () => {
	const { browser, page, state, errors } = await open({ signedIn: false });
	try {
		await page.goto(`${base}/watch`);
		await page.getByText('Slow, patient and worth every minute.').waitFor();
		await page.getByText('Funny, then very sad.').waitFor();
		const shown = await texts(page);
		assert.ok(shown.includes('My favourite this year.'));
		// A book, and an account labelled adult while adult content is off, are left out.
		assert.ok(!shown.includes('A book, not a film.'));
		assert.ok(!shown.includes('labelled adult'));
		// Newest first, page after page with the index's cursor.
		const calls = state.index.filter(
			(call) => call.method === 'watch.atmo.review.listWrittenRecords'
		);
		// Films and shows are each a list of their own, picked out by the index.
		const films = calls.filter((call) => call.params.creativeWorkType === 'movie');
		assert.ok(films.length > 1);
		assert.equal(films[0].params.cursor, undefined);
		assert.equal(films[1].params.cursor, '2');
		assert.ok(calls.some((call) => call.params.creativeWorkType === 'tv_show'));
		assert.ok(calls.every((call) => call.params.creativeWorkType));
		// The page is in the menu.
		assert.equal(
			await page.getByRole('link', { name: 'Movies & TV' }).first().getAttribute('href'),
			'/watch'
		);
		assert.equal(
			await rows(page)
				.getByRole('button', { name: /like this review/i })
				.count(),
			0
		);
		assert.ok(!state.calls.some((call) => call.params.collection === 'social.popfeed.feed.like'));
		assert.equal(
			await rows(page)
				.getByRole('button', { name: /Rate or add/ })
				.count(),
			0
		);
		// Nothing of friends without an account.
		assert.equal(await page.getByText('New from friends').count(), 0);
		assert.ok(!state.index.some((call) => call.method === 'watch.atmo.review.listActivity'));
		// The title leads to atmo.watch; the author to their profile here.
		const first = rows(page).first();
		assert.match(
			await first.getByRole('link', { name: 'The Long Field' }).first().getAttribute('href'),
			/^https:\/\/atmo\.watch\/movie\/1000-/
		);
		assert.equal(
			await first.getByRole('link', { name: /Critic/ }).getAttribute('href'),
			'/profile/critic.test'
		);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

for (const mobile of [false, true]) {
	test(`friend poster actions isolate incompatible items on ${mobile ? 'touch' : 'desktop'}`, async () => {
		const { browser, page, errors, state } = await open({ mobile, scheme: 'dark' });
		const shot = async (name) => {
			if (process.env.SCREENSHOTS)
				await page.screenshot({
					path: `${process.env.SCREENSHOTS}/${mobile ? 'mobile' : 'desktop'}-${name}.png`
				});
		};
		try {
			const cid = `bafyrei${'a'.repeat(52)}`;
			const item = 'social.popfeed.feed.listItem';
			// Use opaque artwork here so the contrast and position of More are visible.
			await page.route('https://image.tmdb.org/**', (route) => {
				const n = Number(
					route
						.request()
						.url()
						.match(/poster(\d+)/)?.[1] ?? 0
				);
				return route.fulfill({
					contentType: 'image/svg+xml',
					body: `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="180">
					<rect width="120" height="180" fill="hsl(${35 + n * 97},44%,68%)"/>
					<circle cx="${35 + (n % 3) * 25}" cy="62" r="29" fill="#fff7de"/>
					<path d="M0 94L120 55V180H0Z" fill="hsl(${65 + n * 97},33%,36%)"/>
					<path d="M0 92L120 132V180H0Z" fill="#14202b"/>
				</svg>`
				});
			});
			const release = Promise.withResolvers();
			const batches = [];
			let head = cid;
			await page.route('**/xrpc/com.atproto.sync.getLatestCommit?*', async (route) => {
				await release.promise;
				await route.fulfill({ json: { cid: head } });
			});
			await page.route('**/xrpc/com.atproto.repo.applyWrites', (route) => {
				const batch = route.request().postDataJSON();
				batches.push(batch);
				head = `bafyrei${'b'.repeat(52)}`;
				return route.fulfill({
					json: {
						commit: { cid: head },
						results: batch.writes.map(({ $type, collection, rkey }) => ({
							$type: `${$type}Result`,
							uri: `at://${alice.did}/${collection}/${rkey}`,
							cid
						}))
					}
				});
			});
			await page.route(`**/xrpc/com.atproto.repo.listRecords?*collection=${item}*`, (route) =>
				route.fulfill({
					json: {
						records: [
							{
								uri: `at://${alice.did}/${item}/3ldmti2ii3k2s`,
								cid,
								value: {
									$type: item,
									creativeWorkType: 'movie',
									identifiers: { $type: `${item}#identifiers`, tmdbId: '1002' },
									listUri: `at://${alice.did}/social.popfeed.feed.list/3ldmti2ii3k2s`,
									addedAt: '2026-03-20T12:00:00Z',
									mainCreditRole: 'cinematographer'
								}
							}
						]
					}
				})
			);
			await page.goto(`${base}/watch`);
			const trigger = page.getByRole('button', { name: 'Rate or add The Long Field to watchlist' });
			await trigger.waitFor();
			await trigger.evaluate((el) => el.scrollIntoView({ block: 'center' }));
			const poster = rows(page).first().getByRole('link', { name: 'The Long Field' }).first();
			const p = await poster.boundingBox();
			const b = await trigger.boundingBox();
			assert.ok(
				b.x > p.x && b.y > p.y && b.x + b.width <= p.x + p.width && b.y + b.height <= p.y + p.height
			);
			const opacity = () => trigger.evaluate((el) => getComputedStyle(el).opacity);
			if (!mobile) {
				assert.equal(await opacity(), '0');
				await poster.hover();
			}
			assert.equal(await opacity(), '1');
			await shot('reviews');
			if (mobile) await trigger.tap();
			else {
				await page.mouse.move(0, 0);
				await poster.focus();
				assert.equal(await opacity(), '1');
				await page.keyboard.press('Tab');
				assert.ok(await trigger.evaluate((el) => el === document.activeElement));
				await page.keyboard.press('Enter');
			}
			const dialog = page.getByRole('dialog');
			const link = dialog.getByRole('link', { name: 'TMDB 1000' });
			await link.focus();
			release.resolve();
			await dialog.getByRole('button', { name: /Add to watchlist/ }).waitFor({ timeout: 10000 });
			await dialog.getByText(/Save these title details publicly/).waitFor();
			assert.ok(await link.evaluate((el) => el === document.activeElement));
			const save = dialog.getByRole('button', { name: /Save rating/ });
			assert.equal(await dialog.getByRole('radio', { checked: true }).count(), 0);
			assert.ok(await save.isDisabled());
			assert.deepEqual(batches, []);
			await shot('actions');
			const stars = dialog.getByRole('radio', { name: '4 out of 5 stars', exact: true });
			if (mobile) await stars.tap();
			else await stars.press('Space');
			assert.ok(await stars.isChecked());
			assert.deepEqual(batches, []);
			if (mobile) await save.tap();
			else await save.click();
			await dialog.getByRole('button', { name: 'Clear latest rating' }).waitFor({ timeout: 10000 });
			assert.equal(batches.length, 1);
			assert.equal(batches[0].swapCommit, cid);
			assert.equal(
				batches[0].writes.find(({ collection }) => collection === 'social.popfeed.feed.review')
					.value.rating,
				8
			);
			await page.keyboard.press('Escape');
			await dialog.waitFor({ state: 'hidden' });
			await page.waitForFunction(
				() =>
					document.activeElement?.getAttribute('aria-label') ===
					'Rate or add The Long Field to watchlist'
			);
			await page.getByRole('button', { name: 'Rate or add Glass Harbour to watchlist' }).click();
			await dialog.getByText(/incompatible library entry/).waitFor({ timeout: 10000 });
			assert.equal(await dialog.getByRole('radio').count(), 0);
			assert.equal(await dialog.getByRole('button', { name: /Add to watchlist/ }).count(), 0);
			await shot('conflict');
			assert.ok(!state.calls.some(({ method }) => method.endsWith('applyWrites')));
			assert.equal(batches.length, 1);
			assert.equal(page.context().pages().length, 1);
			await page.keyboard.press('Escape');
			await dialog.waitFor({ state: 'hidden' });
			const opened = page.waitForEvent('popup', { timeout: 5000 });
			if (mobile) await poster.tap();
			else await poster.click();
			const popup = await opened;
			assert.equal(popup.url(), await poster.getAttribute('href'));
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	});
}

test('review likes are optimistic, retry the same record after failure and remove only that record', async () => {
	const requests = [];
	const hold = Promise.withResolvers();
	const { browser, page, errors } = await open({
		likes: async (method, input) => {
			requests.push({ method, input });
			if (method.endsWith('listRecords')) return [{ records: [] }];
			if (requests.length === 2) {
				await hold.promise;
				return [{ error: 'Unavailable' }, 503];
			}
			return [{ uri: `at://${alice.did}/${input.collection}/${input.rkey}`, cid: 'bafytest' }];
		}
	});
	try {
		await page.goto(`${base}/watch`);
		const first = rows(page).first();
		const like = first.getByRole('button', { name: 'Like this review, 3 likes', exact: true });
		const unlike = first.getByRole('button', { name: 'Unlike this review, 4 likes' });
		await like.press('Enter');
		await unlike.waitFor();
		assert.equal(await unlike.getAttribute('aria-pressed'), 'true');
		assert.ok(await unlike.isDisabled());
		hold.resolve();
		await first
			.getByRole('status')
			.filter({ hasText: /Could not update/ })
			.waitFor();
		await like.click();
		await unlike.click();
		await like.waitFor();
		assert.deepEqual(
			requests.map(({ method }) => method.split('.').at(-1)),
			['listRecords', 'createRecord', 'createRecord', 'deleteRecord']
		);
		const { repo, collection, rkey, record } = requests[2].input;
		assert.equal(repo, alice.did);
		assert.equal(collection, 'social.popfeed.feed.like');
		assert.match(rkey, /^[2-7a-z]{13}$/);
		assert.equal(requests[1].input.rkey, rkey);
		assert.deepEqual(record, {
			$type: collection,
			subjectType: 'review',
			subjectUri: `at://${critic.did}/social.popfeed.feed.review/c0`,
			createdAt: new Date(record.createdAt).toISOString()
		});
		assert.deepEqual(requests[3].input, { repo, collection, rkey, swapRecord: 'bafytest' });
		assert.deepEqual(errors, []);
	} finally {
		hold.resolve();
		await browser.close();
	}
});

test('signed in, friends are asked for in batches of 200 and their news merged newest first', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await page.goto(`${base}/watch`);
		await page.getByText('New from friends').waitFor();
		await page.locator('[data-watch-activity]').waitFor();
		await page.getByText('Watched it twice in a week.').waitFor();

		for (const method of [
			'watch.atmo.review.listActivity',
			'watch.atmo.review.listWrittenByActors'
		]) {
			const firsts = state.index.filter((call) => call.method === method && !call.params.cursor);
			const sent = firsts.map((call) => call.params.actors.split(','));
			assert.deepEqual(
				sent.map((actors) => actors.length),
				[200, 200, 50],
				`${method} in batches`
			);
			assert.deepEqual(sent.flat(), follows, `${method} asks about everyone followed, once`);
		}

		// Newest first across batches: the critic's and the friend's reviews interleave.
		const shown = await texts(page);
		const order = [
			'Slow, patient and worth every minute.',
			'My favourite this year.',
			'The second half drags, the ending lands.',
			'Watched it twice in a week.',
			'Funny, then very sad.'
		].map((text) => shown.indexOf(text));
		assert.ok(
			order.every((at) => at >= 0),
			'every friend review is shown'
		);
		assert.deepEqual(
			[...order].sort((a, b) => a - b),
			order,
			'newest first'
		);
		// Blocked and muted accounts are followed, and left out; the adult one too.
		for (const text of ['reader blocked', 'reader muted', 'labelled adult'])
			assert.ok(!shown.includes(text), text);
		const activity = await page
			.locator('[data-watch-activity] a')
			.evaluateAll((links) => links.map((link) => link.getAttribute('href')));
		assert.ok(activity.some((href) => href === '/profile/critic.test'));
		assert.ok(activity.some((href) => href === '/profile/friend.test'));
		for (const who of [blocked, muted, adult])
			assert.ok(!activity.includes(`/profile/${who.handle}`), who.handle);
		// Each tile says who did what, and one person has two at most.
		const tiles = await page
			.locator('[data-watch-activity] a[target="_blank"]')
			.evaluateAll((links) => links.map((link) => link.getAttribute('aria-label')));
		assert.ok(tiles.includes('Critic reviewed The Long Field, 5 out of 5 stars'), String(tiles));
		assert.equal(tiles.filter((label) => label.startsWith('Critic ')).length, 2);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a profile has the favourite four, and Watched, Reviews and Watchlist, page after page', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await sectionOf(page, critic.handle);
		const favourites = page.getByRole('region', { name: 'Favorites' });
		await favourites.waitFor();
		const favouriteLinks = await favourites
			.getByRole('link')
			.evaluateAll((links) =>
				links.map((link) => link.getAttribute('aria-label') ?? link.textContent)
			);
		assert.equal(favouriteLinks.length, 4, 'four favourites');

		// Watched: posters with stars, 60 and then the rest.
		const posters = page.locator('[data-watch-posters] a');
		await posters.nth(59).waitFor();
		await posters.nth(59).scrollIntoViewIfNeeded();
		await posters.nth(69).waitFor();
		const films = state.index.filter((call) => call.method === 'watch.atmo.review.getProfileFilms');
		assert.deepEqual(
			films.map((call) => call.params.cursor),
			[undefined, '60']
		);
		assert.ok((await page.locator('[data-watch-posters] [aria-label*="out of 10"]').count()) > 0);

		await page.getByRole('tab', { name: 'Reviews' }).click();
		await page.getByText('Slow, patient and worth every minute.').waitFor();
		await rows(page)
			.first()
			.getByRole('button', { name: /^Like this review/ })
			.waitFor();
		assert.equal(await rows(page).count(), 3, 'three written reviews of films and shows');
		assert.ok(!(await texts(page)).includes('A book, not a film.'));

		await page.getByRole('tab', { name: 'Watchlist' }).click();
		await page.locator('[data-watch-posters]').waitFor();
		assert.equal(await page.locator('[data-watch-posters] a').count(), 5);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('empty lists say so, and the reader’s own lead to atmo.watch', async () => {
	const { browser, page, errors } = await open();
	try {
		await sectionOf(page, reader.handle);
		await page.getByText('Nothing watched yet').waitFor();
		assert.equal(await page.getByRole('region', { name: 'Favorites' }).count(), 0);
		await page.getByRole('tab', { name: 'Reviews' }).click();
		await page.getByText('No reviews yet').waitFor();
		await page.getByRole('tab', { name: 'Watchlist' }).click();
		await page.getByText('Nothing on the watchlist').waitFor();
		// Someone else's profile has no way to atmo.watch for changing it.
		assert.equal(await page.getByRole('link', { name: 'Open atmo.watch' }).count(), 0);

		// The reader's own empty lists lead to atmo.watch, where titles are logged.
		await sectionOf(page, alice.handle, 'Watchlist');
		await page.getByText('Nothing on the watchlist').waitFor();
		assert.equal(
			await page.getByRole('link', { name: 'Open atmo.watch' }).getAttribute('href'),
			'https://atmo.watch'
		);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('while atmo.watch has not answered, the page and the profile show that they are loading', async () => {
	const { browser, page, errors } = await open({ index: 'hold' });
	try {
		await page.goto(`${base}/watch`);
		await page.locator('[data-watch-loading]').waitFor();
		await page.getByRole('status', { name: 'Loading' }).first().waitFor();
		assert.equal(await page.getByText('Nothing from the people you follow yet').count(), 0);
		await sectionOf(page, critic.handle);
		await page.getByRole('status', { name: 'Loading' }).first().waitFor();
		assert.equal(await page.getByText('Nothing watched yet').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('when atmo.watch cannot be read, the lists say so and try again', async () => {
	let down = true;
	const { browser, page, errors } = await open({
		index: () =>
			down ? [{ error: 'InternalServerError', message: 'SQLITE_BUSY' }, 500] : undefined
	});
	try {
		// Both of the page's lists, each with its own Try again; not the server's own words.
		await page.goto(`${base}/watch`);
		await page.getByText('atmo.watch is unavailable').nth(1).waitFor();
		assert.equal(await page.getByRole('button', { name: 'Try again' }).count(), 2);
		assert.equal(await page.getByText('SQLITE_BUSY').count(), 0);
		down = false;
		await page.getByRole('button', { name: 'Try again' }).first().click();
		await page.getByRole('button', { name: 'Try again' }).first().click();
		await page.locator('[data-watch-activity]').waitFor();
		await page.getByText('Slow, patient and worth every minute.').waitFor();

		down = true;
		await sectionOf(page, reader.handle, 'Reviews');
		await page.getByText('atmo.watch is unavailable').waitFor();
		down = false;
		await page.getByRole('button', { name: 'Try again' }).click();
		await page.getByText('No reviews yet').waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a review link in a post is a review card; by a blocked account it stays a link', async () => {
	const posts = {
		good: reviewPost('good', `https://atmo.watch/profile/${critic.handle}/review/c0`),
		popfeed: reviewPost(
			'popfeed',
			`https://popfeed.social/review/at://${friend.did}/social.popfeed.feed.review/f1`
		),
		blocked: reviewPost('blocked', `https://atmo.watch/profile/${blocked.handle}/review/b0`),
		title: reviewPost('title', 'https://atmo.watch/movie/1000-the-long-field')
	};
	const { browser, page, state, errors } = await open({ posts });
	try {
		await page.goto(`${base}/profile/${friend.handle}/post/good`);
		const card = page.locator('[data-watch-review] article');
		await card.waitFor();
		assert.ok((await card.innerText()).includes('The Long Field'));
		assert.ok((await card.innerText()).includes('Slow, patient'));
		assert.equal(
			await card.getByRole('link', { name: /comments on this review/ }).getAttribute('href'),
			`https://atmo.watch/profile/${critic.handle}/review/c0`
		);

		await card.getByRole('button', { name: /^Like this review/ }).waitFor();
		await page.goto(`${base}/profile/${friend.handle}/post/popfeed`);
		await page
			.locator('[data-watch-review] article')
			.getByText('My favourite this year.')
			.waitFor();

		const asked = state.index.length;
		await page.goto(`${base}/profile/${friend.handle}/post/blocked`);
		await page.getByText('A review on atmo.watch').waitFor();
		await page.waitForTimeout(1000);
		assert.equal(await page.locator('[data-watch-review] article').count(), 0);
		assert.ok(
			!state.index.slice(asked).some((call) => call.params.uri?.includes(blocked.did)),
			'the index is not asked for a blocked account’s review'
		);

		// A title is not a review: an ordinary link card.
		await page.goto(`${base}/profile/${friend.handle}/post/title`);
		await page.getByText('A review on atmo.watch').waitFor();
		assert.equal(await page.locator('[data-watch-review]').count(), 0);
		// The reviews came from the index, never from their authors' own servers.
		assert.ok(
			!state.calls.some(
				(call) =>
					call.method === 'com.atproto.repo.getRecord' &&
					call.params.collection === 'social.popfeed.feed.review'
			)
		);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a warned account’s own profile shows its lists without the pictures it chose', async () => {
	const { browser, page, errors } = await open();
	try {
		await sectionOf(page, warned.handle);
		const posters = page.locator('[data-watch-posters]');
		await posters.locator('img').first().waitFor();
		assert.equal(await posters.getByRole('link').count(), 4);
		// TMDB's posters stay; the ones from the account's own repository are placeholders.
		assert.equal(await posters.locator('img[src*="image.tmdb.org"]').count(), 2);
		assert.equal(await page.locator('img[src*="bafkreiown"]').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a review card on screen goes back to a link once its author is muted', async () => {
	const post = reviewPost('own', `https://atmo.watch/profile/${critic.handle}/review/c0`, critic);
	const { browser, page, errors } = await open({ feeds: { [critic.did]: [post] } });
	try {
		await page.goto(`${base}/profile/${critic.handle}`);
		const card = page.locator('[data-watch-review] article');
		await card.waitFor();
		await page
			.getByRole('region', { name: 'Profile' })
			.getByRole('button', { name: 'More' })
			.click();
		await page.getByRole('menuitem', { name: 'Mute account' }).click();
		await card.waitFor({ state: 'detached' });
		await page.getByText('A review on atmo.watch').waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('an account hidden by moderators shows nothing of theirs', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await sectionOf(page, hidden.handle);
		await page.locator('[data-watch-gate="hidden"]').waitFor();
		assert.ok(!state.index.some((call) => call.params.actor === hidden.did));
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('switched off under Settings → Apps, it leaves the menu and profiles', async () => {
	const { browser, page, errors } = await open({ appsOff: ['watch'] });
	try {
		await page.goto(`${base}/settings/apps`);
		await page.getByText('Films and shows people watch and review, from atmo.watch.').waitFor();
		await page.goto(`${base}/profile/${critic.handle}`);
		await page.getByRole('tab').first().waitFor();
		await page.waitForTimeout(1500);
		assert.equal(await page.getByRole('radio', { name: 'Movies & TV' }).count(), 0);
		assert.equal(await page.getByRole('link', { name: 'Movies & TV' }).count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});
