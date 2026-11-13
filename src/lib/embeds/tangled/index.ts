import type { EmbedHandler } from '../types.js';

/** A Tangled "string": a shared code snippet stored as an `sh.tangled.string` record. */
export type TangledStringRef = { actor: string; rkey: string };

export const tangledStringEmbed: EmbedHandler<TangledStringRef> = {
	id: 'tangled-string',
	// https://tangled.org/strings/{handle or DID}/{rkey}
	match(url) {
		if (!/^(www\.)?tangled\.(org|sh)$/.test(url.hostname)) return null;
		const [, actor, rkey] = /^\/strings\/([^/]+)\/([^/]+)\/?$/.exec(url.pathname) ?? [];
		return actor && rkey ? { actor: decodeURIComponent(actor), rkey } : null;
	},
	load: () => import('./TangledString.svelte')
};
