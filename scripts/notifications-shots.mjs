// Screenshots of the notifications screens with the fixture account: `node
// scripts/notifications-shots.mjs <directory> [prefix]`, against pnpm dev.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { open } from './fixtures/notifications.mjs';

const [dir = 'shots', prefix = 'after'] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });

for (const mobile of [false, true])
	for (const scheme of ['light', 'dark']) {
		const { browser, page, state } = await open({ mobile, scheme });
		const shot = async (name) => {
			await page.waitForTimeout(400);
			await page.screenshot({
				path: join(dir, `${prefix}-${name}-${mobile ? 'phone' : 'desktop'}-${scheme}.png`)
			});
		};
		try {
			await page.locator('a[href="/notifications"]').first().click();
			await page.getByRole('tab', { name: 'All' }).waitFor();
			await page.waitForTimeout(800);
			await shot('all');
			if (prefix !== 'before') {
				await page.evaluate(() => scrollTo(0, 900));
				await shot('all-further');
				await page.evaluate(() => scrollTo(0, 0));
				const more = page.getByRole('button', { name: /Show all/ }).first();
				if (await more.count()) {
					await more.click();
					await shot('all-expanded');
				}
			}
			await page.getByRole('tab', { name: 'Mentions' }).click();
			await page.waitForTimeout(600);
			await shot('mentions');
			if (prefix !== 'before') {
				for (const [name, file] of [
					['Follows', 'follows'],
					['Post alerts', 'alerts']
				]) {
					await page.getByRole('tab', { name }).click();
					await page.waitForTimeout(600);
					await shot(file);
				}
				// Something arrives while the reader is part way down the full list.
				await page.getByRole('tab', { name: 'All' }).click();
				await page.waitForTimeout(600);
				await page.evaluate(() => scrollTo(0, 700));
				state.list.unshift({
					...state.list[2],
					uri: 'at://did:plc:p2/app.bsky.feed.post/reply-new',
					isRead: false,
					indexedAt: new Date().toISOString()
				});
				await page.evaluate(() => window.poll());
				await page.getByRole('button', { name: 'New notifications' }).waitFor();
				await shot('new-offered');
				await page.getByRole('link', { name: 'Notification settings' }).click();
				await page.getByText('Likes', { exact: true }).waitFor();
				await shot('settings');
				await page.getByRole('link', { name: /Accounts with post alerts/ }).click();
				await page.getByText('Dana Okafor').waitFor();
				await shot('post-alerts');
			}
		} finally {
			await browser.close();
		}
	}
