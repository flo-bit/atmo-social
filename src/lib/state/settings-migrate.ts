/**
 * Bring settings stored by an older version up to date.
 *
 * - "Hide sidebar" became the wider "Minimal UI".
 * - Apps used to be off until switched on (`apps`, the ones on). They are now on unless
 *   switched off (`appsOff`). The old list cannot tell an app never chosen from one switched
 *   off, so every app starts on; the ones a reader did switch on stay on.
 */
export function migrateSettings(stored: Record<string, unknown>): Record<string, unknown> {
	const { hideSidebar, ...rest } = stored;
	delete rest.apps;
	return { ...(hideSidebar ? { minimalUi: true } : {}), ...rest };
}
