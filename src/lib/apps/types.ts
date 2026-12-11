import type { AppBskyActorDefs } from '@atcute/bluesky';
import type { Component } from 'svelte';
import type { IconNode, LinkEmbedDefinition } from '@atmo-dev/kit';

export type ProfileSectionProps = {
	did: string;
	mine: boolean;
	section: string;
	/** The account as the profile page has it, read as the viewer. */
	profile?: AppBskyActorDefs.ProfileViewDetailed;
};

/**
 * Another Atmosphere app shown inside this one. Every part is optional; an app appears
 * only in the places it fills in.
 */
export type AtmoApp = {
	id: string;
	label: string;
	icon: IconNode;
	/** One line for the settings page. */
	description?: string;
	/** Links in posts and articles shown as this app's content. Always on. */
	linkEmbeds?: LinkEmbedDefinition[];
	/** Its own page, e.g. `/events` (a route under `src/routes`), linked from the navigation. */
	page?: string;
	/** What an account has in this app, shown on its profile next to its posts. */
	profile?: {
		/** Record collections; the app is offered on profiles of accounts that have any. */
		collections: string[];
		sections: { id: string; label: string }[];
		/** The section an account opens on, by its collections, when not the first. */
		first?: (collections: readonly string[]) => string | undefined;
		load: () => Promise<{ default: Component<ProfileSectionProps> }>;
	};
};
