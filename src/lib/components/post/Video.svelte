<script lang="ts">
	import { Icon } from '@atmo-dev/kit';
	import { Play } from '@sketchyicons/svelte';
	import { settings } from '#lib/state/ui.svelte.js';

	let {
		playlist,
		poster,
		alt,
		aspectRatio,
		gif = false
	}: {
		playlist: string;
		poster?: string;
		alt?: string;
		aspectRatio?: { width: number; height: number };
		gif?: boolean;
	} = $props();

	let video = $state<HTMLVideoElement>();
	let failed = $state(false);
	let visible = $state(false);
	// Attach the stream only once needed; feeds can contain many videos.
	let wanted = $state(false);
	let started = $state(false);
	let ratio = $derived(
		aspectRatio?.width && aspectRatio.height
			? Math.min(3, Math.max(0.6, aspectRatio.width / aspectRatio.height))
			: 16 / 9
	);
	const reducedMotion =
		typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	let autoplay = $derived((settings.autoplay || gif) && !reducedMotion);

	$effect(() => {
		const node = video;
		if (!node) return;
		const observer = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting), {
			threshold: 0.5
		});
		observer.observe(node);
		return () => observer.disconnect();
	});
	$effect(() => {
		if (visible && autoplay) wanted = true;
	});
	$effect(() => {
		const node = video;
		if (!node || !wanted) return;
		let cancelled = false;
		let destroy: (() => void) | undefined;
		const begin = () => {
			if (cancelled || !(started || (visible && autoplay))) return;
			node.muted = !started;
			void node.play().catch(() => {});
		};
		const native = () => {
			if (!node.canPlayType('application/vnd.apple.mpegurl')) return void (failed = true);
			node.src = playlist;
			begin();
		};
		// hls.js wherever it runs; browsers that claim native HLS are often incomplete.
		// Safari on iOS has no MediaSource and plays the playlist itself.
		void import('hls.js')
			.then(({ default: Hls }) => {
				if (cancelled) return;
				if (!Hls.isSupported()) return native();
				const hls = new Hls({ capLevelToPlayerSize: true });
				hls.loadSource(playlist);
				hls.attachMedia(node);
				hls.on(Hls.Events.MANIFEST_PARSED, begin);
				hls.on(Hls.Events.ERROR, (_event, data) => {
					if (data.fatal && !cancelled) failed = true;
				});
				destroy = () => hls.destroy();
			})
			.catch(() => !cancelled && (failed = true));
		return () => {
			cancelled = true;
			destroy?.();
			node.removeAttribute('src');
			node.load();
		};
	});
	$effect(() => {
		const node = video;
		if (!node || !wanted) return;
		if (visible && autoplay && node.readyState > 0) void node.play().catch(() => {});
		else if (!visible) node.pause();
	});
</script>

<div
	data-no-nav
	class="relative overflow-hidden rounded-ui border line bg-black"
	style="aspect-ratio:{ratio};max-height:32rem"
>
	{#if failed}
		<div class="grid size-full place-items-center text-sm text-white/70">Video unavailable</div>
	{:else}
		<video
			bind:this={video}
			{poster}
			aria-label={alt || 'Video'}
			playsinline
			muted
			loop={gif}
			controls={!gif && wanted}
			preload="none"
			class="size-full object-contain"
		></video>
		{#if !wanted}
			<button
				type="button"
				aria-label="Play video"
				class="absolute inset-0 grid cursor-pointer place-items-center"
				onclick={() => {
					started = true;
					wanted = true;
				}}
			>
				<span class="grid size-14 place-items-center rounded-full bg-black/60 text-white">
					<Icon img={Play} size={24} />
				</span>
			</button>
		{/if}
	{/if}
</div>
