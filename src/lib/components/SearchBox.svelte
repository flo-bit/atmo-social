<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { Icon, IconButton, Input } from '@atmo-dev/kit';
	import {
		AtSign,
		Calendar,
		Check,
		History,
		Image,
		ImageOff,
		Languages,
		Link,
		MessageCircleOff,
		Reply,
		Search,
		User,
		Users,
		Video,
		VideoOff,
		X,
		type IconNode
	} from '@sketchyicons/svelte';
	import { get } from '#lib/api.js';
	import {
		daysAgo,
		filterOf,
		FILTERS,
		filterSpans,
		queryParts,
		readQuery,
		replaceToken,
		toggle,
		TOGGLES,
		tokenAt,
		tokenize,
		type Toggle
	} from '#lib/search-query.js';
	import {
		recentSearches,
		rememberPerson,
		type RecentPerson
	} from '#lib/state/recent-searches.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { settings } from '#lib/state/ui.svelte.js';
	import type { Profile } from '#lib/types.js';
	import { displayName } from '#lib/util/format.js';
	import { browserLanguage, languageName, LANGUAGES } from '#lib/util/languages.js';
	import { opened } from '#lib/util/opened.js';
	import { actorId, profileHref } from '#lib/util/uri.js';
	import DayCalendar from './DayCalendar.svelte';
	import UserAvatar from './UserAvatar.svelte';

	// The search field: filters typed into the query are colored once they apply, and a list
	// under the field offers the filters, their values and matching accounts.
	let {
		value,
		onsearch,
		local = false,
		placeholder = 'Search'
	}: {
		value: string;
		onsearch: (query: string) => void;
		/**
		 * Searches posts on this device: results follow every keystroke, and neither accounts
		 * to open nor earlier searches are offered.
		 */
		local?: boolean;
		placeholder?: string;
	} = $props();

	const ICONS: Record<string, IconNode> = {
		from: User,
		mentions: AtSign,
		since: Calendar,
		until: Calendar,
		lang: Languages,
		domain: Link,
		'from:me': User,
		'from:following': Users,
		'has:media': Image,
		'has:video': Video,
		'-has:media': ImageOff,
		'-has:video': VideoOff,
		'is:reply': Reply,
		'-is:reply': MessageCircleOff
	};

	type Row =
		/** A filter name to continue typing after. */
		| { kind: 'filter'; label: string; icon: IconNode; insert: string }
		| { kind: 'toggle'; toggle: Toggle; on: boolean }
		/** A finished token to put in place of the one being typed. */
		| { kind: 'value'; label: string; detail?: string; insert: string; profile?: RecentPerson }
		| { kind: 'date'; prefix: string }
		| { kind: 'person'; profile: Profile }
		/** An earlier search to run again. */
		| { kind: 'recent'; query: string };

	const id = $props.id();
	// Follows the query through navigation, and is editable in between.
	let text = $derived(value);
	let caret = $state(0);
	let open = $state(false);
	let active = $state(-1);
	let input = $state<HTMLInputElement | null>(null);
	let mirror = $state<HTMLElement>();
	let list = $state<HTMLElement>();
	/** The date filter a day is being picked for, while the calendar is shown. */
	let picking = $state<{ start: number; end: number; prefix: string }>();

	let me = $derived(session.did ?? undefined);
	let at = $derived(tokenAt(text, Math.min(caret, text.length)));
	let typed = $derived(filterOf(at.token, local));
	let spans = $derived(filterSpans(text, me, local));
	let parts = $derived(queryParts(text, me, local));

	// Accounts for a person filter's value, or for the words of the query.
	let term = $derived.by(() => {
		if (typed) return typed.filter.kind === 'person' ? typed.value.replace(/^@/, '') : '';
		if (local) return '';
		return at.token.length > 1 ? (readQuery(text, me).query ?? '') : '';
	});
	let found = $state.raw<{ term: string; actors: Profile[] }>({ term: '', actors: [] });
	$effect(() => {
		const q = term;
		if (!q || !open) return;
		const controller = new AbortController();
		const timer = setTimeout(async () => {
			try {
				const r = await get(
					'app.bsky.actor.searchActorsTypeahead',
					{ q, limit: 6 },
					{ signal: controller.signal }
				);
				found = { term: q, actors: r.actors };
			} catch {
				/* superseded or offline; keep the previous results */
			}
		}, 150);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	});
	// While a lookup is under way, keep earlier results that still match what is typed.
	let people = $derived.by(() => {
		const now = term.toLowerCase();
		const then = found.term.toLowerCase();
		if (!now || !then) return [];
		if (now === then) return found.actors;
		if (!now.startsWith(then) && !then.startsWith(now)) return [];
		return found.actors.filter(
			(actor) =>
				actor.handle.startsWith(now) ||
				`${actor.displayName ?? ''}`
					.toLowerCase()
					.split(/\s+/)
					.some((word) => word.startsWith(now))
		);
	});

	const toggleRows = (prefix: string): Row[] => {
		const tokens = tokenize(text).map((each) => each.token);
		return TOGGLES.filter(
			(each) => each.token.startsWith(prefix) && (me || !each.account) && (local || !each.local)
		).map((each) => ({ kind: 'toggle', toggle: each, on: tokens.includes(each.token) }));
	};

	function valueRows({ filter, negated, value }: NonNullable<typeof typed>): Row[] {
		const token = (to: string) => `${negated ? '-' : ''}${filter.name}:${to}`;
		const lower = value.toLowerCase();
		switch (filter.kind) {
			case 'person': {
				const who = lower.replace(/^@/, '');
				const own: Row[] = [];
				if (me && 'me'.startsWith(who))
					own.push({ kind: 'value', label: 'You', insert: token('me') });
				if (me && filter.name === 'from' && !negated && 'following'.startsWith(who))
					own.push({ kind: 'value', label: 'People you follow', insert: token('following') });
				// Accounts opened from search before, then those found for what is typed.
				const earlier = recentSearches().people.filter(
					(person) =>
						person.handle.toLowerCase().startsWith(who) ||
						`${person.displayName ?? ''}`.toLowerCase().startsWith(who)
				);
				const known = new Set(earlier.map((person) => person.did));
				return [
					...own,
					...[...earlier, ...people.filter((person) => !known.has(person.did))]
						.slice(0, 8)
						.map((profile): Row => ({
							kind: 'value',
							label: displayName(profile),
							insert: token(actorId(profile)),
							profile
						}))
				];
			}
			case 'language':
				return [...new Set([...settings.languages, browserLanguage(), ...LANGUAGES])]
					.filter(
						(code) => code.startsWith(lower) || languageName(code).toLowerCase().startsWith(lower)
					)
					.slice(0, 8)
					.map((code) => ({
						kind: 'value',
						label: languageName(code),
						detail: code,
						insert: token(code)
					}));
			case 'date': {
				const spans: [string, number][] =
					filter.name === 'since'
						? [
								['Past week', 7],
								['Past month', 30],
								['Past year', 365]
							]
						: [];
				return [
					...spans
						.map(([label, days]) => ({ label, date: daysAgo(days) }))
						.filter(({ date }) => date.startsWith(value))
						.map(({ label, date }): Row => ({
							kind: 'value',
							label,
							detail: date,
							insert: token(date)
						})),
					{ kind: 'date', prefix: token('') }
				];
			}
			case 'choice':
				return toggleRows(at.token);
			default:
				return [];
		}
	}

	let rows = $derived.by((): Row[] => {
		if (!open || picking) return [];
		if (typed) return valueRows(typed);
		// Earlier searches that begin with what is typed, as a browser's address bar offers.
		const start = text.trim().toLowerCase();
		const recents = (local ? [] : recentSearches().queries)
			.filter((query) => {
				const lower = query.toLowerCase();
				return lower.startsWith(start) && lower !== start;
			})
			.slice(0, 3)
			.map((query): Row => ({ kind: 'recent', query }));
		const name = /^(-?)([a-z]*)$/.exec(at.token);
		// One letter is more often the start of a word than of a filter.
		if (name && name[2].length !== 1 && (name[2] || !name[1])) {
			const filters = FILTERS.filter(
				(filter) =>
					filter.kind !== 'choice' &&
					filter.name.startsWith(name[2]) &&
					(!name[1] || filter.negatable)
			).map((filter): Row => ({
				kind: 'filter',
				label: name[1] ? `Not ${filter.label.toLowerCase()}` : filter.label,
				icon: ICONS[filter.name],
				insert: `${name[1]}${filter.name}:`
			}));
			return [
				...recents,
				...filters,
				...toggleRows(at.token),
				...people.map((profile): Row => ({ kind: 'person', profile }))
			];
		}
		return [...recents, ...people.map((profile): Row => ({ kind: 'person', profile }))];
	});
	const group = (row: Row) =>
		row.kind === 'filter' || row.kind === 'toggle' || row.kind === 'recent' ? row.kind : 'other';

	// Enter searches, unless a row was moved to; a filter still missing a valid value takes
	// the first suggestion instead.
	let current = $derived(
		active >= 0 && active < rows.length
			? active
			: typed && typed.filter.kind !== 'choice' && rows.length && !spans.some(covers)
				? 0
				: -1
	);
	$effect(() => {
		// As typed, spaces included: the field follows `value`, and must not lose them.
		const query = text;
		if (!local || query === value) return;
		const timer = setTimeout(() => onsearch(query), 120);
		return () => clearTimeout(timer);
	});
	function covers({ start, end }: { start: number; end: number }) {
		return start === at.start && end === at.end;
	}

	$effect(() => {
		const option = list?.querySelector<HTMLElement>(`#${CSS.escape(`${id}-${active}`)}`);
		if (!list || !option) return;
		const top = option.offsetTop - 6;
		const bottom = option.offsetTop + option.offsetHeight + 6 - list.clientHeight;
		if (list.scrollTop > top) list.scrollTop = top;
		else if (list.scrollTop < bottom) list.scrollTop = bottom;
	});

	// The colored copy scrolls with the field once the query is wider than it.
	const follow = () => {
		if (mirror && input) mirror.scrollLeft = input.scrollLeft;
	};
	function note() {
		caret = input?.selectionStart ?? text.length;
		picking = undefined;
		active = -1;
		follow();
	}
	async function set(next: { text: string; caret: number }) {
		text = next.text;
		caret = next.caret;
		active = -1;
		open = true;
		await tick();
		input?.focus();
		input?.setSelectionRange(next.caret, next.caret);
		follow();
	}

	function choose(row: Row) {
		if (row.kind === 'filter') {
			void set(replaceToken(text, at.start, at.end, row.insert, true));
		} else if (row.kind === 'value') {
			void set(replaceToken(text, at.start, at.end, row.insert));
		} else if (row.kind === 'toggle') {
			// A partly typed name (`has`, `-is`) is replaced by the toggle.
			const partial = at.token && !TOGGLES.some((each) => each.token === at.token);
			const next = toggle(
				partial ? text.slice(0, at.start) + text.slice(at.end) : text,
				row.toggle
			);
			void set({ text: next, caret: next.length });
		} else if (row.kind === 'date') {
			picking = { start: at.start, end: at.end, prefix: row.prefix };
		} else if (row.kind === 'recent') {
			text = row.query;
			open = false;
			onsearch(row.query);
		} else {
			open = false;
			rememberPerson(row.profile);
			void goto(profileHref(row.profile));
		}
	}
	function picked(day: string) {
		const where = picking;
		picking = undefined;
		if (where) void set(replaceToken(text, where.start, where.end, where.prefix + day));
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		open = false;
		onsearch(text.trim());
	}
	function keydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		const last = rows.length - 1;
		if (event.key === 'ArrowDown' && !open) {
			open = true;
		} else if (event.key === 'ArrowDown' && last >= 0) {
			event.preventDefault();
			active = current < last ? current + 1 : 0;
		} else if (event.key === 'ArrowUp' && last >= 0) {
			event.preventDefault();
			active = current > 0 ? current - 1 : last;
		} else if (event.key === 'Enter' && rows[current]) {
			event.preventDefault();
			choose(rows[current]);
		} else if (event.key === 'Tab' && !event.shiftKey) {
			// Completes what is being typed; with nothing typed, Tab leaves the field as usual.
			const completes = (row?: Row) => !!row && row.kind !== 'person' && row.kind !== 'recent';
			const row = completes(rows[current])
				? rows[current]
				: at.token
					? rows.find(completes)
					: undefined;
			if (!row) return;
			event.preventDefault();
			choose(row);
		} else if (event.key === 'Escape' && open && (rows.length || picking)) {
			event.preventDefault();
			open = false;
			picking = undefined;
		}
	}
