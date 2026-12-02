import { describe, expect, it } from 'vitest';
import { migrateSettings } from './settings-migrate.js';

describe('migrateSettings', () => {
	it('turns "Hide sidebar" into Minimal UI', () => {
		expect(migrateSettings({ hideSidebar: true })).toEqual({ minimalUi: true });
		expect(migrateSettings({ hideSidebar: false, autoplay: false })).toEqual({ autoplay: false });
	});

	it('drops the old list of apps switched on, so every app starts on', () => {
		expect(migrateSettings({ apps: [], autoplay: true })).toEqual({ autoplay: true });
		expect(migrateSettings({ apps: ['events'] })).toEqual({});
	});

	it('keeps apps switched off', () => {
		expect(migrateSettings({ appsOff: ['grain'] })).toEqual({ appsOff: ['grain'] });
	});
});
