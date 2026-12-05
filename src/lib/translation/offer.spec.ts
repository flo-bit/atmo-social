import { describe, expect, it } from 'vitest';
import { base, detectedLanguage, needsDetection, postLanguage, readerLanguages } from './offer.js';

describe('readerLanguages', () => {
	it('takes the browser’s languages and the reader’s post languages, by language', () => {
		expect(readerLanguages(['en-US', 'en', 'de-AT'], ['fr', 'de'])).toEqual(['en', 'de', 'fr']);
		expect(base('nb-NO')).toBe('no');
	});
});

describe('postLanguage', () => {
	const reader = ['en', 'de'];
	it('offers a post marked with one language the reader does not read', () => {
		expect(postLanguage(['ja'], 'こんにちは', reader)).toBe('ja');
		expect(postLanguage(['pt-BR'], 'Olá', reader)).toBe('pt');
	});
	it('offers nothing for a post in the reader’s language, whatever the detector says', () => {
		expect(postLanguage(['en-GB'], 'Hello there', reader)).toBeNull();
		expect(postLanguage(['de'], 'Hallo', reader, 'fr')).toBeNull();
	});
	it('offers nothing for a post without words', () => {
		expect(postLanguage(['ja'], '🎉 https://example.com @bob.test #tag', reader)).toBeNull();
	});
	it('goes by the detector when the record names no language or several', () => {
		expect(postLanguage(undefined, 'Bonjour à tous', reader, 'fr')).toBe('fr');
		expect(postLanguage([], 'Good morning', reader, 'en')).toBeNull();
		expect(postLanguage(['en', 'ja'], 'こんにちは', reader, 'ja')).toBe('ja');
	});
	it('does not know without langs or detection, and assumes a mixed post is readable', () => {
		expect(postLanguage(undefined, 'Bonjour', reader)).toBeUndefined();
		expect(postLanguage([], 'Bonjour', reader, null)).toBeUndefined();
		expect(postLanguage(['en', 'ja'], 'Hi こんにちは', reader)).toBeNull();
		expect(postLanguage(['ja', 'ko'], 'こんにちは', reader)).toBe('ja');
	});
});

describe('detection', () => {
	it('is needed unless the record names exactly one language', () => {
		expect(needsDetection(['en'])).toBe(false);
		expect(needsDetection(['en-US', 'en'])).toBe(false);
		expect(needsDetection(undefined)).toBe(true);
		expect(needsDetection(['en', 'fr'])).toBe(true);
	});
	it('counts only a confident answer', () => {
		expect(detectedLanguage([{ detectedLanguage: 'fr-CA', confidence: 0.9 }])).toBe('fr');
		expect(detectedLanguage([{ detectedLanguage: 'fr', confidence: 0.4 }])).toBeNull();
		expect(detectedLanguage([{ detectedLanguage: 'und', confidence: 0.99 }])).toBeNull();
		expect(detectedLanguage([])).toBeNull();
	});
});
