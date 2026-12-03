import { describe, expect, it } from 'vitest';
import { phoneBar } from './nav.js';

const item = (label: string) => ({ label });
const signIn = item('Sign in');
const labels = (items: { label: string }[]) => items.map((entry) => entry.label);

describe('phoneBar', () => {
	it('holds no apps signed out, however many are on', () => {
		for (const apps of [[], ['Events'], ['Events', 'Blog', 'Live', 'A', 'B', 'C']]) {
			const items = ['Home', 'Search', ...apps, 'Settings'].map(item);
			expect(labels(phoneBar(items, { signedIn: false, signIn }))).toEqual([
				'Home',
				'Search',
				'Settings',
				'Sign in'
			]);
		}
	});

	it('holds the main destinations signed in, however many apps are on', () => {
		const items = [
			'Home',
			'Search',
			'Notifications',
			'Messages',
			'Events',
			'Blog',
			'Video',
			'Mini-apps',
			'Profile',
			'Settings',
			'New post'
		].map(item);
		expect(labels(phoneBar(items, { signedIn: true, signIn }))).toEqual([
			'Home',
			'Notifications',
			'Messages',
			'Profile'
		]);
	});
});
