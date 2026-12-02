import { describe, expect, it } from 'vitest';
import { appsWithRecords, isAppOn, switchApp } from './enabled.js';
import type { AtmoApp } from './types.js';

const app = (id: string, collections?: string[]): AtmoApp => ({
	id,
	label: id,
	icon: [],
	...(collections
		? { profile: { collections, sections: [], load: () => Promise.reject(new Error()) } }
		: {})
});

describe('apps switched on and off', () => {
	it('are on unless switched off', () => {
		expect(isAppOn([], app('events'))).toBe(true);
		expect(isAppOn(['events'], app('events'))).toBe(false);
		expect(isAppOn(['grain'], app('events'))).toBe(true);
	});

	it('switch off once and back on', () => {
		expect(switchApp([], 'events', false)).toEqual(['events']);
		expect(switchApp(['events'], 'events', false)).toEqual(['events']);
		expect(switchApp(['events', 'grain'], 'events', true)).toEqual(['grain']);
		expect(switchApp([], 'events', true)).toEqual([]);
	});
});

describe('appsWithRecords', () => {
	const events = app('events', ['community.lexicon.calendar.event']);
	const grain = app('grain', ['social.grain.gallery', 'social.grain.photo']);
	const tangled = app('tangled');

	it('keeps only apps with records in the account', () => {
		expect(appsWithRecords([events, grain, tangled], ['social.grain.photo'])).toEqual([grain]);
		expect(appsWithRecords([events, grain], ['app.bsky.feed.post'])).toEqual([]);
	});

	it('is empty until the collections are known', () => {
		expect(appsWithRecords([events, grain], undefined)).toEqual([]);
	});
});
