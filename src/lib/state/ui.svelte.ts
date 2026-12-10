import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { accentColors, baseColors, type Photo } from '@atmo-dev/kit';
import { untrack } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { session } from './session.svelte.js';
import { migrateSettings } from './settings-migrate.js';
import type { ParallaxMode } from '../parallax/pick.js';

type PostView = AppBskyFeedDefs.PostView;

export const composer = $state<{
	open: boolean;
	replyTo?: PostView;
	quote?: PostView;
	text: string;
	/** Called with the new post's URI after publishing. */
	onpost?: (uri: string) => void;
	/** Files to attach on opening, e.g. dropped onto the page. */
	files?: File[];
}>({ open: false, text: '' });

export function compose(
	options: {
		replyTo?: PostView;
		quote?: PostView;
		text?: string;
		onpost?: (uri: string) => void;
		files?: File[];
	} = {}
) {
	if (!session.require()) return;
	composer.replyTo = options.replyTo;
	composer.quote = options.quote;
	composer.text = options.text ?? '';
	composer.onpost = options.onpost;
	composer.files = options.files;
	composer.open = true;
}

/** The post with a reply being written under it, by the key of the actions row that shows it. */
export const inlineReply = $state<{ key: string | null }>({ key: null });
/**
 * Reply to a post: under the post itself where there is room, in the composer dialog on a
 * small screen, where the dialog follows the on-screen keyboard.
 */
export function startReply(key: string, post: PostView, onpost?: (uri: string) => void) {
	if (!session.require() || post.viewer?.replyDisabled) return;
	if (matchMedia('(width < 40rem)').matches) compose({ replyTo: post, onpost });
	else inlineReply.key = key;
}
/** The key a post's main reply field goes by, for controls outside its actions row. */
export const anchorReplyKey = (uri: string) => `anchor:${uri}`;

/** The list of keyboard shortcuts. */
export const shortcuts = $state({ open: false });

export const lightbox = $state<{ open: boolean; photos: Photo[]; index: number }>({
	open: false,
	photos: [],
	index: 0
});
export function showPhotos(photos: Photo[], index = 0) {
	lightbox.photos = photos;
	lightbox.index = index;
	lightbox.open = true;
}

/** Set while a screen opens at a position it was left at, which needs all of its list at once. */
export const resume = { pending: false };

/** Mobile navigation drawer. */
export const drawer = $state({ open: false });

/** Back buttons on screen. A page that has one goes back on a swipe; the others open the menu. */
export const backs = $state({ count: 0 });
/** Say that this page has a way back, until the returned function is called. */
export function offerBack() {
	// Called from effects, which must not come to depend on the count they change.
	untrack(() => backs.count++);
	return () => void untrack(() => backs.count--);
}

/** What pulling the page down refreshes: whatever on screen has said it can be. */
export const refreshers = new SvelteSet<() => unknown>();
/** Take part in pull to refresh until the returned function is called. */
export function onPullRefresh(refresh: () => unknown) {
	refreshers.add(refresh);
	return () => void refreshers.delete(refresh);
}
export const pullRefresh = () => Promise.allSettled([...refreshers].map((refresh) => refresh()));

const HOME_TAB = 'atmo-social:home-tab';
/** The feed shown on the home screen; kept here so other screens can choose it. */
export const home = $state({
	tab: typeof localStorage === 'undefined' ? '' : (localStorage.getItem(HOME_TAB) ?? '')
});
export function showHomeTab(tab: string) {
	home.tab = tab;
	if (tab) localStorage.setItem(HOME_TAB, tab);
}

/** The top bar, and on mobile the bottom bar and compose button, step aside while reading down a page. */
export const chrome = $state({ hidden: false, topHidden: false });
/** Only the feed and threads give up their top bar; elsewhere it stays in view. */
export const topBarHides = (path: string) =>
	path === '/' || /^\/profile\/[^/]+\/post\/[^/]+\/?$/.test(path);
const setChromeHidden = (hidden: boolean) => {
	chrome.hidden = hidden;
	chrome.topHidden = hidden && topBarHides(location.pathname);
};

/** How far down the page the bars stay put: hidden there, the top bar would leave a gap. */
const TOP = 56;
/**
 * At the top of a page the bars are always shown. The page can get there without the reader
 * scrolling (choosing Home again, switching feeds, a restored position), which is otherwise
 * not taken as a reason to change them.
 */
export function showChromeAtTop() {
	if (scrollY < TOP && (chrome.hidden || chrome.topHidden)) setChromeHidden(false);
}

