import { describe, expect, it } from 'vitest';
import type { FlatEventRecord } from '@atmo-dev/kit/events-data';
import {
	answered,
	byDate,
	eventOff,
	firstPast,
	goingFaces,
	withLocal,
	withViewerAnswer,
	type Answered,
	type Indexed
} from './api.js';

const now = Date.parse('2026-12-03T12:00:00Z');
const uri = (name: string) => `at://did:plc:host/community.lexicon.calendar.event/${name}`;
const indexed = (name: string, startsAt: string, endsAt?: string): Indexed => ({
	uri: uri(name),
	did: 'did:plc:host',
	rkey: name,
	value: { name, startsAt, ...(endsAt ? { endsAt } : {}) }
});
const rsvp = (status: string, event?: Indexed, subject = event?.uri) => ({
	did: 'did:plc:me',
	value: {
		status: `community.lexicon.calendar.rsvp#${status}`,
		subject: subject ? { uri: subject } : undefined
	},
	event
});
const entry = (
	name: string,
	startsAt: string,
	status: Answered['status'] = 'going',
	more: Record<string, string> = {}
): Answered => ({
	event: { uri: uri(name), name, startsAt, ...more } as FlatEventRecord,
	status
});
const names = (entries: Answered[]) => entries.map((item) => item.event.name);

it('requests WebP thumbnails for event attendees with avatar blobs', () => {
	const did = 'did:plc:guest';
	const faces = goingFaces({
		uri: uri('party'),
		did: 'did:plc:host',
		rkey: 'party',
		cid: 'bafyevent',
		value: {},
		profiles: [{ did, value: { avatar: { ref: { $link: 'bafkreiavatar' } } } }],
		rsvps: { going: [{ uri: `at://${did}/community.lexicon.calendar.rsvp/yes` }] }
	});
	expect(faces[0].avatar).toBe(
		`https://cdn.bsky.app/img/avatar_thumbnail/plain/${did}/bafkreiavatar@webp`
	);
});

describe('answered', () => {
	it('keeps going and interested, and leaves out not going', () => {
		const found = answered([
			rsvp('going', indexed('a', '2027-01-01T10:00:00Z')),
			rsvp('interested', indexed('b', '2027-01-02T10:00:00Z')),
			rsvp('notgoing', indexed('c', '2027-01-03T10:00:00Z'))
		]);
		expect(found.map((item) => [item.event.name, item.status])).toEqual([
			['a', 'going'],
			['b', 'interested']
		]);
	});

	it('counts only the latest of several answers to one event', () => {
		const event = indexed('a', '2027-01-01T10:00:00Z');
		expect(answered([rsvp('notgoing', event), rsvp('going', event)])).toEqual([]);
		expect(answered([rsvp('interested', event), rsvp('going', event)])[0].status).toBe(
			'interested'
		);
	});

	it('leaves out answers to events the index does not have', () => {
		expect(answered([rsvp('going', undefined, uri('gone'))])).toEqual([]);
		expect(answered([rsvp('going', { ...indexed('a', ''), value: {} })])).toEqual([]);
	});

	it('leaves out an event whose start is not a date', () => {
		expect(answered([rsvp('going', indexed('a', 'garbage'))])).toEqual([]);
	});
});

describe('byDate', () => {
	it('lists what is coming soonest first and what has been latest first', () => {
		const { upcoming, past } = byDate(
			[
				entry('spring', '2027-04-29T07:00:00Z'),
				entry('long-ago', '2026-01-01T10:00:00Z'),
				entry('tonight', '2026-12-03T18:00:00Z'),
				entry('yesterday', '2026-12-02T18:00:00Z')
			],
			now
		);
		expect(names(upcoming)).toEqual(['tonight', 'spring']);
		expect(names(past)).toEqual(['yesterday', 'long-ago']);
	});

	it('counts an event under way as upcoming until it ends', () => {
		const running = entry('running', '2026-12-03T08:00:00Z', 'going', {
			endsAt: '2026-12-03T20:00:00Z'
		});
		const over = entry('over', '2026-12-03T08:00:00Z', 'going', { endsAt: '2026-12-03T09:00:00Z' });
		const { upcoming, past } = byDate([running, over], now);
		expect(names(upcoming)).toEqual(['running']);
		expect(names(past)).toEqual(['over']);
	});

	it('takes an event without an end to last six hours from its start', () => {
		const { upcoming, past } = byDate(
			[
				entry('just-started', '2026-12-03T11:00:00Z'),
				entry('this-morning', '2026-12-03T06:30:00Z'),
				entry('last-night', '2026-12-03T05:30:00Z'),
				entry('bad-end', '2026-12-03T11:30:00Z', 'going', { endsAt: 'later' })
			],
			now
		);
		expect(names(upcoming)).toEqual(['this-morning', 'just-started', 'bad-end']);
		expect(names(past)).toEqual(['last-night']);
	});

	it('lists no event that was called off or put off', () => {
		const status = (name: string) => ({ status: `community.lexicon.calendar.event#${name}` });
		const { upcoming, past } = byDate(
			[
				entry('on', '2027-01-01T10:00:00Z', 'going', status('scheduled')),
				entry('rescheduled', '2027-01-02T10:00:00Z', 'going', status('rescheduled')),
				entry('cancelled', '2027-01-03T10:00:00Z', 'going', status('cancelled')),
				entry('postponed', '2027-01-04T10:00:00Z', 'going', status('postponed')),
				entry('was-cancelled', '2026-01-01T10:00:00Z', 'going', status('cancelled'))
			],
			now
		);
		expect(names(upcoming)).toEqual(['on', 'rescheduled']);
		expect(past).toEqual([]);
	});

	it('keeps them, in date order and named, for the reader’s own list', () => {
		const status = (name: string) => ({ status: `community.lexicon.calendar.event#${name}` });
		const entries = [
			entry('on', '2027-01-02T10:00:00Z', 'going', status('scheduled')),
			entry('cancelled', '2027-01-01T10:00:00Z', 'going', status('cancelled')),
			entry('postponed', '2027-01-03T10:00:00Z', 'interested', status('postponed')),
			entry('was-cancelled', '2026-01-01T10:00:00Z', 'going', status('cancelled'))
		];
		const { upcoming, past } = byDate(entries, now, { off: true });
		expect(names(upcoming)).toEqual(['cancelled', 'on', 'postponed']);
		expect(names(past)).toEqual(['was-cancelled']);
		expect(upcoming.map((item) => eventOff(item.event))).toEqual([
			'Cancelled',
			undefined,
			'Postponed'
		]);
		expect(eventOff(entry('plain', '2027-01-01T10:00:00Z').event)).toBeUndefined();
	});

	it('keeps its order when a start is not a date, and leaves that event out', () => {
		const { upcoming, past } = byDate(
			[
				entry('c', '2027-03-01T10:00:00Z'),
				entry('broken', 'garbage'),
				entry('a', '2027-01-01T10:00:00Z'),
				entry('old', '2026-01-01T10:00:00Z'),
				entry('also-broken', 'soon'),
				entry('b', '2027-02-01T10:00:00Z')
			],
			now
		);
		expect(names(upcoming)).toEqual(['a', 'b', 'c']);
		expect(names(past)).toEqual(['old']);
	});
});

