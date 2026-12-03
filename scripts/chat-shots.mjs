// Screenshots of chat against the pretend service in chat-fixture.mjs:
// `node scripts/chat-shots.mjs <directory>`, with pnpm dev running (BASE_URL overrides :5173).
import { mkdirSync } from 'node:fs';
import { ada, ben, dan, me, openChat, world } from './chat-fixture.mjs';

const out = process.argv[2] ?? '/tmp/atmo-chat-shots';
mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (const mobile of [false, true])
	for (const scheme of ['light', 'dark']) {
		const chat = world();
		const last = chat.messages.get('trip').at(-1);
		chat.react('trip', last.id, ada, '👍');
		chat.react('trip', last.id, ben, '👍');
		chat.react('trip', last.id, me, '😂');
		chat.addMember('trip', ada, dan);
		chat.say(
			'trip',
			dan,
			'Hello all! Is this the list? https://example.com/packing-list-for-the-lake'
		);
		chat.say('trip', me, 'It is.', { replyTo: { ...chat.messages.get('trip').at(-1) } });
		chat.log.length = 0;
		const app = await openChat(chat, { mobile, scheme });
		const shot = async (name) => {
			await wait(350);
			await app.page.screenshot({
				path: `${out}/${name}-${mobile ? 'phone' : 'desktop'}-${scheme}.png`
			});
		};
		await app.list();
		await shot('list');
		await app.convo('trip');
		await shot('group');
		if (!mobile) {
			const bubble = app.page.locator('[data-message]').filter({ hasText: 'Who has the tent?' });
			await bubble.hover();
			await bubble.getByRole('button', { name: 'React', exact: true }).click();
		} else {
			const box = await app.page.getByText('Who has the tent?').boundingBox();
			await app.page.evaluate(
				([x, y]) => {
					const el = document.elementFromPoint(x, y);
					el.dispatchEvent(
						new PointerEvent('pointerdown', {
							bubbles: true,
							pointerType: 'touch',
							clientX: x,
							clientY: y
						})
					);
				},
				[box.x + 10, box.y + 10]
			);
			await wait(600);
		}
		await shot('reactions');
		await app.page.keyboard.press('Escape');
		await app.page.getByRole('button', { name: 'Members', exact: true }).click();
		await app.page.getByRole('dialog').getByText('@cleo.test').waitFor();
		await shot('members');
		await app.page.keyboard.press('Escape');
		await app.page.goBack();
		await app.convo('ada');
		await app.page.evaluate(() => scrollTo({ top: 0 }));
		await shot('direct');
		await app.browser.close();
	}
console.log(out);
