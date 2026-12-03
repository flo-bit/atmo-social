import { describe, expect, it } from 'vitest';
import { channelHeight, keyboardOpen } from './fit.js';

describe('the channel page on a phone', () => {
	it('takes a keyboard for one only when much of the window is covered', () => {
		expect(keyboardOpen(844, 844)).toBe(false);
		// A browser bar that slid in.
		expect(keyboardOpen(844, 760)).toBe(false);
		expect(keyboardOpen(844, 508)).toBe(true);
	});

	it('fills what can be seen under the top bar', () => {
		expect(channelHeight(844, 57)).toBe(787);
		expect(channelHeight(508.4, 57)).toBe(451);
		expect(channelHeight(40, 57)).toBe(0);
	});
});
