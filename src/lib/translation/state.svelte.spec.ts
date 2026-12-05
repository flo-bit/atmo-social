import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { resetBrowserTranslation } from './browser.js';

vi.mock('#lib/state/ui.svelte.js', () => ({ settings: { languages: [] } }));
import {
	detect,
	offer,
	resetTranslations,
	showOriginal,
	shownText,
	translate,
	translation,
	type Source
} from './state.svelte.js';

const post = (langs: unknown, text: string, cid = 'c1'): Source => ({
	uri: 'at://did:plc:a/app.bsky.feed.post/1',
	cid,
	langs,
	text: { text, facets: [] }
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function browser({ detector = 'available', detected = 'fr' } = {}) {
	const translate = vi.fn(async (text: string) => `[en] ${text}`);
	const create = vi.fn(async () => ({ translate, destroy() {} }));
	vi.stubGlobal('navigator', { language: 'en-US', languages: ['en-US', 'de'] });
	vi.stubGlobal('Translator', { create, availability: async () => 'available' });
	vi.stubGlobal('LanguageDetector', {
		availability: async () => detector,
		create: async () => ({
			detect: async () => [{ detectedLanguage: detected, confidence: 0.95 }],
			destroy() {}
		})
	});
	return { create, translate };
}

beforeEach(() => {
	resetTranslations();
	resetBrowserTranslation();
});
afterEach(() => vi.unstubAllGlobals());

describe('offering a translation', () => {
	it('offers it for a post in a language the reader does not read', () => {
		browser();
		expect(offer(post(['ja'], 'こんにちは'))).toBe('ja');
		expect(offer(post(['de'], 'Hallo'))).toBeNull();
	});

	it('asks the detector when the record names no language', async () => {
		browser({ detected: 'fr' });
		const source = post(undefined, 'Bonjour à tous');
		expect(offer(source)).toBeUndefined();
		detect(source);
		await settle();
		await settle();
		expect(offer(source)).toBe('fr');
	});

	it('does not download a detector to decide', async () => {
		browser({ detector: 'downloadable' });
		const source = post(undefined, 'Bonjour à tous');
		detect(source);
		await settle();
		await settle();
		expect(offer(source)).toBeUndefined();
	});
});

describe('translating', () => {
	it('shows the translation, the original again, and caches by post, CID and language', async () => {
		const { create, translate: run } = browser();
		const source = post(['ja'], 'こんにちは');
		translate(source, 'ja');
		expect(translation(source)?.status).toBe('working');
		expect(shownText(source).text).toBe('こんにちは');
		await settle();
		flushSync();
		expect(shownText(source).text).toBe('[en] こんにちは');
		expect(create).toHaveBeenCalledWith({ sourceLanguage: 'ja', targetLanguage: 'en' });

		showOriginal(source);
		expect(shownText(source).text).toBe('こんにちは');
		translate(source, 'ja');
		expect(shownText(source).text).toBe('[en] こんにちは');
		expect(run).toHaveBeenCalledTimes(1);

		// An edited post is a new one.
		const edited = post(['ja'], 'こんばんは', 'c2');
		expect(translation(edited)).toBeUndefined();
		translate(edited, 'ja');
		await settle();
		expect(run).toHaveBeenCalledTimes(2);
		expect(create).toHaveBeenCalledTimes(1);
	});

	it('updates what is derived from it', async () => {
		browser();
		const source = post(['ja'], 'こんにちは');
		const seen: string[] = [];
		const stop = $effect.root(() => {
			const status = $derived(translation(source)?.status ?? 'none');
			$effect(() => void seen.push(status));
		});
		flushSync();
		translate(source, 'ja');
		flushSync();
		await settle();
		flushSync();
		showOriginal(source);
		flushSync();
		stop();
		expect(seen).toEqual(['none', 'working', 'done']);
		expect(translation(source)?.shown).toBe(false);
	});

	it('marks a failure, and tries again on the next attempt', async () => {
		const { create } = browser();
		create.mockRejectedValueOnce(new DOMException('No', 'NotSupportedError'));
		const source = post(['ja'], 'こんにちは');
		translate(source, 'ja');
		await settle();
		expect(translation(source)?.status).toBe('failed');
		expect(shownText(source).text).toBe('こんにちは');
		translate(source, 'ja');
		await settle();
		await settle();
		expect(translation(source)?.status).toBe('done');
	});

	it('does nothing in a browser without a translator', () => {
		vi.stubGlobal('navigator', { language: 'en', languages: ['en'] });
		const source = post(['ja'], 'こんにちは');
		expect(offer(source)).toBe('ja');
		translate(source, 'ja');
		expect(translation(source)).toBeUndefined();
	});
});
