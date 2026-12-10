import type { WatchLinks } from '@atmo-dev/kit/watch-data';
import { profileHref } from '#lib/util/uri.js';

/**
 * Where Kit's cards lead: people to their profiles here; titles, reviews and lists to
 * atmo.watch (Kit's default), where they are logged, rated and changed.
 */
export const links: Partial<WatchLinks> = {
	profile: (actor) => profileHref(actor)
};
