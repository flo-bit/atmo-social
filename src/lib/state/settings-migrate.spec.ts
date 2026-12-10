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

	it('reads 3D photos switched on as the button', () => {
		expect(migrateSettings({ parallax: true })).toEqual({ parallax: 'button' });
		expect(migrateSettings({ parallax: false })).toEqual({ parallax: 'off' });
		expect(migrateSettings({ parallax: 'auto' })).toEqual({ parallax: 'auto' });
		expect(migrateSettings({ parallax: 'sometimes' })).toEqual({});
	});

	it('keeps apps switched off', () => {
		expect(migrateSettings({ appsOff: ['grain'] })).toEqual({ appsOff: ['grain'] });
	});

	it('keeps boolean atmosphereInForYou', () => {
		expect(migrateSettings({ atmosphereInForYou: true })).toEqual({ atmosphereInForYou: true });
		expect(migrateSettings({ atmosphereInForYou: false })).toEqual({ atmosphereInForYou: false });
	});
});

describe('migrateSettings with what cannot be read', () => {
	it('drops a list of apps off that is not a list of ids', () => {
		expect(migrateSettings({ appsOff: 'events' })).toEqual({});
		expect(migrateSettings({ appsOff: 3 })).toEqual({});
		expect(migrateSettings({ appsOff: null })).toEqual({});
		expect(migrateSettings({ appsOff: ['events', 4] })).toEqual({});
		expect(migrateSettings({ appsOff: [] })).toEqual({ appsOff: [] });
	});

	it('drops atmosphereInForYou when it is not a boolean', () => {
		expect(migrateSettings({ atmosphereInForYou: 'yes' })).toEqual({});
		expect(migrateSettings({ atmosphereInForYou: 1 })).toEqual({});
		expect(migrateSettings({ atmosphereInForYou: null })).toEqual({});
		expect(migrateSettings({ atmosphereInForYou: {} })).toEqual({});
	});

	it('reads anything that is not an object as nothing stored', () => {
		expect(migrateSettings(null)).toEqual({});
		expect(migrateSettings(7)).toEqual({});
		expect(migrateSettings(['events'])).toEqual({});
	});
});
