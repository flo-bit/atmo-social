<script lang="ts" module>
	// Only one video plays with sound at a time.
	let audible: { quiet: () => void } | null = null;
	const PREFS = 'atmo-social:video';
	function readPrefs(): { volume: number; captions: boolean } {
		try {
			return { volume: 1, captions: false, ...JSON.parse(localStorage.getItem(PREFS) ?? '{}') };
		} catch {
			return { volume: 1, captions: false };
		}
	}
	const prefs = $state(
		typeof localStorage === 'undefined' ? { volume: 1, captions: false } : readPrefs()
	);
	function savePrefs() {
		try {
			localStorage.setItem(PREFS, JSON.stringify(prefs));
		} catch {
			/* storage unavailable */
		}
	}
	const clock = (seconds: number) => {
		if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
		const s = Math.floor(seconds % 60);
		const m = Math.floor(seconds / 60) % 60;
		const h = Math.floor(seconds / 3600);
		return h
			? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
			: `${m}:${String(s).padStart(2, '0')}`;
	};
</script>

<script lang="ts">
	import { Icon } from '@atmo-dev/kit';
	import {
		Captions,
		CaptionsOff,
		Maximize,
		Minimize,
		Pause,
		Play,
		RotateCcw,
		Volume2,
		VolumeX
	} from '@sketchyicons/svelte';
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

	let frame = $state<HTMLDivElement>();
	let video = $state<HTMLVideoElement>();
	let failed = $state(false);
	let visible = $state(false);
	// Attach the stream only once needed; feeds can contain many videos.
	let wanted = $state(false);
	/** The viewer chose to watch: sound on and controls available. */
	let engaged = $state(false);
	let playing = $state(false);
	let waiting = $state(false);
	let ended = $state(false);
	let muted = $state(true);
	let time = $state(0);
	let duration = $state(0);
	let buffered = $state(0);
	let fullscreen = $state(false);
	let hasCaptions = $state(false);
	let active = $state(false);
	let scrubbing = $state(false);
	let hideTimer: ReturnType<typeof setTimeout> | undefined;
	let retry = $state(0);

	let ratio = $derived(
		aspectRatio?.width && aspectRatio.height
			? Math.min(3, Math.max(0.6, aspectRatio.width / aspectRatio.height))
			: 16 / 9
	);
	const reducedMotion =
		typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	let autoplay = $derived((settings.autoplay || gif) && !reducedMotion);
	let controls = $derived(engaged && !gif && (active || !playing || scrubbing));

	const self = {
		quiet() {
			if (!video) return;
			video.muted = true;
			muted = true;
			engaged = false;
		}
	};

	$effect(() => {
		const node = frame;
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

	// Stream setup. hls.js wherever it runs; browsers that claim native HLS are often
	// incomplete. Safari on iOS has no MediaSource and plays the playlist itself.
	$effect(() => {
		const node = video;
		void retry;
		if (!node || !wanted) return;
		let cancelled = false;
		let destroy: (() => void) | undefined;
		failed = false;
		const begin = () => {
			if (cancelled || !(engaged || (visible && autoplay))) return;
			void node.play().catch(() => {});
		};
		const native = () => {
			if (!node.canPlayType('application/vnd.apple.mpegurl')) return void (failed = true);
			node.src = playlist;
			begin();
		};
		void import('hls.js')
			.then(({ default: Hls }) => {
				if (cancelled) return;
				if (!Hls.isSupported()) return native();
				const hls = new Hls({
					capLevelToPlayerSize: true,
					// A feed holds many players; none of them should hoard data or connections.
					maxBufferLength: 12,
					maxMaxBufferLength: 30,
					backBufferLength: 10
				});
				hls.loadSource(playlist);
				hls.attachMedia(node);
				hls.on(Hls.Events.MANIFEST_PARSED, begin);
				hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_event, data) => {
					hasCaptions = data.subtitleTracks.length > 0;
					hls.subtitleDisplay = prefs.captions;
					if (hasCaptions) hls.subtitleTrack = prefs.captions ? 0 : -1;
				});
				// Fatal errors are usually transient (a dropped request, a decoder hiccup):
				// follow hls.js's recovery steps a few times before giving up.
				let networkRetries = 0;
				let mediaRetries = 0;
				let retryTimer: ReturnType<typeof setTimeout> | undefined;
				hls.on(Hls.Events.FRAG_LOADED, () => (networkRetries = 0));
				hls.on(Hls.Events.ERROR, (_event, data) => {
					if (!data.fatal || cancelled) return;
					console.warn('Video error', data.type, data.details, data.response?.code ?? '', playlist);
					if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < 4) {
						clearTimeout(retryTimer);
						retryTimer = setTimeout(
							() => {
								if (cancelled) return;
								// A failed playlist has to be requested again; anything later resumes.
								if (/manifest/i.test(data.details)) hls.loadSource(playlist);
								else hls.startLoad();
							},
							600 * 2 ** networkRetries++
						);
					} else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 3) {
						if (mediaRetries++ === 1) hls.swapAudioCodec();
						hls.recoverMediaError();
					} else failed = true;
				});
				let stopped = false;
				loading = (on) => {
					if (on === !stopped) return;
					stopped = !on;
					if (on) hls.startLoad();
					else hls.stopLoad();
				};
				captionControl = (on) => {
					hls.subtitleDisplay = on;
					hls.subtitleTrack = on ? 0 : -1;
				};
				destroy = () => {
					clearTimeout(retryTimer);
					hls.destroy();
				};
			})
			.catch(() => !cancelled && (failed = true));
		return () => {
			cancelled = true;
			captionControl = undefined;
			loading = undefined;
			destroy?.();
			node.removeAttribute('src');
			node.load();
		};
	});
	let captionControl: ((on: boolean) => void) | undefined;
	let loading: ((on: boolean) => void) | undefined;

	// Follow the viewport: play when in view (if allowed), pause when out of it.
	$effect(() => {
		const node = video;
		if (!node || !wanted) return;
		if (visible) {
			loading?.(true);
			if ((autoplay || engaged) && node.readyState > 0 && !ended && !userPaused)
				void node.play().catch(() => {});
			return;
		}
		node.pause();
		loading?.(false);
		// Off screen for a while: let go of the stream, decoder and connections. It starts
		// again when scrolled back, the way it did the first time.
		const timer = setTimeout(() => {
			if (document.fullscreenElement === frame) return;
			if (audible === self) audible = null;
			wanted = engaged = playing = waiting = ended = false;
			userPaused = false;
			time = buffered = 0;
		}, 8000);
		return () => clearTimeout(timer);
	});
	let userPaused = $state(false);

	$effect(() => () => {
		if (audible === self) audible = null;
		clearTimeout(hideTimer);
	});

	function engage() {
		const node = video;
		wanted = true;
		engaged = true;
		userPaused = false;
		if (audible && audible !== self) audible.quiet();
		audible = self;
		if (node) {
			node.volume = prefs.volume;
			node.muted = prefs.volume === 0;
			muted = node.muted;
			void node.play().catch(() => {});
		}
		poke();
	}
	function toggle() {
		const node = video;
		if (!node) return;
		if (!engaged && !gif) return engage();
		if (node.paused) {
			userPaused = false;
			if (ended) node.currentTime = 0;
			void node.play().catch(() => {});
		} else {
			userPaused = true;
			node.pause();
		}
		poke();
	}
	function setMuted(next: boolean) {
		const node = video;
		if (!node) return;
		if (!next) {
			if (audible && audible !== self) audible.quiet();
			audible = self;
			if (!prefs.volume) prefs.volume = 1;
			node.volume = prefs.volume;
			engaged = true;
		}
		node.muted = next;
		muted = next;
		poke();
	}
	function setVolume(value: number) {
		const node = video;
		if (!node) return;
		prefs.volume = value;
		savePrefs();
		node.volume = value;
		setMuted(value === 0);
	}
	function toggleCaptions() {
		prefs.captions = !prefs.captions;
		savePrefs();
		captionControl?.(prefs.captions);
		poke();
	}
	function toggleFullscreen() {
		if (document.fullscreenElement) void document.exitFullscreen();
		else if (frame?.requestFullscreen) void frame.requestFullscreen();
		else (video as unknown as { webkitEnterFullscreen?: () => void })?.webkitEnterFullscreen?.();
	}
	/** Keep the controls up for a moment after any interaction. */
	function poke() {
		active = true;
		clearTimeout(hideTimer);
		hideTimer = setTimeout(() => (active = false), 2500);
	}

	let bar = $state<HTMLDivElement>();
	function seekTo(event: PointerEvent) {
		const node = video;
		if (!node || !bar || !duration) return;
		const rect = bar.getBoundingClientRect();
		node.currentTime =
			Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * duration;
		time = node.currentTime;
	}
	function key(event: KeyboardEvent) {
		const node = video;
		if (!node || gif || (event.target as HTMLElement).tagName === 'INPUT') return;
		const step = (delta: number) => {
			node.currentTime = Math.min(duration || 0, Math.max(0, node.currentTime + delta));
		};
		switch (event.key) {
			case ' ':
			case 'k':
				toggle();
				break;
			case 'ArrowLeft':
				step(-5);
				break;
			case 'ArrowRight':
				step(5);
				break;
			case 'm':
				setMuted(!muted);
				break;
			case 'f':
				toggleFullscreen();
				break;
			default:
				return;
		}
		event.preventDefault();
		poke();
	}

	const button =
		'grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white';
	const pill =
		'rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums';
