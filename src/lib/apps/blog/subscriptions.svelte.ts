import {
	ArticleGraph,
	validArticleSubject,
	type ArticleGraphField
} from '@atmo-dev/kit/articles-data';
import { untrack } from 'svelte';
import { errorMessage, requestAccount, waitForAuth } from '#lib/api.js';
import { viewerRecords } from '#lib/apps/viewer-records.js';
import { onAccountChange } from '#lib/state/account-change.js';
import { session } from '#lib/state/session.svelte.js';
import { toast } from '#lib/state/toast.svelte.js';

export { publicationUri, validArticleSubject as validSubject } from '@atmo-dev/kit/articles-data';

/** What the button says and does. */
export function subscribeState(known: {
	signedIn: boolean;
	loaded: boolean;
	failed?: boolean;
	subscribed: boolean;
}): { label: 'Subscribe' | 'Subscribed'; pressed: boolean; disabled: boolean } {
	if (!known.signedIn) return { label: 'Subscribe', pressed: false, disabled: false };
	return known.subscribed
		? { label: 'Subscribed', pressed: true, disabled: false }
		: { label: 'Subscribe', pressed: false, disabled: !known.loaded && !known.failed };
}

class BlogGraph {
	#owner = $state.raw<{ did: string; graph: ArticleGraph }>();
	#revision = $state(0);
	#error = $state<string | null>(null);

	constructor(private readonly field: ArticleGraphField) {}

	get #graph() {
		void this.#revision;
		return this.#owner?.did === session.did ? this.#owner?.graph : undefined;
	}
	get loaded() {
		return this.#graph?.loaded ?? false;
	}
	get error() {
		return this.#graph ? this.#error : null;
	}
	has(subject: string) {
		return this.#graph?.has(subject) ?? false;
	}
	busy(subject: string) {
		return this.#graph?.busy(subject) ?? false;
	}
	get publications() {
		return this.#graph?.subjects ?? [];
	}
	clear() {
		this.#owner = undefined;
		this.#error = null;
	}
	#own() {
		const did = session.did;
		if (!did) return;
		if (this.#owner?.did === did) return this.#owner.graph;
		this.clear();
		const pds = viewerRecords(did, () => this.#owner?.graph === graph && session.did === did);
		const graph: ArticleGraph = new ArticleGraph(this.field, {
			...pds,
			changed: () => {
				if (graph.loaded) this.#error = null;
				untrack(() => this.#revision++);
			},
			// Kit rethrows the original conflict, not a failed reconciliation read.
			list: async (input) => {
				try {
					return await pds.list(input);
				} catch (error) {
					if (pds.current()) this.#error = errorMessage(error);
					throw error;
				}
			}
		});
		this.#owner = { did, graph };
		return graph;
	}

	async load(force = false) {
		const graph = this.#own();
		if (!graph || (!force && this.#error)) return;
		if (!requestAccount()) await waitForAuth();
		if (graph !== this.#owner?.graph || this.#owner.did !== session.did) return;
		this.#error = null;
		try {
			await graph.load(force);
		} catch (error) {
			if (graph === this.#graph) this.#error = errorMessage(error);
		}
	}

	async set(subject: string, on: boolean) {
		if (!validArticleSubject(subject, this.field) || !session.require()) return;
		const graph = this.#own();
		if (!graph) return;
		if (!requestAccount()) await waitForAuth();
		if (graph !== this.#graph) return;
		this.#error = null;
		try {
			await graph.set(subject, on);
		} catch (error) {
			if (graph !== this.#graph) return;
			const code = (error as { error?: string } | null)?.error;
			const message =
				!on && (code === 'InvalidSwap' || code === 'RecordNotFound')
					? 'Your records changed. Check before trying again.'
					: errorMessage(error);
			// Keep the retry button enabled until a full scan confirms the state.
			if (!graph.loaded) this.#error ??= message;
			toast(message);
		}
	}
}

export const subscriptions = new BlogGraph('publication');
export const recommendations = new BlogGraph('document');
onAccountChange(() => {
	subscriptions.clear();
	recommendations.clear();
});
