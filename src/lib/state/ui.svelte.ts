import type { AppBskyFeedDefs } from '@atcute/bluesky';
import type { Photo } from '@atmo-dev/kit';
import { session } from './session.svelte.js';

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

/** Mobile navigation drawer. */
export const drawer = $state({ open: false });

export type Theme = { mode: 'system' | 'light' | 'dark'; accent: string; base: string };
const THEME_KEY = 'atmo-social:theme';
const defaults: Theme = { mode: 'system', accent: 'blue', base: 'zinc' };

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
	classes.remove(theme.accent, theme.base, 'light', 'dark');
	Object.assign(theme, patch);
	classes.add(theme.accent, theme.base);
	if (theme.mode !== 'system') classes.add(theme.mode);
	localStorage.setItem(THEME_KEY, JSON.stringify(theme));
}

/** Small device-local settings that are not part of the account's synced preferences. */
export type LocalSettings = { autoplay: boolean; requireAlt: boolean; languages: string[] };
const SETTINGS_KEY = 'atmo-social:settings';
const settingDefaults: LocalSettings = { autoplay: true, requireAlt: false, languages: [] };
function readSettings(): LocalSettings {
	try {
		return { ...settingDefaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') };
	} catch {
		return settingDefaults;
	}
}
export const settings = $state<LocalSettings>(
	typeof localStorage === 'undefined' ? settingDefaults : readSettings()
);
export function saveSettings(patch: Partial<LocalSettings>) {
	Object.assign(settings, patch);
	localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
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
