<script lang="ts">
	import { Button, Input } from '@atmo-dev/kit';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import type { Doc } from '#lib/library/doc.js';
	import {
		embedText,
		MODELS,
		type EmbedEvent,
		type EmbedRequest,
		type Found,
		type Indexed,
		type Loaded
	} from '#lib/library/embed/models.js';
	import { compile, entryOf, type Entry } from '#lib/library/query.js';
	import { libraryDocs } from '#lib/state/library.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { postHref } from '#lib/util/uri.js';

	// A trial of finding kept posts by meaning: each model indexes the same posts, and one
	// query is answered by all of them next to the word search, to choose a model by.
	const TOP = 10;

	type State = {
		phase: 'idle' | 'loading' | 'indexing' | 'ready' | 'failed';
		downloaded?: number;
		total?: number;
		count: number;
		rate?: number;
		loadMs?: number;
		indexMs?: number;
		indexed?: number;
		error?: string;
		found?: Found;
	};
	let states = $state<Record<string, State>>(
		Object.fromEntries(MODELS.map((model) => [model.id, { phase: 'idle', count: 0 }]))
	);
	let docs = $state.raw<Doc[]>([]);
	let entries = $state.raw<Entry[]>([]);
	let loaded = $state(false);
	let q = $state('');
	let words = $state.raw<{ uris: string[]; ms: number }>();
	let limit = $state(0);
	const gpu = typeof navigator !== 'undefined' && 'gpu' in navigator;

	let byUri = $derived(new Map(docs.map((doc) => [doc.uri, doc])));
	let items = $derived(
		(limit ? docs.slice(0, limit) : docs)
			.map((doc) => ({ uri: doc.uri, text: embedText(doc) }))
			.filter((item) => item.text.trim())
	);

	let worker: Worker | undefined;
	const calls = new Map<number, { resolve: (value: any) => void; reject: (e: Error) => void }>();
	let next = 1;
	function call<T>(message: EmbedRequest): Promise<T> {
		return new Promise<T>((resolve, reject) => {
			calls.set(next, { resolve, reject });
			worker?.postMessage({ id: next++, ...message });
		});
	}

	$effect(() => {
		const did = session.did;
		if (!did) return;
		const made = new Worker(new URL('../../../lib/library/embed/worker.ts', import.meta.url), {
			type: 'module'
		});
		worker = made;
		made.onmessage = (event: MessageEvent<EmbedEvent>) => {
			const message = event.data;
			if ('id' in message) {
				const pending = calls.get(message.id);
				calls.delete(message.id);
				if (message.error) pending?.reject(new Error(message.error));
				else pending?.resolve(message.result);
			} else if ('downloaded' in message) {
				states[message.model].downloaded = message.downloaded;
				states[message.model].total = message.total;
			} else {
				states[message.model].count = message.count;
				states[message.model].rate = message.rate;
			}
		};
		void call({ type: 'open', did });
		void libraryDocs(did).then((all) => {
			docs = all;
			entries = all.map(entryOf);
			loaded = true;
		});
		return () => {
			made.terminate();
			worker = undefined;
		};
	});

	async function run(id: string) {
		const state = states[id];
		try {
			state.phase = 'loading';
			state.error = undefined;
			const ready = await call<Loaded>({ type: 'load', model: id });
			state.loadMs = ready.loadMs;
			state.count = ready.count;
			state.phase = 'indexing';
			const done = await call<Indexed>({ type: 'index', model: id, items });
			state.count = done.count;
			if (done.done) {
				state.indexMs = done.ms;
				state.indexed = done.done;
				state.rate = (done.done * 1000) / done.ms;
			}
			state.phase = 'ready';
			if (q.trim()) void ask(id);
		} catch (error) {
			state.phase = 'failed';
			state.error = error instanceof Error ? error.message : 'Failed';
		}
	}
	async function forget(id: string) {
		await call({ type: 'forget', model: id });
		states[id] = { phase: 'idle', count: 0 };
	}
	async function ask(id: string) {
		const query = q.trim();
		const found = await call<Found>({ type: 'search', model: id, q: query, limit: TOP });
		if (query === q.trim()) states[id].found = found;
	}
	function search(event?: SubmitEvent) {
		event?.preventDefault();
		const query = q.trim();
		if (!query) return;
		const started = performance.now();
		const test = compile(query, session.did ?? undefined);
		const uris: string[] = [];
		for (let index = 0; index < entries.length && uris.length < TOP; index++)
			if (!test || test(entries[index])) uris.push(entries[index].uri);
		words = { uris, ms: performance.now() - started };
		for (const model of MODELS) if (states[model.id].count) void ask(model.id);
	}

	const mb = (bytes: number) => `${(bytes / 1e6).toFixed(0)} MB`;
	const seconds = (ms: number) =>
		ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`;
	function status(state: State): string {
		if (state.phase === 'failed') return state.error ?? 'Failed';
		if (state.phase === 'loading')
			return state.total
				? `Downloading ${mb(state.downloaded ?? 0)} of ${mb(state.total)}`
				: 'Loading…';
		const parts: string[] = [];
		if (state.count) parts.push(`${state.count.toLocaleString()} indexed`);
		if (state.rate) parts.push(`${Math.round(state.rate).toLocaleString()} posts/s`);
		if (state.indexMs && state.phase === 'ready')
			parts.push(`indexed in ${seconds(state.indexMs)}`);
		if (state.loadMs) parts.push(`loaded in ${seconds(state.loadMs)}`);
		return parts.join(' · ');
	}
	let columns = $derived(MODELS.filter((model) => states[model.id].found));
</script>

<svelte:head><title>Semantic search trial · Atmo Social</title></svelte:head>

<PageHeader title="Semantic search trial" />
{#if !session.signedIn}
	<SignedOut text="Sign in to try semantic search" />
{:else if !loaded}
	<p class="px-4 py-10 text-center text-sm muted">Loading…</p>
{:else if !docs.length}
	<p class="px-4 py-10 text-center text-sm muted">
		Nothing is indexed yet. Open <a class="action" href="/saved">Saved</a> first.
	</p>
{:else}
	<div class="border-b line px-4 py-3 text-sm">
		<label class="flex items-center gap-2 muted">
			Posts to index
			<select bind:value={limit} class="rounded-ui border line page px-2 py-1 text-sm">
				<option value={1000}>Newest 1,000</option>
				<option value={0}>All {docs.length.toLocaleString()}</option>
			</select>
		</label>
		<ul class="mt-3 divide-y divide-base-200 dark:divide-base-800">
			{#each MODELS as model (model.id)}
				{@const state = states[model.id]}
				{@const busy = state.phase === 'loading' || state.phase === 'indexing'}
				<li class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
					<span class="min-w-0 flex-1">
						<span class="block truncate font-medium">{model.label}</span>
						<span class="block text-xs muted">
							{model.size} MB · {model.dims} dimensions{status(state) ? ` · ${status(state)}` : ''}
						</span>
					</span>
					{#if busy}
						<Button variant="secondary" size="sm" onclick={() => call({ type: 'stop' })}
							>Stop</Button
						>
					{:else}
						{#if state.count}
							<Button variant="ghost" size="sm" onclick={() => forget(model.id)}>Clear</Button>
						{/if}
						<Button
							variant="secondary"
							size="sm"
							disabled={model.device === 'webgpu' && !gpu}
							onclick={() => run(model.id)}
						>
							{model.device === 'webgpu' && !gpu ? 'No GPU' : state.count ? 'Continue' : 'Index'}
						</Button>
					{/if}
				</li>
			{/each}
		</ul>
	</div>
	<form class="sticky top-14 z-20 border-b line page px-4 py-3" onsubmit={search}>
		<Input bind:value={q} placeholder="Describe a post" aria-label="Query" autocomplete="off" />
	</form>
	{#if words}
		<div class="flex gap-px overflow-x-auto">
			{@render column('Words', `${words.ms.toFixed(0)} ms`, words.uris)}
			{#each columns as model (model.id)}
				{@const found = states[model.id].found!}
				{@render column(
					model.label,
					`${(found.embedMs + found.scanMs).toFixed(0)} ms`,
					found.uris,
					found.scores
				)}
			{/each}
		</div>
	{/if}
{/if}

{#snippet column(title: string, detail: string, uris: string[], scores?: number[])}
	<section class="w-72 shrink-0 border-r line">
		<h2 class="border-b line px-3 py-2 text-sm font-medium">
			{title} <span class="font-normal muted">{detail}</span>
		</h2>
		{#each uris as uri, index (uri)}
			{@const doc = byUri.get(uri)}
			{#if doc}
				<a
					href={postHref({ uri, author: { did: doc.did, handle: doc.handle } })}
					class="block border-b line px-3 py-2 text-sm hover:recess"
				>
					<span class="flex items-baseline gap-2 text-xs muted">
						<span class="min-w-0 flex-1 truncate">@{doc.handle}</span>
						{#if scores}<span>{scores[index].toFixed(2)}</span>{/if}
					</span>
					<span class="mt-0.5 line-clamp-4 whitespace-pre-line"
						>{embedText(doc) || '(no text)'}</span
					>
				</a>
			{/if}
		{:else}
			<p class="px-3 py-6 text-center text-xs muted">Nothing found</p>
		{/each}
	</section>
{/snippet}