let settle = 0;
let moved = false;
/** Whether the reader has touched the page since it last moved by itself. */
let handled = false;
/** A navigation moves the page by itself; that is not the reader scrolling. */
export const chromeNavigated = () => {
	settle = performance.now() + 250;
	moved = true;
	handled = false;
};

/** Hide the chrome after scrolling down a little and bring it back on scrolling up. */
export function hideChromeOnScroll() {
	const DISTANCE = 24;
	// Rubber-band overscroll at either end is not a change of direction.
	const position = () =>
		Math.max(0, Math.min(scrollY, document.documentElement.scrollHeight - innerHeight));
	let last = position();
	// Where the current run in one direction started.
	let turn = last;
	let height = document.documentElement.scrollHeight;
	// Scroll reports in the current run downwards.
	let steps = 0;
	const scroll = () => {
		const y = position();
		// Content that changes size above the reader carries the page along with it, e.g.
		// pictures arriving in rows scrolled back to. That is not a finger.
		const grown = document.documentElement.scrollHeight - height;
		height += grown;
		const shifted = grown !== 0 && Math.abs(y - last - grown) <= DISTANCE;
		// After a back swipe iOS can report the restored position long after the navigation,
		// so time alone does not tell: neither does the first report nor a jump of more than
		// a screen come from a finger.
		const jumped = moved || Math.abs(y - last) > innerHeight;
		moved = false;
		if (jumped || shifted || performance.now() < settle) {
			steps = 0;
			showChromeAtTop();
			return void (last = turn = y);
		}
		if (y > last !== last > turn) {
			turn = last;
			steps = 0;
		}
		if (y > last) steps++;
		last = y;
		if (y < TOP || turn - y > DISTANCE) setChromeHidden(false);
		// Only a reader hides the bars: the page moving on its own arrives without a touch,
		// or as a single step.
		else if (handled && steps > 1 && y - turn > DISTANCE) setChromeHidden(true);
	};
	const input = () => (handled = true);
	// An app that is opened again starts with its bars, however it was left.
	const resume = () => {
		if (document.visibilityState !== 'visible') return;
		handled = false;
		steps = 0;
		last = turn = position();
		setChromeHidden(false);
	};
	// A page opened with the chrome hidden may have nothing to scroll; pulling down at the
	// top still brings it back.
	const wheel = (event: WheelEvent) => {
		handled = true;
		if (event.deltaY < 0 && position() < TOP) setChromeHidden(false);
	};
	let touch = 0;
	const start = (event: TouchEvent) => {
		handled = true;
		touch = event.touches[0].clientY;
	};
	const move = (event: TouchEvent) => {
		if (event.touches[0].clientY - touch > DISTANCE && position() < TOP) setChromeHidden(false);
	};
	addEventListener('scroll', scroll, { passive: true });
	addEventListener('wheel', wheel, { passive: true });
	addEventListener('touchstart', start, { passive: true });
	addEventListener('touchmove', move, { passive: true });
	addEventListener('keydown', input, { passive: true });
	addEventListener('pointerdown', input, { passive: true });
	addEventListener('pageshow', resume);
	document.addEventListener('visibilitychange', resume);
	return () => {
		removeEventListener('keydown', input);
		removeEventListener('pointerdown', input);
		removeEventListener('pageshow', resume);
		document.removeEventListener('visibilitychange', resume);
		removeEventListener('scroll', scroll);
		removeEventListener('wheel', wheel);
		removeEventListener('touchstart', start);
		removeEventListener('touchmove', move);
		setChromeHidden(false);
	};
}

export type Theme = {
	mode: 'system' | 'light' | 'dark';
	darkTheme: 'dim' | 'dark';
	accent: string;
	base: string;
};
const THEME_KEY = 'atmo-social:theme';
const defaults: Theme = { mode: 'system', darkTheme: 'dark', accent: 'blue', base: 'zinc' };

function readTheme(): Theme {
	try {
		return { ...defaults, ...JSON.parse(localStorage.getItem(THEME_KEY) ?? '{}') };
	} catch {
		return defaults;
	}
}
export const theme = $state<Theme>(typeof localStorage === 'undefined' ? defaults : readTheme());

export function setTheme(patch: Partial<Theme>) {
	const classes = document.documentElement.classList;
	classes.remove(theme.accent, theme.base, 'light', 'dark', 'dark-black');
	Object.assign(theme, patch);
	classes.add(theme.accent, theme.base);
	if (theme.mode !== 'system') classes.add(theme.mode);
	classes.toggle('dark-black', theme.darkTheme === 'dark');
	localStorage.setItem(THEME_KEY, JSON.stringify(theme));
}

