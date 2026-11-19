import { describe, expect, it } from 'vitest';
import {
	daysAgo,
	filterSpans,
	readQuery,
	replaceToken,
	toggle,
	tokenAt,
	TOGGLES
} from './search-query.js';

const me = 'did:plc:me';
const localDay = (year: number, month: number, day: number) =>
	new Date(year, month - 1, day).toISOString();

describe('readQuery', () => {
	it('separates filters from words, keeping phrases and exclusions', () => {
		expect(readQuery('svelte "rich harris" -kit from:alice.example has:video', me)).toEqual({
			query: 'svelte "rich harris" -kit',
			authors: ['alice.example'],
			hasVideo: true
		});
	});
	it('reads people, including the viewer and exclusions', () => {
		expect(readQuery('from:me -from:@bob.example mentions:did:plc:abc from:following', me)).toEqual(
			{
				authors: [me],
				excludeAuthors: ['bob.example'],
				mentions: ['did:plc:abc'],
				following: true
			}
		);
	});
	it('reads days in local time, with until covering its whole day', () => {
		expect(readQuery('since:2026-11-01 until:2026-11-30')).toEqual({
			since: localDay(2026, 11, 1),
			until: localDay(2026, 12, 1)
		});
	});
	it('reads languages, sites, replies and tags', () => {
		expect(
			readQuery('lang:DE -lang:en domain:https://Example.com/a -domain:x.org -is:reply #a -#b')
		).toEqual({
			languages: ['de'],
			excludeLanguages: ['en'],
			domains: ['example.com'],
			excludeDomains: ['x.org'],
			excludeReplies: true,
			hashtags: ['a'],
			excludeHashtags: ['b']
		});
	});
	it('searches for anything that is not a valid filter as written', () => {
		const text =
			'from: from:al since:2026-02-30 since:soon lang:x lang:zzz has:cats -has:media note:x';
		expect(readQuery(text, me)).toEqual({ query: text });
		expect(readQuery('from:me from:following')).toEqual({ query: 'from:me from:following' });
	});
	it('excludes media only for a search on this device', () => {
		expect(readQuery('cats -has:video -has:media', me, true)).toEqual({
			query: 'cats',
			excludeVideo: true,
			excludeMedia: true
		});
		expect(readQuery('cats -has:video', me)).toEqual({ query: 'cats -has:video' });
	});
	it('drops contradictory reply filters', () => {
		expect(readQuery('cats is:reply -is:reply')).toEqual({ query: 'cats' });
	});
});

describe('editing', () => {
	it('marks only the tokens that apply', () => {
		const text = 'cats from:al has:media #tag';
		expect(filterSpans(text).map(({ start, end }) => text.slice(start, end))).toEqual([
			'has:media',
			'#tag'
		]);
	});
	it('finds and replaces the token at the caret', () => {
		expect(tokenAt('cats fro dogs', 7)).toEqual({ token: 'fro', start: 5, end: 8 });
		expect(tokenAt('cats ', 5)).toEqual({ token: '', start: 5, end: 5 });
		expect(replaceToken('cats fro dogs', 5, 8, 'from:', true)).toEqual({
			text: 'cats from: dogs',
			caret: 10
		});
		expect(replaceToken('cats from:al  dogs', 5, 12, 'from:alice.example')).toEqual({
			text: 'cats from:alice.example dogs',
			caret: 24
		});
	});
	it('flips toggles, each taking the place of its opposite', () => {
		const [, , media, video] = TOGGLES;
		expect(toggle('cats', media)).toBe('cats has:media ');
		expect(toggle('cats has:media ', video)).toBe('cats has:video ');
		expect(toggle('has:video', video)).toBe('');
	});
	it('counts days back in local time', () => {
		expect(daysAgo(7, new Date(2026, 10, 3, 23, 30))).toBe('2026-10-27');
	});
});
