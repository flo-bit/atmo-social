// The mini-apps library, install buttons and the Saved tab in a real browser against pnpm dev
// (BASE_URL overrides :5173). Auth state is injected and every request is mocked: no real
// account is used, nothing is written anywhere and nothing leaves the machine.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	MODERATION,
	chess,
	date,
	defaultStore,
	install,
	maker,
	me,
	notes,
	open,
	other,
	pong,
	recordCid,
	storeItem,
	theirs,
	tilePost,
	tileRecord,
	visit
} from './fixtures/tiles.mjs';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const deferred = () => {
	let resolve;
	const promise = new Promise((yes) => (resolve = yes));
	return { promise, resolve };
};
const icons = (state) => state.pictures.filter((url) => url.includes('/avatar_thumbnail/'));
const records = (state) => state.pds.filter((asked) => asked.includes('getRecord'));
const hidden = { labels: [{ src: MODERATION, uri: other.did, val: '!hide', cts: date }] };
/** The reader's own profile, with this search in its address. */
const ownProfile = (search) => (url) =>
	url.pathname === '/profile/me.test' && url.search === search;
const storeRows = (page) => page.locator('[data-store-tile]');
const shownNames = (page) => page.locator('[data-entry="shown"] a .font-medium').allInnerTexts();
const button = (scope, installed) =>
	scope.getByRole('button', { name: installed ? 'Uninstall mini-app' : 'Install mini-app' });

