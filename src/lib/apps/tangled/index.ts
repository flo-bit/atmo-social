import type { LinkEmbedDefinition } from '@atmo-dev/kit';
import { CodeXml } from '@sketchyicons/svelte';
import type { AtmoApp } from '../types.js';

/** A Tangled "string": a shared code snippet stored as an `sh.tangled.string` record. */
export type TangledStringRef = { actor: string; rkey: string };

const tangledStringEmbed: LinkEmbedDefinition<TangledStringRef> = {
	id: 'tangled-string',
	label: 'code snippet',
	// https://tangled.org/strings/{handle or DID}/{rkey}
	match(url) {
		if (!/^(www\.)?tangled\.(org|sh)$/.test(url.hostname)) return null;
		const [, actor, rkey] = /^\/strings\/([^/]+)\/([^/]+)\/?$/.exec(url.pathname) ?? [];
		return actor && rkey ? { actor: decodeURIComponent(actor), rkey } : null;
	},
	load: () => import('./TangledString.svelte')
};

export const tangled: AtmoApp = {
	id: 'tangled',
	label: 'Tangled',
	icon: CodeXml,
	linkEmbeds: [tangledStringEmbed]
};
