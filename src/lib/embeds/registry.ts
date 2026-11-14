import type { LinkEmbedDefinition } from '@atmo-dev/kit';
import { eventEmbed } from './event/index.js';
import { tangledStringEmbed } from './tangled/index.js';

/**
 * Link embeds, tried in order; the first match wins and everything else falls back to the
 * ordinary link card.
 *
 * To add one: create a folder here with an `index.ts` exporting a `LinkEmbedDefinition` (a
 * URL matcher and a lazily loaded component taking `LinkEmbedProps`), then list it below.
 */
export const linkEmbeds: LinkEmbedDefinition[] = [eventEmbed, tangledStringEmbed];