test('a mini-app is installed from a post, shows in the library, opens and is uninstalled', async () => {
	const { browser, page, state, errors } = await open();
	try {
		const row = page.locator(`[data-post-uri="${tilePost.uri}"]`);
		await button(row, false).waitFor();
		// The list of installs was read once, for the button; nothing of the mini-app was.
		assert.equal(state.listings, 1);
		assert.deepEqual(state.loader, []);
		assert.deepEqual(records(state), []);

		// A double click writes one record.
		await button(row, false).dblclick();
		await button(row, true).waitFor();
		await page.getByText('Installed', { exact: true }).waitFor();
		await wait(300);
		assert.equal(state.writes.length, 1);
		const [write] = state.writes;
		assert.deepEqual(Object.keys(write).sort(), ['collection', 'record', 'repo']);
		assert.equal(write.repo, me.did);
		assert.equal(write.collection, 'ing.dasl.install');
		// The record mu writes: the tile by DID, and its record's CID as it stands now, which
		// is not the one the post was made with.
		assert.deepEqual(Object.keys(write.record).sort(), ['$type', 'createdAt', 'subject']);
		assert.equal(write.record.$type, 'ing.dasl.install');
		assert.deepEqual(write.record.subject, { uri: pong.uri, cid: pong.cid });
		assert.notEqual(pong.cid, recordCid(7777));
		assert.ok(Math.abs(Date.parse(write.record.createdAt) - Date.now()) < 60_000);
		assert.match(write.record.createdAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);

		// In the library, under its short name.
		await page.getByRole('link', { name: 'Mini-apps', exact: true }).click();
		await page.waitForURL('**/apps');
		const tile = page.locator('[data-library-tile]');
		await tile.getByRole('link', { name: 'Open Pong' }).waitFor();
		assert.equal(await tile.count(), 1);
		assert.equal((await tile.innerText()).trim(), 'Pong');
		assert.equal(icons(state).length, 1);
		assert.equal(state.listings, 1, 'the library reads the list the button read');

		// What it is, without running it.
		await tile.hover();
		await tile.getByRole('button', { name: 'About Pong' }).click();
		const about = page.getByRole('dialog', { name: 'Pong Deluxe Edition' });
		await about.getByText('The old game, for two thumbs.').waitFor();
		await about.getByText('@tiles.test').waitFor();
		assert.equal(await about.locator('img[src*="/feed_thumbnail/"]').count(), 1);
		await about.getByRole('button', { name: 'Uninstall' }).waitFor();
		assert.deepEqual(state.loader, [], 'nothing runs before it is opened');

		// Opened: its own page, wide, and it starts.
		await about.getByRole('link', { name: 'Open' }).click();
		await page.waitForURL('**/profile/tiles.test/app/pong');
		await page.getByRole('heading', { name: 'Pong Deluxe Edition' }).waitFor();
		// The fixture's files are not a mini-app that can run: the player says so once it has
		// been started, which is what is checked here. Play was not pressed by the test.
		await page.locator('[data-tile-page]').getByRole('alert').waitFor();
		assert.ok((await page.locator('main').evaluate((node) => node.clientWidth)) > 700);

		await page.getByRole('button', { name: 'Back' }).click();
		await page.waitForURL('**/apps');

		// Opened by its address, it waits for Play.
		await visit(page, '/profile/tiles.test/app/pong');
		await page.getByRole('button', { name: /^Play mini-app/ }).waitFor();
		await wait(400);
		assert.equal(await page.locator('[data-tile-page]').getByRole('alert').count(), 0);

		// Uninstalled from its page: nothing is asked, and it can be undone.
		const header = page.locator('[data-page-header]');
		await button(header, true).click();
		await button(header, false).waitFor();
		assert.deepEqual(state.deletes, [
			{ repo: me.did, collection: 'ing.dasl.install', rkey: '3new1' }
		]);
		await page.getByRole('button', { name: 'Undo' }).click();
		await button(header, true).waitFor();
		await wait(300);
		assert.equal(state.writes.length, 2);
		assert.deepEqual(state.writes[1], { ...write, rkey: '3new1' });

		await button(header, true).click();
		await button(header, false).waitFor();
		await page.getByRole('button', { name: 'Back' }).click();
		await page.waitForURL('**/apps');
		await page
			.getByText(
				'Install a mini-app from Trending, Top or New, or with the download button on its card.'
			)
			.waitFor();
		assert.equal(state.listings, 1);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a mini-app starts on its page only on the press in the library that led there', async () => {
	const { browser, page, errors } = await open({ installs: [install('3aaa', pong)] });
	const started = () => page.locator('[data-tile-page]').getByRole('alert');
	try {
		await page.getByRole('link', { name: 'Mini-apps', exact: true }).click();
		await page.getByRole('link', { name: 'Open Pong' }).waitFor();
		// A press whose page never came: its navigation is called off.
		await page.evaluate(() =>
			addEventListener('click', (event) => event.preventDefault(), { capture: true, once: true })
		);
		await page.getByRole('link', { name: 'Open Pong' }).click();
		await wait(300);
		assert.equal(new URL(page.url()).pathname, '/apps');
		// The library is left for elsewhere; the mini-app reached later by a link waits for Play.
		await page.getByRole('link', { name: 'Home', exact: true }).click();
		await page.locator('[data-home-view] article').first().waitFor();
		await page
			.locator(`[data-post-uri="${tilePost.uri}"]`)
			.getByRole('button', { name: /^Play mini-app/ })
			.waitFor();
		await visit(page, '/profile/tiles.test/app/pong');
		await page
			.locator('[data-tile-page]')
			.getByRole('button', { name: /^Play mini-app/ })
			.waitFor();
		await wait(600);
		assert.equal(await started().count(), 0);

		// The press that leads there does start it.
		await page.getByRole('link', { name: 'Mini-apps', exact: true }).click();
		await page.getByRole('link', { name: 'Open Pong' }).click();
		await page.waitForURL('**/profile/tiles.test/app/pong');
		await started().waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('the install button stays on the line that names the author when the card says more', async () => {
	const { browser, page, errors } = await open();
	try {
		const row = page.locator(`[data-post-uri="${tilePost.uri}"]`);
		await button(row, false).waitFor();
		const box = (locator) => locator.boundingBox();
		const credit = row.locator('[data-tile] span.border-t');
		const centre = async () => {
			const found = await box(button(row, false));
			return found.y + found.height / 2;
		};
		const on = async () => {
			const line = await box(credit);
			const at = await centre();
			return at > line.y && at < line.y + line.height;
		};
		assert.ok(await on());
		// The fixture is no mini-app that can run: Kit says so on a line of its own, under it.
		await row.getByRole('button', { name: /^Play mini-app/ }).click();
		const alert = row.locator('[data-tile] [role=alert]');
		await alert.waitFor();
		await wait(300);
		assert.ok(await on());
		assert.ok((await centre()) < (await box(alert)).y);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('the button shows the change at once and takes it back when the write fails', async () => {
	const { browser, page, state, errors } = await open({ installs: [install('3aaa', chess)] });
	try {
		const row = page.locator(`[data-post-uri="${tilePost.uri}"]`);
		await button(row, false).waitFor();
		assert.equal(await button(row, false).getAttribute('aria-pressed'), 'false');
		state.writeGate = deferred();
		state.failWrite = true;
		await button(row, false).click();
		// Installed before the server has answered.
		await button(row, true).waitFor();
		assert.equal(await button(row, true).getAttribute('aria-pressed'), 'true');
		// Pressed again meanwhile: nothing more is asked.
		await button(row, true).click();
		await wait(200);
		assert.equal(state.writes.length, 1);
		assert.deepEqual(state.deletes, []);
		state.writeGate.resolve();
		await page.getByText('Could not install. Try again.').waitFor();
		await button(row, false).waitFor();

		// The same for an uninstall, on the profile's grid, where each card has the button.
		await visit(page, `/profile/${maker.handle}`);
		await page.getByRole('radio', { name: 'Mini-apps' }).click();
		const cards = page.locator('[data-tile-card]');
		await cards.nth(2).waitFor();
		assert.deepEqual(
			await cards.evaluateAll((all) =>
				all.map((card) => card.querySelector('[data-tile-install]').dataset.tileInstall)
			),
			['install', 'installed', 'install']
		);
		state.failDelete = true;
		await button(cards.nth(1), true).click();
		await page.getByText('Could not uninstall. Try again.').waitFor();
		await button(cards.nth(1), true).waitFor();
		assert.equal(state.deletes.length, 1);
		assert.equal(state.listings, 1);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('signed out, the button and the library ask for sign-in and nothing is read or written', async () => {
	const { browser, page, state, errors } = await open({ signedIn: false });
	try {
		const row = page.locator(`[data-post-uri="${tilePost.uri}"]`);
		await button(row, false).click();
		const dialog = page.getByRole('dialog');
		await dialog.waitFor();
		await page.keyboard.press('Escape');
		await dialog.waitFor({ state: 'detached' });
		await page.getByRole('link', { name: 'Mini-apps', exact: true }).click();
		// Nothing installed to show: the store's lists, Trending first, and no Installed tab.
		await page.getByRole('tab', { name: 'Trending', selected: true }).waitFor();
		assert.equal(await page.getByRole('tab', { name: 'Installed' }).count(), 0);
		assert.equal(state.listings, 0);
		assert.deepEqual(state.writes, []);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('an installed mini-app whose author was hidden is unavailable, asks for nothing of theirs, and can be uninstalled', async () => {
	const { browser, page, state, errors } = await open({
		installs: [
			install('3aaa', pong, '2026-12-01T10:00:00.000Z'),
			install('3aab', theirs, '2026-12-02T10:00:00.000Z'),
			// Installed twice, from two devices: listed once.
			install('3aac', theirs, '2026-11-02T10:00:00.000Z'),
			install('3aad', notes, '2026-11-01T10:00:00.000Z')
		],
		profiles: { [other.did]: hidden }
	});
	try {
		await page.getByRole('link', { name: 'Mini-apps', exact: true }).click();
		const tiles = page.locator('[data-library-tile]');
		await page.getByRole('link', { name: 'Open Pong' }).waitFor();
		await page.getByRole('link', { name: 'Open Notes' }).waitFor();
		// Latest installed first.
		assert.deepEqual(await tiles.evaluateAll((all) => all.map((tile) => tile.innerText.trim())), [
			'Unavailable',
			'Pong',
			'Notes'
		]);
		await wait(500);
		// Neither their record nor a picture of theirs was asked for.
		assert.ok(!state.pds.some((asked) => asked.includes(encodeURIComponent(other.did))));
		assert.ok(!state.pictures.some((url) => url.includes(other.did)));
		assert.equal(await tiles.first().locator('img').count(), 0);
		assert.equal(await tiles.first().getByRole('link').count(), 0);
		// The others have their icons: the biggest that is not a mask.
		assert.equal(icons(state).length, 2);
		assert.ok(icons(state).every((url) => /bafkreib[a-j]{3}a+@png$/.test(url)));

		await tiles.first().getByRole('button').click();
		const about = page.getByRole('dialog', { name: 'Mini-app' });
		await about.getByText('Hidden by moderators').waitFor();
		assert.equal(await about.getByRole('link', { name: 'Open' }).count(), 0);
		assert.equal(await about.locator('img').count(), 0);
		// Nothing of the author: no name, no handle, no picture, no link to them.
		assert.equal(await about.getByText(/Other|other\.test/).count(), 0);
		assert.equal(await about.getByRole('link').count(), 0);
		assert.ok(!state.pictures.some((url) => url.includes('/avatar/')));
		await about.getByRole('button', { name: 'Uninstall' }).click();
		await about.waitFor({ state: 'detached' });
		await page.getByText('Uninstalled').waitFor();
		assert.equal(await tiles.count(), 2);
		// Every record of it is deleted.
		assert.deepEqual(state.deletes.map((each) => each.rkey).sort(), ['3aab', '3aac']);

		// On its own page it cannot be started either, and its record is not read.
		await visit(page, `/profile/${other.handle}/app/synth`);
		await page.locator('main').getByText('Hidden by moderators').waitFor();
		await wait(400);
		assert.equal(await page.getByRole('button', { name: /^Play mini-app/ }).count(), 0);
		assert.ok(!state.pds.some((asked) => asked.includes(encodeURIComponent(other.did))));
		assert.deepEqual(state.loader, []);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a muted author’s installed mini-app shows nothing of theirs, and Undo goes with the account', async () => {
	const { browser, page, state, errors } = await open({
		installs: [install('3aaa', theirs)],
		profiles: { [other.did]: { viewer: { muted: true } } },
		tilePosts: false
	});
	try {
		await page.getByRole('link', { name: 'Mini-apps', exact: true }).click();
		await page.getByRole('button', { name: /unavailable/ }).click();
		const about = page.getByRole('dialog', { name: 'Mini-app' });
		await about.getByText('Muted account').waitFor();
		await wait(400);
		// A muted account's avatar is not blurred by its labels: it is not shown at all.
		assert.equal(await about.locator('img').count(), 0);
		assert.equal(await about.getByText(/Other|other\.test/).count(), 0);
		assert.deepEqual(state.pictures, []);
		assert.deepEqual(state.pds, []);
		await about.getByRole('button', { name: 'Uninstall' }).click();
		const undo = page.getByRole('button', { name: 'Undo' });
		await undo.waitFor();
		// The account changes while the notice is up: the offer goes, and nothing is written.
		await page.evaluate(async () => {
			const load = (path) =>
				import(
					performance
						.getEntriesByType('resource')
						.map((r) => r.name)
						.find((url) => new URL(url).pathname === path)
				);
			const { session } = await load('/src/lib/state/session.svelte.ts');
			session.did = 'did:plc:someoneelse';
		});
		await undo.waitFor({ state: 'detached', timeout: 2000 });
		await wait(300);
		assert.deepEqual(state.writes, []);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('the library asks for no record or icon before the author is known, and none when that fails', async () => {
	const { browser, page, state, errors } = await open({
		installs: [install('3aaa', pong), install('3aab', theirs, '2026-11-02T10:00:00.000Z')],
		tilePosts: false
	});
	try {
		state.profileGate = deferred();
		state.failProfiles = [other.did];
		await page.getByRole('link', { name: 'Mini-apps', exact: true }).click();
		await page.locator('[data-library-tile]').nth(1).waitFor();
		await wait(600);
		assert.deepEqual(state.pds, []);
		assert.deepEqual(state.pictures, []);
		assert.equal(await page.locator('[data-library-tile] img').count(), 0);
		state.profileGate.resolve();
		await page.getByRole('link', { name: 'Open Pong' }).waitFor();
		await page.getByText('Unavailable').waitFor();
		await wait(400);
		// Both authors in one request, none asked for one by one.
		assert.deepEqual(
			state.profileBatches.map((actors) => [...actors].sort()),
			[[maker.did, other.did].sort()]
		);
		assert.deepEqual(
			state.profileReads.filter((actor) => actor !== me.did),
			[]
		);
		assert.equal(records(state).length, 1);
		assert.equal(icons(state).length, 1);
		assert.ok(!state.pds.some((asked) => asked.includes(encodeURIComponent(other.did))));
		// It says why, offers to ask again, and can be uninstalled meanwhile.
		await page.getByRole('button', { name: /unavailable/ }).click();
		const about = page.getByRole('dialog', { name: 'Mini-app' });
		await about.getByText('The author’s account is unavailable.').waitFor();
		await about.getByRole('button', { name: 'Uninstall' }).waitFor();
		state.failProfiles = [];
		await about.getByRole('button', { name: 'Try again' }).click();
		await page.getByRole('dialog', { name: 'Synth' }).waitFor();
		assert.deepEqual(state.loader, []);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('Saved is a tab of the reader’s own profile, and /saved leads there', async () => {
	const { browser, page, errors } = await open();
	try {
		// No entry of its own in the navigation.
		const rail = page.getByRole('navigation', { name: 'Navigation' });
		assert.deepEqual(
			(
				await rail.locator('a, button').evaluateAll((all) => all.map((item) => item.ariaLabel))
			).filter((label) => label !== 'Account menu'),
			[
				'Home',
				'Search',
				'Notifications',
				'Messages',
				'Events',
				'Blog',
				'Video',
				'Movies & TV',
				'Mini-apps',
				'Profile',
				'Settings'
			]
		);
		// An old link: the reader's profile, on Saved, with its search, in the address too.
		await visit(page, '/saved?q=keeping');
		await page.waitForURL(ownProfile('?q=keeping'));
		await page.getByRole('tab', { name: 'Saved', selected: true }).waitFor();
		assert.equal(await page.getByRole('combobox').inputValue(), 'keeping');
		await page.locator('article').getByText('A post worth keeping for later.').waitFor();
		// The redirect took the place of /saved: Back does not land on it again.
		await page.goBack();
		await page.locator('[data-home-view] article').first().waitFor();
		assert.equal(new URL(page.url()).pathname, '/');

		// An old link to another of the reader's collections opens on it, without the words of
		// the search before.
		await visit(page, '/saved?in=likes');
		await page.waitForURL(ownProfile('?in=likes'));
		await page
			.getByRole('group', { name: 'Search in' })
			.getByRole('radio', { name: 'Likes', checked: true })
			.waitFor();
		assert.equal(await page.getByRole('combobox').inputValue(), '');
		await visit(page, '/saved?in=bookmarks');
		await page.waitForURL(ownProfile(''));
		await page.getByRole('group', { name: 'Search in' }).waitFor({ state: 'detached' });
		await page.goBack();
		await page.goBack();
		await page.locator('[data-home-view] article').first().waitFor();

		// The profile's address with a search (a reload, a link) opens on Saved with it.
		await visit(page, '/profile/me.test?q=keeping');
		await page.getByRole('tab', { name: 'Saved', selected: true }).waitFor();
		assert.equal(await page.getByRole('combobox').inputValue(), 'keeping');
		await page.locator('article').getByText('A post worth keeping for later.').waitFor();
		// Another tab has no search in its address; back on Saved, the search is as it was.
		await page.getByRole('tab', { name: 'Likes' }).click();
		await page.waitForURL(ownProfile(''));
		await page.getByRole('tab', { name: 'Saved' }).click();
		await page.waitForURL(ownProfile('?q=keeping'));
		assert.equal(await page.getByRole('combobox').inputValue(), 'keeping');
		await page.getByRole('combobox').fill('');
		await page.waitForURL(ownProfile(''));
		await page.getByRole('link', { name: 'Home', exact: true }).click();
		await page.locator('[data-home-view] article').first().waitFor();

		// From the profile: next to Likes, remembered, searched on this device.
		await page.getByRole('link', { name: 'Profile', exact: true }).click();
		await page.getByRole('tab', { name: 'Saved', selected: true }).waitFor();
		assert.deepEqual(
			await page.getByRole('tab').evaluateAll((all) => all.map((tab) => tab.textContent.trim())),
			['Posts', 'Replies', 'Media', 'Videos', 'Likes', 'Saved', 'Feeds']
		);
		await page.getByRole('tab', { name: 'Saved', selected: true }).waitFor();
		await page.getByRole('combobox').fill('nothing like this');
		await page.getByText('No posts found').waitFor();
		await page.waitForURL(ownProfile('?q=nothing+like+this'));
		// A search can look through the reader's likes, posts and reposts too.
		assert.deepEqual(
			await page
				.getByRole('group', { name: 'Search in' })
				.getByRole('radio')
				.evaluateAll((all) => all.map((item) => item.textContent.trim())),
			['Saved', 'Likes', 'Posts', 'Reposts']
		);
		await page
			.getByRole('group', { name: 'Search in' })
			.getByRole('radio', { name: 'Likes' })
			.click();
		await page.waitForURL(ownProfile('?q=nothing+like+this&in=likes'));
		await page.getByRole('combobox').fill('');
		await page.locator('article').getByText('A post worth keeping for later.').waitFor();
		await page.getByRole('group', { name: 'Search in' }).waitFor({ state: 'detached' });
		await page.waitForURL(ownProfile(''));

		// Someone else's profile has no such tab.
		await visit(page, `/profile/${maker.handle}`);
		await page.getByRole('heading', { name: 'Tiles' }).waitFor();
		await page.getByRole('tab', { name: 'Posts' }).waitFor();
		assert.equal(await page.getByRole('tab', { name: 'Saved' }).count(), 0);
		assert.equal(await page.getByRole('tab', { name: 'Likes' }).count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('signed out, /saved asks for sign-in', async () => {
	const { browser, page, errors } = await open({ signedIn: false });
	try {
		await visit(page, '/saved');
		await page.getByText('Sign in to see your saved posts').waitFor();
		assert.equal(new URL(page.url()).pathname, '/saved');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('the sidebar fits a short window by scrolling, and the phone keeps apps in its menu', async () => {
	const short = await open({ viewport: { width: 1024, height: 480 } });
	try {
		const rail = short.page.getByRole('navigation', { name: 'Navigation' });
		const link = rail.getByRole('link', { name: 'Mini-apps' });
		// Too short for every entry: it scrolls, and only then.
		const fits = await rail.evaluate((node) => node.scrollHeight <= node.clientHeight + 1);
		assert.equal(fits, false);
		assert.match(await rail.evaluate((node) => getComputedStyle(node).overflowY), /auto|scroll/);
		await link.scrollIntoViewIfNeeded();
		await link.click();
		await short.page.waitForURL('**/apps');
		await short.page.setViewportSize({ width: 1024, height: 900 });
		await short.page.waitForFunction(
			() =>
				getComputedStyle(document.querySelector('nav[aria-label="Navigation"]')).overflowY ===
				'visible'
		);
		assert.deepEqual(short.errors, []);
	} finally {
		await short.browser.close();
	}
	const phone = await open({ mobile: true, installs: [install('3aaa', pong)] });
	try {
		const { page } = phone;
		const bar = page.getByRole('navigation', { name: 'Navigation' });
		assert.deepEqual(
			await bar.getByRole('link').evaluateAll((links) => links.map((link) => link.ariaLabel)),
			['Home', 'Notifications', 'Messages', 'Profile']
		);
		await page.locator('[data-top-bar]').getByRole('button', { name: 'Menu' }).tap();
		const menu = page.getByRole('dialog', { name: 'Menu' });
		await menu.getByRole('link', { name: 'Settings' }).waitFor();
		assert.equal(await menu.getByRole('link', { name: 'Saved' }).count(), 0);
		// Every entry is within the drawer, none cut off.
		const height = await page.evaluate(() => innerHeight);
		for (const item of await menu.locator('a, button').all()) {
			const box = await item.boundingBox();
			assert.ok(box && box.y >= 0 && box.y + box.height <= height, await item.innerText());
		}
		await menu.getByRole('link', { name: 'Mini-apps' }).tap();
		await page.waitForURL('**/apps');
		// The badge that says what a mini-app is needs no pointer to be found.
		await page.getByRole('link', { name: 'Open Pong' }).waitFor();
		await page.getByRole('button', { name: 'About Pong' }).tap();
		await page.getByRole('dialog', { name: 'Pong Deluxe Edition' }).waitFor();
		assert.deepEqual(phone.errors, []);
	} finally {
		await phone.browser.close();
	}
});

test('the page of a mini-app that does not exist says so', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await visit(page, `/profile/${maker.handle}/app/nothing`);
		await page.getByText('This mini-app no longer exists.').waitFor();
		assert.equal(await page.locator('[data-page-header] [data-tile-install]').count(), 0);
		assert.deepEqual(state.loader, []);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('signed out, Top and New show nothing of a mini-app before its author is known', async () => {
	// Nothing installed lately: Trending is left out and Top comes first.
	const { browser, page, state, errors } = await open({
		signedIn: false,
		store: { ...defaultStore(), listTrending: { '': { apps: [] } } }
	});
	try {
		state.profileGate = deferred();
		await visit(page, '/apps');
		await page.getByRole('tab', { name: 'Top', selected: true }).waitFor();
		assert.deepEqual(await page.getByRole('tab').allInnerTexts(), ['Top', 'New']);
		await storeRows(page).first().waitFor();
		await wait(400);
		// The authors are being looked up: no name, no picture, no author yet.
		assert.equal(await page.locator('[data-entry="shown"]').count(), 0);
		assert.equal(icons(state).length, 0);
		assert.doesNotMatch(await page.locator('main').innerText(), /Pong|Synth|Tiles|Other/);
		// One request for the authors that came near together.
		assert.equal(state.profileBatches.length, 1);
		assert.deepEqual([...state.profileBatches[0]].sort(), [maker.did, other.did].sort());
		state.profileGate.resolve();
		state.profileGate = null;

		await page.locator('[data-entry="shown"]').first().waitFor();
		assert.deepEqual(await shownNames(page), ['Pong Deluxe Edition', 'Synth']);
		// Named as the app view names them, not as the store does; counts from the store.
		const first = storeRows(page).first();
		assert.match(await first.innerText(), /Tiles\s*· 1\.2K installs/);
		assert.doesNotMatch(await page.locator('main').innerText(), /\(store\)/);
		// Adult content signed out: left out; a stub under a warning: covered, without its name.
		assert.equal(await page.locator(`[data-store-tile*="/hidden"]`).count(), 0);
		const warned = page.locator(`[data-store-tile*="/warned"]`);
		assert.equal(await warned.getAttribute('data-entry'), 'covered');
		assert.match(await warned.innerText(), /Content warning/);
		assert.doesNotMatch(await warned.innerText(), /Warned Thing/);
		assert.equal(await warned.locator('img').count(), 0);

		// Show more goes on with the cursor.
		await page.getByRole('button', { name: 'Show more' }).click();
		await page.locator('[data-store-tile*="/chess"][data-entry="shown"]').waitFor();
		assert.equal(await page.getByRole('button', { name: 'Show more' }).count(), 0);

		// New, then Top again: kept for the session, not asked again.
		await page.getByRole('tab', { name: 'New' }).click();
		await page.locator('[data-store-tile*="/notes"][data-entry="shown"]').waitFor();
		assert.match(await page.locator('[data-store-tile*="/notes"]').innerText(), /0 installs/);
		await page.getByRole('tab', { name: 'Top' }).click();
		await page.locator('[data-store-tile*="/chess"]').waitFor();
		assert.deepEqual(
			state.storeAsked.map((asked) => asked.path),
			[
				'/xrpc/tools.atmo.apps.listTrending?limit=24',
				'/xrpc/tools.atmo.apps.listPopular?limit=24',
				'/xrpc/tools.atmo.apps.listPopular?limit=24&cursor=two',
				'/xrpc/tools.atmo.apps.listNew?limit=24'
			]
		);
		assert.ok(state.storeAsked.every((asked) => asked.method === 'GET' && !asked.cookie));

		// Install asks for sign-in.
		await button(first, false).click();
		await page.getByRole('dialog').waitFor();
		await page.keyboard.press('Escape');

		// Opened: its own page, waiting for Play.
		await first.getByRole('link').click();
		await page.waitForURL('**/profile/tiles.test/app/pong');
		await page.getByRole('button', { name: /^Play mini-app/ }).waitFor();
		await wait(400);
		assert.deepEqual(state.loader, []);
		assert.deepEqual(state.writes, []);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('Trending comes first signed out, and goes on with its rank cursor', async () => {
	const { browser, page, state, errors } = await open({ signedIn: false });
	try {
		await visit(page, '/apps');
		await page.getByRole('tab', { name: 'Trending', selected: true }).waitFor();
		assert.deepEqual(await page.getByRole('tab').allInnerTexts(), ['Trending', 'Top', 'New']);
		const list = page.getByRole('list', { name: 'Trending mini-apps' });
		await list.locator('[data-store-tile*="/chess"][data-entry="shown"]').waitFor();
		// The store's covered stub stays covered here too.
		const warned = list.locator('[data-store-tile*="/warned"]');
		assert.equal(await warned.getAttribute('data-entry'), 'covered');
		assert.doesNotMatch(await warned.innerText(), /Warned Thing/);
		await page.getByRole('button', { name: 'Show more' }).click();
		await list.locator('[data-store-tile*="/notes"][data-entry="shown"]').waitFor();
		assert.equal(await page.getByRole('button', { name: 'Show more' }).count(), 0);
		assert.deepEqual(
			state.storeAsked.map((asked) => asked.path),
			[
				'/xrpc/tools.atmo.apps.listTrending?limit=24',
				'/xrpc/tools.atmo.apps.listTrending?limit=24&cursor=2'
			]
		);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('signed in, blocked authors are left out, a failed lookup stays covered, and Install works', async () => {
	// An author the app view does not answer for: a failed lookup.
	const gone = {
		did: 'did:plc:gonegonegonegonegonegone',
		handle: 'gone.test',
		displayName: 'Gone'
	};
	const lost = tileRecord(gone.did, 'lost', 8, { name: 'Lost Thing' });
	const { browser, page, state, errors } = await open({
		profiles: {
			[other.did]: { viewer: { blocking: `at://${me.did}/app.bsky.graph.block/1` } }
		},
		store: {
			listPopular: {
				'': {
					apps: [storeItem(pong, maker, 5), storeItem(theirs, other, 4), storeItem(lost, gone, 3)]
				}
			}
		}
	});
	try {
		await visit(page, '/apps');
		await page.getByRole('tab', { name: 'Installed', selected: true }).waitFor();
		await page.getByText('Install a mini-app from Trending, Top or New').waitFor();
		await page.getByRole('tab', { name: 'Top' }).click();
		const row = page.locator('[data-store-tile*="/pong"][data-entry="shown"]');
		await row.waitFor();
		const lostRow = page.locator('[data-store-tile*="/lost"]');
		assert.equal(await lostRow.getAttribute('data-entry'), 'covered');
		assert.match(await lostRow.innerText(), /The author’s account is unavailable\./);
		assert.equal(await lostRow.locator('img').count(), 0);
		assert.doesNotMatch(await page.locator('main').innerText(), /Lost Thing|Synth/);
		assert.equal(await page.locator('[data-store-tile*="/synth"]').count(), 0);
		assert.equal(icons(state).filter((url) => !url.includes(maker.did)).length, 0);

		await button(row, false).click();
		await button(row, true).waitFor();
		await wait(300);
		assert.equal(state.writes.length, 1);
		assert.deepEqual(state.writes[0].record.subject, { uri: pong.uri, cid: pong.cid });
		await page.getByRole('tab', { name: 'Installed' }).click();
		await page.getByRole('link', { name: 'Open Pong' }).waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('Top asks for no author before the reader’s label preferences are in', async () => {
	const { browser, page, state, errors } = await open();
	try {
		// As right after signing in, before the preferences (and the labelers in them) are read.
		await page.evaluate(async () => {
			const path = '/src/lib/state/session.svelte.ts';
			const url = performance
				.getEntriesByType('resource')
				.map((r) => r.name)
				.find((name) => new URL(name).pathname === path);
			const { session } = await import(url);
			session.prefsReady = false;
		});
		const before = state.profileBatches.length;
		await visit(page, '/apps');
		await page.getByRole('tab', { name: 'Top' }).click();
		await storeRows(page).first().waitFor();
		await wait(600);
		assert.equal(state.profileBatches.length, before);
		assert.equal(await page.locator('[data-entry="shown"]').count(), 0);
		await page.evaluate(async () => {
			const path = '/src/lib/state/session.svelte.ts';
			const url = performance
				.getEntriesByType('resource')
				.map((r) => r.name)
				.find((name) => new URL(name).pathname === path);
			const { session } = await import(url);
			session.prefsReady = true;
		});
		await page.locator('[data-entry="shown"]').first().waitFor();
		assert.ok(state.profileBatches.length > before);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('when apps.atmo.tools is down, Top says so and the installed ones still show', async () => {
	const { browser, page, state, errors } = await open({ installs: [install('3aaa', chess)] });
	try {
		state.storeDown = true;
		await visit(page, '/apps');
		await page.getByRole('link', { name: 'Open Chess' }).waitFor();
		await page.getByRole('tab', { name: 'Top' }).click();
		await page.getByText('apps.atmo.tools is not answering right now').waitFor();
		state.storeDown = false;
		await page.getByRole('button', { name: 'Try again' }).click();
		await page.locator('[data-store-tile*="/pong"][data-entry="shown"]').waitFor();
		await page.getByRole('tab', { name: 'Installed' }).click();
		await page.getByRole('link', { name: 'Open Chess' }).waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});
