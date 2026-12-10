import { readMode } from '../parallax/pick.js';

/**
 * Bring settings stored by an older version up to date, and leave out what cannot be read.
 *
 * - "Hide sidebar" became the wider "Minimal UI".
 * - Apps used to be off until switched on (`apps`, the ones on). They are now on unless
 *   switched off (`appsOff`). The old list cannot tell an app never chosen from one switched
 *   off, so every app starts on; the ones a reader did switch on stay on.
 * - A list of apps off that is not a list of ids is dropped, so every app is on again.
 * - 3D photos were on or off; on is now the button (`readMode`). Anything else is dropped.
 */
export function migrateSettings(stored: unknown): Record<string, unknown> {
	if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
	const { hideSidebar, ...rest } = stored as Record<string, unknown>;
	delete rest.apps;
	if (
		'appsOff' in rest &&
		!(Array.isArray(rest.appsOff) && rest.appsOff.every((id) => typeof id === 'string'))
	)
		delete rest.appsOff;
	if ('atmosphereInForYou' in rest && typeof rest.atmosphereInForYou !== 'boolean')
		delete rest.atmosphereInForYou;
	if ('parallax' in rest) {
		const mode = readMode(rest.parallax);
		if (mode) rest.parallax = mode;
		else delete rest.parallax;
	}
	return { ...(hideSidebar ? { minimalUi: true } : {}), ...rest };
}
