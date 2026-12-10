<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { spriteOf, type Sprite } from './sprite.js';

	// The reader's rpg.actor character walks along the bottom of the window. On the profile of
	// someone who has one too, theirs comes along, and the two stop to greet each other.
	// On a phone they walk on the bottom bar, and step down with it when it slides away. Moved
	// like the bar, with a transform: iOS holds back layout changes while momentum scrolling.
	let {
		me,
		visitor,
		bar = false,
		lowered = false
	}: { me: string; visitor?: string; bar?: boolean; lowered?: boolean } = $props();

	type Actor = {
		key: string;
		sprite: Sprite;
		x: number;
		dir: -1 | 1;
		mode: 'walk' | 'idle' | 'greet';
		until: number;
		step: number;
		greeting: string;
	};

	const still = new MediaQuery('(prefers-reduced-motion: reduce)', false);
	const SPEED = 42; // px per second
	const SIZE = 48;

	let width = $state(0);
	let actors = $state<Actor[]>([]);
	let lastGreet = -Infinity;

	const random = (min: number, max: number) => min + Math.random() * (max - min);
	const frame = (actor: Actor) =>
		actor.mode === 'walk' && !still.current ? [0, 1, 2, 1][Math.floor(actor.step) % 4] : 1;
	// Rows: down, left, right, up.
	const row = (actor: Actor) => (actor.mode === 'idle' ? 0 : actor.dir < 0 ? 1 : 2);

	function make(key: string, sprite: Sprite, x: number, dir: -1 | 1, now: number): Actor {
		return {
			key,
			sprite,
			x,
			dir,
			mode: 'walk',
			until: now + random(3000, 8000),
			step: 0,
			greeting: ''
		};
	}

	$effect(() => {
		let gone = false;
		void spriteOf(me).then((sprite) => {
			if (gone || !sprite) return;
			const now = performance.now();
			const start = actors.find((a) => a.key === 'me')?.x ?? random(0, Math.max(0, width - SIZE));
			actors = [
				make('me', sprite, start, Math.random() < 0.5 ? -1 : 1, now),
				...actors.filter((a) => a.key !== 'me')
			];
		});
		return () => {
			gone = true;
		};
	});

	$effect(() => {
		const other = visitor;
		let gone = false;
		if (other)
			void spriteOf(other).then((sprite) => {
				if (gone || !sprite) return;
				const now = performance.now();
				// Comes in from the side further away, walking towards the reader's character.
				const mine = actors.find((a) => a.key === 'me');
				const left = (mine?.x ?? 0) > width / 2;
				const visiting = make(
					'visitor',
					sprite,
					left ? 0 : Math.max(0, width - SIZE),
					left ? 1 : -1,
					now
				);
				visiting.until = now + 60_000;
				if (mine) {
					mine.mode = 'walk';
					mine.dir = left ? -1 : 1;
					mine.until = now + 60_000;
				}
				lastGreet = -Infinity;
				actors = [...actors.filter((a) => a.key !== 'visitor'), visiting];
			});
		return () => {
			gone = true;
			actors = actors.filter((a) => a.key !== 'visitor');
		};
	});

	$effect(() => {
		if (!actors.length) return;
		let id = 0;
		let last = performance.now();
		const tick = (now: number) => {
			const dt = Math.min(now - last, 100) / 1000;
			last = now;
			const max = Math.max(0, width - SIZE);
			for (const actor of actors) {
				if (actor.mode === 'walk' && !still.current) {
					actor.x += actor.dir * SPEED * dt;
					actor.step += dt * 7;
					if (actor.x <= 0 || actor.x >= max) {
						actor.x = Math.min(max, Math.max(0, actor.x));
						actor.dir = actor.x <= 0 ? 1 : -1;
					}
				}
				if (now < actor.until) continue;
				actor.greeting = '';
				if (actor.mode === 'walk') {
					actor.mode = 'idle';
					actor.until = now + random(1200, 3500);
				} else {
					actor.mode = 'walk';
					if (Math.random() < 0.5) actor.dir = actor.dir < 0 ? 1 : -1;
					actor.until = now + random(3000, 8000);
				}
			}
			const [a, b] = actors;
			if (b && a.mode !== 'greet' && now - lastGreet > 25_000 && Math.abs(a.x - b.x) < SIZE * 0.9) {
				lastGreet = now;
				const [first, second] = a.x < b.x ? [a, b] : [b, a];
				first.dir = 1;
				second.dir = -1;
				for (const actor of actors) {
					actor.mode = 'greet';
					actor.until = now + 2800;
				}
				a.greeting = 'hi!';
				setTimeout(() => (b.greeting = 'hey!'), 600);
			}
			id = requestAnimationFrame(tick);
		};
		id = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(id);
	});
</script>

<div
	aria-hidden="true"
	bind:clientWidth={width}
	class="pointer-events-none fixed right-0 left-0 z-10 h-12 transition-transform duration-200 motion-reduce:transition-none sm:left-18 {bar
		? 'bottom-[calc(62px+env(safe-area-inset-bottom))]'
		: 'bottom-[env(safe-area-inset-bottom)]'} {bar && lowered
		? 'translate-y-[calc(62px+env(safe-area-inset-bottom))]'
		: ''}"
>
	{#each actors as actor (actor.key)}
		{@const { sprite } = actor}
		{@const scale = SIZE / sprite.frameHeight}
		<div class="absolute bottom-0 left-0" style:transform="translateX({actor.x}px)">
			{#if actor.greeting}
				<span
					class="absolute bottom-full left-1/2 mb-0.5 -translate-x-1/2 rounded-full border line page px-2 py-0.5 text-xs whitespace-nowrap shadow-sm"
				>
					{actor.greeting}
				</span>
			{/if}
			<div
				style:width="{sprite.frameWidth * scale}px"
				style:height="{SIZE}px"
				style:background-image="url({JSON.stringify(sprite.src)})"
				style:background-size="{sprite.columns * sprite.frameWidth * scale}px {sprite.rows *
					sprite.frameHeight *
					scale}px"
				style:background-position="-{frame(actor) * sprite.frameWidth * scale}px -{row(actor) *
					sprite.frameHeight *
					scale}px"
				style:image-rendering="pixelated"
			></div>
		</div>
	{/each}
</div>
