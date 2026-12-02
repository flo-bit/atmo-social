import type { AtmoApp } from './types.js';

/** Apps are on unless the reader switched them off. */
export const isAppOn = (off: readonly string[], app: AtmoApp) => !off.includes(app.id);

/** The list of apps switched off after switching one on or off. */
export const switchApp = (off: readonly string[], id: string, on: boolean) =>
	on ? off.filter((other) => other !== id) : [...new Set([...off, id])];

/** Of these apps, those with records in any of an account's collections. */
export const appsWithRecords = (apps: AtmoApp[], collections: readonly string[] | undefined) =>
	collections
		? apps.filter((app) => app.profile?.collections.some((name) => collections.includes(name)))
		: [];
