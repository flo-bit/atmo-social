let pending: Promise<typeof import('./Composer.svelte').default> | undefined;

/** Shared by background warming and the compose action; failed downloads may be retried. */
export function warmComposer() {
	return (pending ??= import('./Composer.svelte')
		.then((module) => module.default)
		.catch((error) => {
			pending = undefined;
			throw error;
		}));
}

let pendingReply: Promise<typeof import('./InlineReply.svelte').default> | undefined;

/** The reply field shown under a post; it shares the editor's download with the composer. */
export function loadInlineReply() {
	return (pendingReply ??= import('./InlineReply.svelte')
		.then((module) => module.default)
		.catch((error) => {
			pendingReply = undefined;
			throw error;
		}));
}
