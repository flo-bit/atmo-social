import type { LinkEmbedDefinition } from '@atmo-dev/kit';

/** A Tangled "string": a shared code snippet stored as an `sh.tangled.string` record. */
export type TangledStringRef = { actor: string; rkey: string };

export const tangledStringEmbed: LinkEmbedDefinition<TangledStringRef> = {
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
