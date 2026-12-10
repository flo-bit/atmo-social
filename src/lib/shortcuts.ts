import { tick } from 'svelte';
import { goto } from '$app/navigation';
import { session } from './state/session.svelte.js';
import { compose, shortcuts } from './state/ui.svelte.js';
import { pastedHref } from './util/uri.js';

/** The shortcuts worth listing, in groups: anywhere, on the post in focus, on a video. */
export const SHORTCUTS: { keys: string[]; label: string }[][] = [
	[
		{ keys: ['N'], label: 'New post' },
		{ keys: ['/'], label: 'Search' },
		{ keys: ['J', 'K'], label: 'Next and previous post' },
		{ keys: ['?'], label: 'This list' }
	],
	[
		{ keys: ['Enter'], label: 'Open' },
		{ keys: ['L'], label: 'Like' },
		{ keys: ['R'], label: 'Reply' },
		{ keys: ['T'], label: 'Repost' },
		{ keys: ['Q'], label: 'Quote' },
		{ keys: ['B'], label: 'Save' }
	],
	[
		{ keys: ['Space', 'K'], label: 'Play or pause' },
		{ keys: ['M'], label: 'Mute' },
		{ keys: ['F'], label: 'Full screen' },
		{ keys: ['←', '→'], label: 'Back or forward 5 seconds' }
	]
];

const ACTIONS: Record<string, string> = {
	l: 'like',
	r: 'reply',
	t: 'repost',
	q: 'quote',
	b: 'save'
};
const POST = 'article[data-post-uri], article[data-feed-row]';
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable=false])';

/**
 * Pasting a DID, an `at://` URI or a link to another client outside a text field opens it here.
 */
export function pasteToOpen() {
	const paste = (event: ClipboardEvent) => {
		if (event.defaultPrevented) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest(TYPING) || document.activeElement?.closest(TYPING)) return;
		const href = pastedHref(event.clipboardData?.getData('text/plain') ?? '', location.origin);
		if (!href) return;
		event.preventDefault();
		void goto(href);
	};
	document.addEventListener('paste', paste);
	return () => document.removeEventListener('paste', paste);
}

/** Posts on the screen in front; a kept Home under another page is hidden and has no box. */
const postsShown = () =>
	[...document.querySelectorAll<HTMLElement>(POST)].filter((post) => post.offsetParent !== null);

/** Where the sticky bars at the top end; a post moved to rests just below. */
function coveredAbove() {
	let bottom = 0;
	for (const bar of document.querySelectorAll<HTMLElement>('[data-page-header], [data-top-bar]')) {
		const box = bar.getBoundingClientRect();
		if (box.height && box.top <= 1 && box.bottom > bottom) bottom = box.bottom;
	}
	return bottom;
}

function step(direction: 1 | -1) {
	const posts = postsShown();
	if (!posts.length) return;
	const top = coveredAbove();
	const at = posts.findIndex((post) => post.contains(document.activeElement));
	const next =
		at < 0
			? // Nothing chosen yet: the post at the top of the screen, whichever key.
				Math.max(
					0,
					posts.findIndex((post) => post.getBoundingClientRect().bottom > top + 1)
				)
			: Math.min(posts.length - 1, Math.max(0, at + direction));
	const post = posts[next];
	if (!post.hasAttribute('tabindex')) post.tabIndex = -1;
	post.focus({ preventScroll: true });
	scrollTo({ top: scrollY + post.getBoundingClientRect().top - top - 8 });
}

async function search() {
	if (location.pathname !== '/search') await goto('/search');
	await tick();
	document.querySelector<HTMLInputElement>('main form[role=search] input[role=combobox]')?.focus();
}

/**
 * Keyboard shortcuts for the whole app. Not while typing, with a modifier held, with a
 * dialog or menu open, or when whatever has focus already used the key (a video's K).
 */
export function keyboardShortcuts() {
	const keydown = (event: KeyboardEvent) => {
		if (event.defaultPrevented || event.isComposing) return;
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest(TYPING)) return;
		// Nothing opens under a native modal <dialog> in the top layer, such as a mini-app over
		// the page. Kit's own modals are not <dialog>s and are not covered by this.
		if (document.querySelector('dialog:modal')) return;
		if (event.key === '?') {
			if (event.repeat) return;
			event.preventDefault();
			return void (shortcuts.open = !shortcuts.open);
		}
		if (document.querySelector('[role=dialog], [role=menu]')) return;
		const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
		if (key === 'j' || key === 'k') {
			event.preventDefault();
			return step(key === 'j' ? 1 : -1);
		}
		if (event.repeat) return;
		if (key === 'n' && session.signedIn) {
			event.preventDefault();
			return compose();
		}
		if (key === '/') {
			event.preventDefault();
			return void search();
		}
		const post = target?.closest<HTMLElement>(POST);
		if (!post) return;
		if (key === 'Enter') {
			// Feed rows open themselves; a reply in a thread opens through its own link.
			if (
				target !== post ||
				post.hasAttribute('data-prefetch') ||
				post.hasAttribute('data-feed-row')
			)
				return;
			const link = post.querySelector<HTMLAnchorElement>(':scope > div time')?.closest('a');
			if (link) void goto(link.getAttribute('href')!);
			return;
		}
		const action = ACTIONS[key];
		// The post's own row, not that of a post nested inside it.
		const row =
			action &&
			[...post.querySelectorAll<HTMLElement>('[data-post-actions]')].find(
				(each) => each.closest(POST) === post
			);
		if (!row) return;
		event.preventDefault();
		row.dispatchEvent(new CustomEvent('postaction', { detail: action }));
	};
	document.addEventListener('keydown', keydown);
	return () => document.removeEventListener('keydown', keydown);
}
