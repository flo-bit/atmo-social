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
