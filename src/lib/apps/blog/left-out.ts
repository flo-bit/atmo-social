// Blocks that only work on the post's own site: nothing is shown for them here. Raw HTML is
// among them, since it is the author's site that vouches for it, not this one.

/** By the renderer's node type. `htmlEmbed` is in renderer 0.5, which would run it in a frame. */
export const ELSEWHERE_ONLY: ReadonlySet<string> = new Set([
	'html',
	'htmlEmbed',
	'unknown',
	'leaflet.poll',
	'leaflet.signup',
	'leaflet.standardSitePost',
	'leaflet.standardSitePublication',
	'pckt.gallery',
	'pckt.noteEmbed',
	'offprint.component'
]);

/**
 * The renderer's overrides for those blocks, each set to `nothing`: an explicit empty
 * drawing, so that a renderer's own fallback for a block is never what decides.
 */
export const leftOut = {
	shared: <T>(nothing: T) => ({ html: nothing, htmlEmbed: nothing, unknown: nothing }),
	leaflet: <T>(nothing: T) => ({
		poll: nothing,
		signup: nothing,
		standardSitePost: nothing,
		standardSitePublication: nothing
	}),
	pckt: <T>(nothing: T) => ({ gallery: nothing, noteEmbed: nothing }),
	offprint: <T>(nothing: T) => ({ component: nothing })
};