</script>

<form class="relative mx-1 min-w-0 flex-1" role="search" onsubmit={submit}>
	<Icon
		img={Search}
		size={17}
		class="pointer-events-none absolute top-1/2 left-3 z-10 -translate-y-1/2 muted"
	/>
	<Input
		bind:ref={input}
		bind:value={text}
		name="q"
		{placeholder}
		aria-label={placeholder}
		enterkeyhint="search"
		autocomplete="off"
		autocapitalize="none"
		spellcheck={false}
		role="combobox"
		aria-autocomplete="list"
		aria-expanded={rows.length > 0}
		aria-controls="{id}-list"
		aria-activedescendant={current >= 0 ? `${id}-${current}` : undefined}
		class="min-h-10 py-2 pr-10 pl-9 text-transparent caret-base-950 dark:text-transparent dark:caret-base-50"
		oninput={() => {
			open = true;
			note();
		}}
		onfocus={() => {
			open = true;
			note();
		}}
		onclick={() => {
			open = true;
			note();
		}}
		onkeyup={(event) => {
			if (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End') note();
		}}
		onscroll={follow}
		onblur={() => {
			open = false;
			picking = undefined;
		}}
		onkeydown={keydown}
	/>
	<!-- The query as typed, drawn over the field's own transparent text: inset by the
	     field's padding and border so both scroll alike. -->
	<div
		bind:this={mirror}
		aria-hidden="true"
		class="pointer-events-none absolute inset-y-0 right-[calc(2.5rem+1px)] left-[calc(2.25rem+1px)] flex items-center overflow-hidden text-base leading-normal whitespace-pre sm:text-sm"
	>
		{#each parts as part, index (index)}<span class={part.filter ? 'action' : ''}>
				{part.text}
			</span>{/each}
	</div>
	{#if text}
		<IconButton
			label="Clear"
			size="sm"
			class="absolute top-1/2 right-1 -translate-y-1/2"
			onmousedown={(event: MouseEvent) => event.preventDefault()}
			onclick={() => set({ text: '', caret: 0 })}
		>
			<Icon img={X} size={16} />
		</IconButton>
	{/if}
	{#if picking}
		<!-- Pressing in it must not take focus from the field, which would close it. -->
		<div
			role="dialog"
			aria-label="Pick a date"
			tabindex="-1"
			class="absolute inset-x-0 top-full z-40 mt-1.5 rounded-panel border line page p-1.5 select-none"
			onmousedown={(event) => event.preventDefault()}
		>
			<DayCalendar onpick={picked} />
		</div>
	{/if}

	<div
		bind:this={list}
		id="{id}-list"
		role="listbox"
		aria-label="Search suggestions"
		tabindex="-1"
		hidden={!rows.length}
		class="absolute inset-x-0 top-full z-40 mt-1.5 grid max-h-[min(26rem,60dvh)] grid-cols-2 content-start gap-x-1 overflow-y-auto overscroll-contain rounded-panel border line page p-1.5 select-none"
		onmousedown={(event) => event.preventDefault()}
		onpointerleave={() => (active = -1)}
	>
		<!-- A row is moved to by moving the pointer. A list that opens under a resting pointer
		     must not take Enter away from the search. -->
		{#each rows as row, index (index)}
			{@const base = `flex min-h-9 min-w-0 items-center gap-2.5 rounded-ui px-2.5 text-left text-sm ${
				current === index ? 'recess' : ''
			}`}
			{#if index > 0 && group(row) !== group(rows[index - 1])}
				<div class="col-span-2 mx-2 my-1.5 border-t line" aria-hidden="true"></div>
			{/if}
			{#if row.kind === 'person'}
				<a
					id="{id}-{index}"
					role="option"
					aria-selected="false"
					tabindex="-1"
					href={profileHref(row.profile)}
					class="{base} col-span-2"
					onpointermove={() => (active = index)}
					use:opened={() => rememberPerson(row.profile)}
					onclick={() => (open = false)}
				>
					{@render person(row.profile)}
				</a>
			{:else}
				<button
					id="{id}-{index}"
					type="button"
					role="option"
					aria-selected={row.kind === 'toggle' && row.on}
					tabindex="-1"
					title={row.kind === 'filter'
						? row.insert
						: row.kind === 'toggle'
							? row.toggle.token
							: undefined}
					class="{base} {row.kind === 'filter' || row.kind === 'toggle' ? '' : 'col-span-2'}"
					onpointermove={() => (active = index)}
					onclick={() => choose(row)}
				>
					{#if row.kind === 'filter'}
						<Icon img={row.icon} size={17} class="shrink-0 muted" />
						<span class="min-w-0 flex-1 truncate">{row.label}</span>
					{:else if row.kind === 'toggle'}
						<Icon img={ICONS[row.toggle.token]} size={17} class="shrink-0 muted" />
						<span class="min-w-0 flex-1 truncate">{row.toggle.label}</span>
						{#if row.on}<Icon img={Check} size={16} class="shrink-0 action" />{/if}
					{:else if row.kind === 'recent'}
						<Icon img={History} size={17} class="shrink-0 muted" />
						<span class="min-w-0 flex-1 truncate">
							{#each queryParts(row.query, me) as part, index (index)}<span
									class={part.filter ? 'action' : ''}
								>
									{part.text}
								</span>{/each}
						</span>
					{:else if row.kind === 'date'}
						<Icon img={Calendar} size={17} class="shrink-0 muted" />
						<span class="min-w-0 flex-1 truncate">Pick a date…</span>
					{:else if row.profile}
						{@render person(row.profile)}
					{:else}
						<span class="min-w-0 flex-1 truncate">{row.label}</span>
						{#if row.detail}<span class="shrink-0 text-xs muted">{row.detail}</span>{/if}
					{/if}
				</button>
			{/if}
		{/each}
	</div>
</form>

{#snippet person(profile: RecentPerson)}
	<UserAvatar {profile} size={22} link={false} />
	<span class="flex min-w-0 flex-1 items-baseline gap-2">
		<span class="max-w-[60%] shrink-0 truncate font-medium">{displayName(profile)}</span>
		<span class="min-w-0 truncate text-xs muted">@{profile.handle}</span>
	</span>
{/snippet}