describe('firstPast', () => {
	// As a profile's Going tab has them: what is coming, then what has been.
	const listed = [
		entry('tonight', '2026-12-03T18:00:00Z'),
		entry('spring', '2027-04-29T07:00:00Z'),
		entry('yesterday', '2026-12-02T18:00:00Z'),
		entry('long-ago', '2026-01-01T10:00:00Z')
	].map((item) => item.event);

	it('finds where the events that are over begin', () => {
		expect(firstPast(listed, now)).toBe(2);
		expect(firstPast(listed.slice(2), now)).toBe(0);
	});

	it('finds none among events still to come', () => {
		expect(firstPast(listed.slice(0, 2), now)).toBe(-1);
		expect(firstPast([], now)).toBe(-1);
	});

	it('goes by the clock when no time is given, never by a place in the list', () => {
		const real = Date.now;
		Date.now = () => now;
		try {
			expect(firstPast(listed)).toBe(2);
		} finally {
			Date.now = real;
		}
	});
});

describe('withLocal', () => {
	const listed = [entry('a', '2027-01-01T10:00:00Z'), entry('b', '2027-01-02T10:00:00Z')];

	it('returns the index’s list when nothing was answered here', () => {
		expect(withLocal(listed, new Map())).toBe(listed);
	});

	it('takes an answer withdrawn or changed on this device over the index’s', () => {
		const local = new Map([
			[uri('a'), { status: null, rkey: 'one' }],
			[uri('b'), { status: 'interested' as const, rkey: 'two' }]
		]);
		expect(withLocal(listed, local)).toEqual([{ event: listed[1].event, status: 'interested' }]);
	});

	it('adds a new answer whose event is known, and not one whose event is not', () => {
		const fresh = entry('c', '2027-02-01T10:00:00Z');
		const local = new Map([
			[uri('c'), { status: 'going' as const, rkey: 'three', event: fresh.event }],
			[uri('d'), { status: 'going' as const, rkey: 'four' }],
			[uri('e'), { status: 'notgoing' as const, rkey: 'five', event: fresh.event }]
		]);
		expect(names(withLocal(listed, local))).toEqual(['c', 'a', 'b']);
	});
});

describe('withViewerAnswer', () => {
	const person = (did: string, status: 'going' | 'interested') => ({ did, status, name: did });
	const me = { did: 'me', name: 'Me' };
	const attendees = {
		going: [person('a', 'going'), person('b', 'going')],
		interested: [person('c', 'interested')],
		goingCount: 10,
		interestedCount: 4
	};

	it('puts the viewer first among those going, and counts them', () => {
		const found = withViewerAnswer(attendees, me, null, 'going');
		expect(found.going.map((item) => item.did)).toEqual(['me', 'a', 'b']);
		expect(found.goingCount).toBe(11);
		expect(found.interestedCount).toBe(4);
	});

	it('does not count the viewer twice when the index already has the answer', () => {
		const listed = { ...attendees, going: [person('a', 'going'), person('me', 'going')] };
		const found = withViewerAnswer(listed, me, 'going', 'going');
		expect(found.going.map((item) => item.did)).toEqual(['me', 'a']);
		expect(found.goingCount).toBe(10);
	});

	it('moves the viewer when the answer changed, though the sample did not list them', () => {
		const found = withViewerAnswer(attendees, me, 'going', 'interested');
		expect(found.goingCount).toBe(9);
		expect(found.interested.map((item) => item.did)).toEqual(['me', 'c']);
		expect(found.interestedCount).toBe(5);
	});

	it('takes the viewer out when the answer was withdrawn', () => {
		const listed = { ...attendees, interested: [person('me', 'interested')], interestedCount: 1 };
		const found = withViewerAnswer(listed, me, 'interested', null);
		expect(found.interested).toEqual([]);
		expect(found.interestedCount).toBe(0);
	});
});