</script>

<svelte:document onfullscreenchange={() => (fullscreen = document.fullscreenElement === frame)} />

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	bind:this={frame}
	data-no-nav
	role="group"
	aria-label={alt || (gif ? 'GIF' : 'Video')}
	tabindex={engaged ? 0 : undefined}
	class="group/video relative overflow-hidden bg-black outline-none {fullscreen
		? ''
		: 'rounded-ui border line'} {controls || !engaged ? '' : 'cursor-none'}"
	style={fullscreen ? undefined : `aspect-ratio:${ratio};max-height:32rem`}
	onpointermove={poke}
	onpointerleave={() => playing && (active = false)}
	onkeydown={key}
>
	{#if failed}
		<div class="grid size-full place-items-center gap-2 text-center text-sm text-white/75">
			<div>
				<p>This video could not be played</p>
				<button
					type="button"
					class="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-white hover:bg-white/25"
					onclick={() => retry++}
				>
					<Icon img={RotateCcw} size={15} /> Try again
				</button>
			</div>
		</div>
	{:else}
		<video
			bind:this={video}
			{poster}
			playsinline
			muted
			loop={gif}
			preload="none"
			class="size-full object-contain"
			onclick={toggle}
			ondblclick={() => !gif && toggleFullscreen()}
			onplay={() => {
				playing = true;
				ended = false;
			}}
			onpause={() => (playing = false)}
			onended={() => {
				ended = true;
				playing = false;
			}}
			onwaiting={() => (waiting = true)}
			onplaying={() => (waiting = false)}
			oncanplay={() => (waiting = false)}
			ontimeupdate={(e) => !scrubbing && (time = e.currentTarget.currentTime)}
			ondurationchange={(e) => (duration = e.currentTarget.duration)}
			onprogress={(e) => {
				const ranges = e.currentTarget.buffered;
				buffered = ranges.length ? ranges.end(ranges.length - 1) : 0;
			}}
			onvolumechange={(e) => (muted = e.currentTarget.muted)}
		></video>

		{#if !wanted || (ended && !gif) || (engaged && !playing && !waiting && !scrubbing)}
			<!-- Large play affordance: before starting, when paused, and to replay. -->
			<button
				type="button"
				aria-label={ended ? 'Replay' : 'Play video'}
				class="absolute inset-0 grid cursor-pointer place-items-center"
				onclick={() =>
					ended && video ? ((video.currentTime = 0), engage()) : wanted ? toggle() : engage()}
			>
				<span
					class="grid size-14 place-items-center rounded-full bg-black/60 text-white transition-transform duration-150 group-hover/video:scale-105 motion-reduce:transition-none"
				>
					<Icon img={ended ? RotateCcw : Play} size={24} />
				</span>
			</button>
		{/if}

		{#if waiting && wanted && !failed}
			<div class="pointer-events-none absolute inset-0 grid place-items-center">
				<span
					class="size-9 animate-spin rounded-full border-[3px] border-white/25 border-t-white motion-reduce:animate-none"
				></span>
			</div>
		{/if}

		{#if !engaged && wanted && !gif}
			<!-- Playing quietly in the feed: time left and a way to turn sound on. -->
			<div class="pointer-events-none absolute inset-x-2 bottom-2 flex items-end justify-between">
				<span class={pill}>{duration ? clock(duration - time) : ''}</span>
				<button
					type="button"
					class="pointer-events-auto grid size-8 cursor-pointer place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
					aria-label="Turn sound on"
					onclick={engage}
				>
					<Icon img={VolumeX} size={16} />
				</button>
			</div>
		{:else if gif && wanted}
			<button
				type="button"
				class="absolute bottom-2 left-2 grid size-8 cursor-pointer place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
				aria-label={playing ? 'Pause GIF' : 'Play GIF'}
				onclick={toggle}
			>
				<Icon img={playing ? Pause : Play} size={15} />
			</button>
		{/if}

		{#if engaged && !gif}
			<div
				class="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/80 to-transparent px-2 pt-8 pb-1.5 transition-opacity duration-200 motion-reduce:transition-none {controls
					? 'opacity-100'
					: 'pointer-events-none opacity-0'}"
			>
				<!-- Scrubber -->
				<div
					bind:this={bar}
					role="slider"
					tabindex="0"
					aria-label="Seek"
					aria-valuemin="0"
					aria-valuemax={Math.round(duration)}
					aria-valuenow={Math.round(time)}
					aria-valuetext="{clock(time)} of {clock(duration)}"
					class="group/bar flex h-4 cursor-pointer touch-none items-center px-1.5 outline-none"
					onpointerdown={(e) => {
						scrubbing = true;
						e.currentTarget.setPointerCapture(e.pointerId);
						seekTo(e);
					}}
					onpointermove={(e) => scrubbing && seekTo(e)}
					onpointerup={() => (scrubbing = false)}
					onpointercancel={() => (scrubbing = false)}
				>
					<div
						class="relative h-1 w-full rounded-full bg-white/25 transition-[height] group-hover/bar:h-1.5 group-focus-visible/bar:h-1.5"
					>
						<div
							class="absolute inset-y-0 left-0 rounded-full bg-white/35"
							style="width:{duration ? (buffered / duration) * 100 : 0}%"
						></div>
						<div
							class="absolute inset-y-0 left-0 rounded-full bg-accent-400"
							style="width:{duration ? (time / duration) * 100 : 0}%"
						>
							<span
								class="absolute top-1/2 right-0 size-3 translate-x-1/2 -translate-y-1/2 rounded-full bg-white opacity-0 group-hover/bar:opacity-100 group-focus-visible/bar:opacity-100 {scrubbing
									? 'opacity-100'
									: ''}"
							></span>
						</div>
					</div>
				</div>

				<div class="flex items-center gap-0.5">
					<button
						type="button"
						class={button}
						aria-label={playing ? 'Pause' : 'Play'}
						onclick={toggle}
					>
						<Icon img={playing ? Pause : Play} size={18} />
					</button>
					<span class="px-1.5 text-xs text-white tabular-nums">
						{clock(time)} / {clock(duration)}
					</span>
					<span class="flex-1"></span>
					<div class="group/volume flex items-center">
						<input
							type="range"
							min="0"
							max="1"
							step="0.05"
							value={muted ? 0 : prefs.volume}
							aria-label="Volume"
							class="volume mr-1 hidden w-16 group-focus-within/volume:block group-hover/volume:block pointer-coarse:!hidden"
							oninput={(e) => setVolume(Number(e.currentTarget.value))}
						/>
						<button
							type="button"
							class={button}
							aria-label={muted ? 'Unmute' : 'Mute'}
							onclick={() => setMuted(!muted)}
						>
							<Icon img={muted ? VolumeX : Volume2} size={18} />
						</button>
					</div>
					{#if hasCaptions}
						<button
							type="button"
							class={button}
							aria-label={prefs.captions ? 'Hide captions' : 'Show captions'}
							aria-pressed={prefs.captions}
							onclick={toggleCaptions}
						>
							<Icon img={prefs.captions ? Captions : CaptionsOff} size={18} />
						</button>
					{/if}
					<button
						type="button"
						class={button}
						aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
						onclick={toggleFullscreen}
					>
						<Icon img={fullscreen ? Minimize : Maximize} size={17} />
					</button>
				</div>
			</div>
		{/if}
	{/if}
</div>

<style>
	.volume {
		height: 4px;
		appearance: none;
		border-radius: 999px;
		background: rgb(255 255 255 / 0.3);
		accent-color: white;
		cursor: pointer;
	}
	.volume::-webkit-slider-thumb {
		appearance: none;
		width: 12px;
		height: 12px;
		border-radius: 999px;
		background: white;
	}
	.volume::-moz-range-thumb {
		width: 12px;
		height: 12px;
		border: 0;
		border-radius: 999px;
		background: white;
	}
	video::cue {
		font-family: inherit;
		font-size: 0.9em;
		background: rgb(0 0 0 / 0.7);
	}
</style>
