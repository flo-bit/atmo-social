import { SvelteMap } from 'svelte/reactivity';
import { withoutEmbedLink } from '#lib/post-text.js';
import { settings } from '#lib/state/ui.svelte.js';
import { canTranslate, languageDetector, translator } from './browser.js';
import {
	base,
	detectable,
	detectedLanguage,
	needsDetection,
	postLanguage,
	readerLanguages
} from './offer.js';
import { translateRichText, type RichText } from './rich.js';

/** A post as far as translating it goes: a feed's post view or a quoted record. */
export type Source = { uri: string; cid: string; langs?: unknown; text: RichText };

export type Translation = {
	from: string;
	status: 'working' | 'done' | 'failed';
	result?: RichText;
	/** The translation is shown, not the original. */
	shown: boolean;
};

// By post URI, CID and target language, for the session: scrolling back or switching between
// the two shows what was already translated.
const translations = new SvelteMap<string, Translation>();
// By post URI and CID: the detected language, null if the detector could not tell, undefined
// if there is no detector.
const detections = new SvelteMap<string, string | null | undefined>();

export const targetLanguage = () =>
	typeof navigator === 'undefined' ? 'en' : base(navigator.language || 'en');
const reader = () =>
	readerLanguages(typeof navigator === 'undefined' ? [] : navigator.languages, settings.languages);
const postKey = (post: Source) => `${post.uri} ${post.cid}`;
const key = (post: Source) => `${postKey(post)} ${targetLanguage()}`;

/** The language to offer a translation from: null for none, undefined when it is not known. */
export function offer(post: Source): string | null | undefined {
	const langs = post.langs;
	const detected = needsDetection(langs) ? detections.get(postKey(post)) : undefined;
	return postLanguage(langs, post.text.text, reader(), detected);
}

/** Ask the detector about a post whose record does not name one language. */
export function detect(post: Source) {
	const id = postKey(post);
	if (!needsDetection(post.langs) || detections.has(id)) return;
	detections.set(id, undefined);
	const text = detectable(post.text.text);
	if (!text) return;
	void languageDetector()
		.then(async (detector) => (detector ? detectedLanguage(await detector(text)) : undefined))
		.catch(() => null)
		.then((language) => detections.set(id, language));
}

export const translation = (post: Source) => translations.get(key(post));

/**
 * Show the post in the reader's language: translate it, or show the translation made before.
 * Call it from the click itself: a model that still has to be downloaded needs one.
 */
export function translate(post: Source, from: string) {
	const id = key(post);
	const known = translations.get(id);
	if (known && known.status !== 'failed') return update(id, { shown: true });
	if (!canTranslate()) return;
	translations.set(id, { from, status: 'working', shown: true });
	translator(from, targetLanguage())
		.then((run) => translateRichText(post.text.text, post.text.facets, run))
		.then((result) => update(id, { status: 'done', result }))
		.catch(() => update(id, { status: 'failed' }));
}

export function showOriginal(post: Source) {
	update(key(post), { shown: false });
}

// The map tracks its entries, not what is inside them, so a change replaces the entry.
function update(id: string, patch: Partial<Translation>) {
	const known = translations.get(id);
	if (known) translations.set(id, { ...known, ...patch });
}

/** Forget everything; for tests. */
export function resetTranslations() {
	translations.clear();
	detections.clear();
}

/** What a post says as it is shown, without a closing link to its embed. */
export function sourceOf(uri: string, cid: string, record: unknown, embed: unknown): Source {
	const value = (record ?? {}) as { text?: string; facets?: unknown; langs?: unknown };
	return { uri, cid, langs: value.langs, text: withoutEmbedLink(value.text, value.facets, embed) };
}

/** The text to show: the translation while it is shown, otherwise the original. */
export function shownText(post: Source): RichText {
	const known = translation(post);
	return known?.shown && known.result ? known.result : post.text;
}
