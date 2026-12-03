// Screenshots of the mini-apps library, install buttons and the Saved tab with the fixture
// account: `node scripts/mini-apps-shots.mjs <directory> [before|after]`, against pnpm dev
// (BASE_URL overrides :5173). "before" takes only what the app had before the library.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
	chess,
	install,
	maker,
	me,
	notes,
	open,
	other,
	pong,
	theirs,
	visit
} from './fixtures/tiles.mjs';

const [dir = 'shots', prefix = 'after'] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const after = prefix !== 'before';
const installs = [
	install('3aaa', pong, '2026-12-01T10:00:00.000Z'),
	install('3aab', chess, '2026-12-02T10:00:00.000Z'),
	install('3aac', notes, '2026-11-30T10:00:00.000Z'),
	install('3aad', theirs, '2026-11-29T10:00:00.000Z')
];
// An installed mini-app whose author was hidden afterwards.
const profiles = {
	[other.did]: {
		labels: [
			{
				src: 'did:plc:ar7c4by46qjdydhdevvrndac',
				uri: other.did,
				val: '!hide',
				cts: '2026-11-18T12:00:00.000Z'
			}
		]
	}
};

for (const mobile of [false, true])
	for (const scheme of ['light', 'dark']) {
		const { browser, page } = await open({ mobile, scheme, installs, profiles });
		const shot = async (name) => {
			await page.waitForTimeout(500);
			await page.screenshot({
				path: join(dir, `${prefix}-${name}-${mobile ? 'phone' : 'desktop'}-${scheme}.png`)
			});
		};
		const menu = async () => {
			await page.getByRole('button', { name: 'Menu' }).first().tap();
			await page
				.getByRole('dialog', { name: 'Menu' })
				.getByRole('link', { name: 'Settings' })
				.waitFor();
		};
		try {
			await page.getByRole('button', { name: /^Play mini-app/ }).waitFor();
			await shot('post');
			if (mobile) {
				await menu();
				await shot('drawer');
				await page.keyboard.press('Escape');
			}
			if (after) {
				await visit(page, '/apps');
				await page.getByRole('link', { name: 'Open Pong' }).waitFor();
				await page.getByText('Unavailable').waitFor();
				await shot('library');
				await page.getByRole('button', { name: 'About Pong' }).click();
				await page.getByRole('dialog').getByText('The old game').waitFor();
				await shot('details');
				await page.keyboard.press('Escape');
				await page
					.getByRole('button', { name: /^About/ })
					.last()
					.click();
				await page.getByRole('dialog').getByRole('button', { name: 'Uninstall' }).waitFor();
				await shot('details-unavailable');
				await page.keyboard.press('Escape');
				await visit(page, `/profile/${maker.handle}/app/pong`);
				await page.getByRole('button', { name: /^Play mini-app/ }).waitFor();
				await shot('app-page');
				await page.getByRole('button', { name: 'Uninstall mini-app' }).click();
				await page.getByRole('button', { name: 'Undo' }).waitFor();
				await shot('uninstalled');
			}
			await visit(page, `/profile/${maker.handle}`);
			await page.getByRole('radio', { name: 'Mini-apps' }).click();
			await page.locator('[data-tile-card]').first().waitFor();
			await shot('profile-grid');
			if (after) {
				await visit(page, `/profile/${me.handle}`);
				await page.getByRole('tab', { name: 'Saved' }).click();
			} else await visit(page, '/saved');
			await page.getByText('A post worth keeping').waitFor();
			// Without the notice left by the uninstall, and from the top.
			await page
				.getByRole('button', { name: 'Undo' })
				.waitFor({ state: 'detached', timeout: 9000 });
			await page.evaluate(() => scrollTo(0, 0));
			await shot('saved');
		} finally {
			await browser.close();
		}
	}

// The sidebar in a short window.
for (const scheme of ['light', 'dark']) {
	const { browser, page } = await open({ scheme, viewport: { width: 1024, height: 480 } });
	try {
		await page.waitForTimeout(500);
		await page.screenshot({ path: join(dir, `${prefix}-short-window-${scheme}.png`) });
	} finally {
		await browser.close();
	}
}
