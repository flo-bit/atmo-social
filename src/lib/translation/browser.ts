/**
 * The browser's own translator and language detector (Chrome and Edge on desktop, Chrome on
 * Android): models on the device, nothing sent anywhere. Elsewhere Google Translate opens in a
 * new tab instead.
 *
 * A translator whose model still has to be downloaded can only be created right after a click
 * or key press (transient activation), so `translator` is called straight from the handler.
 */
import type { Detected } from './offer.js';

type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';
type Model = { destroy(): void };
type TranslatorApi = {
	create(options: {
		sourceLanguage: string;
		targetLanguage: string;
	}): Promise<Model & { translate(text: string): Promise<string> }>;
};
type DetectorApi = {
	availability(): Promise<Availability>;
	create(): Promise<Model & { detect(text: string): Promise<Detected> }>;
};

const api = <T>(name: string) => (globalThis as Record<string, unknown>)[name] as T | undefined;

/** Whether this browser can translate on the device (some pairs may still be missing). */
export const canTranslate = () => !!api<TranslatorApi>('Translator');

export type Translate = (text: string) => Promise<string>;
const translators = new Map<string, Promise<Translate>>();

/** A translator for one pair, kept for the session; a failed one is tried again next time. */
export function translator(from: string, to: string): Promise<Translate> {
	const key = `${from} ${to}`;
	let made = translators.get(key);
	if (!made) {
		const Translator = api<TranslatorApi>('Translator');
		made = Translator
			? Translator.create({ sourceLanguage: from, targetLanguage: to }).then(
					(model) => (text: string) => model.translate(text)
				)
			: Promise.reject(new Error('No translator'));
		translators.set(key, made);
		made.catch(() => translators.delete(key));
	}
	return made;
}

let detector: Promise<((text: string) => Promise<Detected>) | undefined> | undefined;

/**
 * The language detector, only when its model is already on the device: creating one that
 * needs a download takes a click, and a post's language is wanted before any.
 */
export function languageDetector() {
	detector ??= (async () => {
		const LanguageDetector = api<DetectorApi>('LanguageDetector');
		if (!LanguageDetector || (await LanguageDetector.availability()) !== 'available') return;
		const model = await LanguageDetector.create();
		return (text: string) => model.detect(text);
	})().catch(() => undefined);
	return detector;
}

export const googleTranslate = (text: string, to: string) =>
	`https://translate.google.com/?sl=auto&tl=${encodeURIComponent(to)}&text=${encodeURIComponent(text)}`;

/** Forget everything; for tests. */
export function resetBrowserTranslation() {
	translators.clear();
	detector = undefined;
}