/** Put the chosen colors back after something else, such as an event page, replaced them. */
export function restoreTheme() {
	const classes = document.documentElement.classList;
	classes.remove(...accentColors, ...baseColors, 'sand', 'sage', 'light', 'dark', 'dark-black');
	classes.add(theme.accent, theme.base);
	if (theme.mode !== 'system') classes.add(theme.mode);
	classes.toggle('dark-black', theme.darkTheme === 'dark');
}

/** Small device-local settings that are not part of the account's synced preferences. */
export type LocalSettings = {
	autoplay: boolean;
	requireAlt: boolean;
	languages: string[];
	/** With a mouse: the sidebar shows only near the left edge, post actions only on the post under the pointer. */
	minimalUi: boolean;
	/** No lines between posts or along the sides of the column. */
	hidePostLines: boolean;
	/** Show informational moderation labels on posts. */
	showLabels: boolean;
	/** Replies nested under the post they answer, or one conversation after another. Each thread can differ. */
	threadView: 'tree' | 'linear';
	/** Apps (see lib/apps) switched off; the others have a place in the navigation and on profiles. */
	appsOff: string[];
	/** Mix Atmosphere items (blogs, events, photo galleries, live streams) into For You. */
	atmosphereInForYou: boolean;
	/**
	 * 3D photos (src/lib/parallax): off, a button on each photo, or by themselves as they come
	 * into view. Off until chosen: the first one downloads about 25 MB.
	 */
	parallax: ParallaxMode;
	/** The reader's rpg.actor character walks along the bottom of the window. */
	rpgActor: boolean;
	/** On a profile with a character of its own, that one joins in. */
	rpgVisitor: boolean;
};
const SETTINGS_KEY = 'atmo-social:settings';
const settingDefaults: LocalSettings = {
	autoplay: true,
	requireAlt: false,
	languages: [],
	minimalUi: false,
	hidePostLines: false,
	showLabels: false,
	threadView: 'tree',
	appsOff: [],
	atmosphereInForYou: true,
	parallax: 'off',
	rpgActor: true,
	rpgVisitor: true
};
function readSettings(): LocalSettings {
	try {
		const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
		return { ...settingDefaults, ...migrateSettings(stored) };
	} catch {
		return settingDefaults;
	}
}
export const settings = $state<LocalSettings>(
	typeof localStorage === 'undefined' ? settingDefaults : readSettings()
);
// Settings saved in another tab are taken over here, so a later save does not undo them.
if (typeof window !== 'undefined')
	addEventListener('storage', (event) => {
		if (event.key === SETTINGS_KEY) Object.assign(settings, readSettings());
	});
export function saveSettings(patch: Partial<LocalSettings>) {
	Object.assign(settings, patch);
	localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export type ThreadView = LocalSettings['threadView'];
const THREAD_VIEWS = 'atmo-social:thread-views';
function readThreadViews(): [string, ThreadView][] {
	try {
		return Object.entries(JSON.parse(localStorage.getItem(THREAD_VIEWS) ?? '{}'));
	} catch {
		return [];
	}
}
/** Threads shown differently from the setting, by the post that starts them. */
export const threadViews = new SvelteMap<string, ThreadView>(
	typeof localStorage === 'undefined' ? [] : readThreadViews()
);
export function setThreadView(thread: string, view: ThreadView) {
	threadViews.delete(thread);
	if (view !== settings.threadView) threadViews.set(thread, view);
	// The most recent choices are enough to remember.
	for (const key of threadViews.keys()) {
		if (threadViews.size <= 200) break;
		threadViews.delete(key);
	}
	localStorage.setItem(THREAD_VIEWS, JSON.stringify(Object.fromEntries(threadViews)));
}

/** Subject of the report dialog: a record (post, list, feed…) or an account. */
export type ReportSubject =
	| { $type: 'com.atproto.repo.strongRef'; uri: string; cid: string }
	| { $type: 'com.atproto.admin.defs#repoRef'; did: string };
export const report = $state<{ open: boolean; subject: ReportSubject | null; url: string }>({
	open: false,
	subject: null,
	url: ''
});
export function openReport(subject: ReportSubject, path: string) {
	if (!session.require()) return;
	report.subject = subject;
	report.url = new URL(path, location.origin).toString();
	report.open = true;
}
