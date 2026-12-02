import { describe, expect, it } from 'vitest';
import { BAR_MAX, phoneBar } from './nav.js';

const item = (label: string) => ({ label });
const more = item('More');
const signIn = item('Sign in');
const labels = (items: { label: string }[]) => items.map((entry) => entry.label);
const signedOut = (apps: string[]) =>
	[item('Home'), item('Search'), ...apps.map(item), item('Settings')] as { label: string }[];

describe('phoneBar', () => {
	it('shows everything signed out while it fits', () => {
		expect(
			labels(phoneBar(signedOut(['Events']), { signedIn: false, apps: 1, more, signIn }))
		).toEqual(['Home', 'Search', 'Events', 'Settings', 'Sign in']);
		expect(labels(phoneBar(signedOut([]), { signedIn: false, apps: 0, more, signIn }))).toEqual([
			'Home',
			'Search',
			'Settings',
			'Sign in'
		]);
	});

	it('moves apps into the menu signed out once they do not fit', () => {
		for (const apps of [
			['Events', 'Blog'],
			['Events', 'Blog', 'Live', 'A', 'B', 'C']
		]) {
			const bar = phoneBar(signedOut(apps), { signedIn: false, apps: apps.length, more, signIn });
			expect(labels(bar)).toEqual(['Home', 'Search', 'Settings', 'More', 'Sign in']);
			expect(bar.length).toBeLessThanOrEqual(BAR_MAX);
		}
	});

	it('keeps the main destinations signed in, however many apps there are', () => {
		const items = [
			'Home',
			'Search',
			'Notifications',
			'Messages',
			'Saved',
			'Events',
			'Blog',
			'Live',
			'Profile',
			'Settings'
		].map(item);
		expect(labels(phoneBar(items, { signedIn: true, apps: 3, more, signIn }))).toEqual([
			'Home',
			'Notifications',
			'Messages',
			'Profile'
		]);
	});
});
