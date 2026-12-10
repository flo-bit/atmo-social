import { settings } from '#lib/state/ui.svelte.js';
import { blog } from './blog/index.js';
import { isAppOn } from './enabled.js';
import { events } from './events/index.js';
import { grain } from './grain/index.js';
import { streamplace } from './streamplace/index.js';
import { tangled } from './tangled/index.js';
import { tiles } from './tiles/index.js';
import type { AtmoApp } from './types.js';
import { watch } from './watch/index.js';

/**
 * Other Atmosphere apps shown inside this one.
 *
 * To add one: create a folder here whose `index.ts` exports an `AtmoApp` (see `types.ts`),
 * then list it below. A page of its own is an ordinary route that the app names in `page`.
 */
export const apps: AtmoApp[] = [events, blog, grain, streamplace, watch, tiles, tangled];

/** Tried in order; the first match wins and everything else is an ordinary link card. */
export const linkEmbeds = apps.flatMap((app) => app.linkEmbeds ?? []);

/** Apps that can be switched off: those with a page or a place on profiles. */
export const optionalApps = apps.filter((app) => app.page || app.profile);
export const appEnabled = (app: AtmoApp) => isAppOn(settings.appsOff, app);
