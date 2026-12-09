import { mount, unmount, untrack, type Component } from 'svelte';
import type { Channel } from '@atmo-dev/kit/streamplace';
import type { moderateChat } from './chat-moderation.js';
import { claimPlayback } from './playback.js';

type Profile = { did: string; handle: string; displayName?: string; avatar?: string };
export type ChatModeration = ReturnType<typeof moderateChat>;

/**
 * The stream being watched: its channel (one socket for the player's state and the chat), its
 * chat moderation and its player. It outlives the channel's page: left while playing live, it
 * goes on in the corner (`MiniPlayer.svelte`, in the root layout) until closed, until another
 * stream or video plays, or until the account changes.
 */
export class Watched {
	playing = $state(true);
	release: (() => void) | undefined;
	stop: () => void = () => {};
	constructor(
		readonly did: string,
		readonly profile: Profile,
		readonly channel: Channel,
		readonly chat: ChatModeration,
		/** The account it was opened for. */
		readonly viewer: string | null
	) {}
}

class Watching {
	current = $state.raw<Watched | null>(null);
	/** The channel page's player area, while that page is open. */
	slot = $state.raw<HTMLElement | null>(null);
	/** The player, an element of its own, moved between the page's area and the corner. */
	stage: HTMLElement | null = null;
	/** The corner, where the player is whenever the page is not open. */
	dock: HTMLElement | null = null;
	volume = $state(1);
	muted = $state(false);
}
export const watching = new Watching();

/**
 * The stream on the channel page: the one already watched, or a new one in its place. The
 * channel and the player (`Stage`, passed in so the layout does not load the player) are made
 * outside the page's own effects, so they go on after the page is gone.
 */
export function watch(
	did: string,
	profile: Profile,
	open: () => { channel: Channel; chat: ChatModeration },
	viewer: string | null,
	Stage: Component<{ watched: Watched }>
): Watched {
	const now = watching.current;
	if (now && now.did === did && now.viewer === viewer) return now;
	if (now) end(now);
	return untrack(() => {
		let watched!: Watched;
		const destroy = $effect.root(() => {
			const { channel, chat } = open();
			watched = new Watched(did, profile, channel, chat, viewer);
			// New senders are looked up while the chat is open on the page and in the corner.
			$effect(() => {
				void channel.authors.size;
				chat.update();
			});
		});
		const stage = document.createElement('div');
		stage.className = 'size-full';
		const player = mount(Stage, { target: stage, props: { watched } });
		watched.stop = () => {
			void unmount(player);
			stage.remove();
			if (watching.stage === stage) watching.stage = null;
			destroy();
		};
		watching.stage = stage;
		watching.current = watched;
		claim(watched);
		watched.channel.connect();
		return watched;
	});
}

function claim(watched: Watched) {
	watched.release?.();
	watched.release = claimPlayback(() => {
		// Something else plays: on the page the player stops, in the corner it goes away.
		if (watching.current === watched && watching.slot) watched.playing = false;
		else end(watched);
	});
}

/** Plays again on the page after something else took over. */
export function play(watched: Watched) {
	watched.playing = true;
	claim(watched);
}

/** Whether a stream left behind keeps playing in the corner. */
export function keepsPlaying(state: {
	playing: boolean;
	live: boolean;
	paused: boolean;
	failed: boolean;
}) {
	return state.playing && state.live && !state.paused && !state.failed;
}

/** Whether the channel still streams: live, and not ended. Not known yet counts as streaming. */
export const streaming = (watched: Watched) =>
	!watched.channel.ended && (watched.channel.live || !watched.channel.settled);

/** The channel page is closing: the stream goes to the corner if it is playing, else stops. */
export function leave(watched: Watched) {
	if (watching.current !== watched) return;
	const video = watching.stage?.querySelector('video');
	// Paused by the viewer. One still starting counts as playing.
	const paused = !!video && video.paused && video.readyState >= 2;
	// The player shows its error: neither engine could play it.
	const failed = !!watching.stage?.querySelector('[role=alert]');
	const live = watched.channel.live && !watched.channel.ended;
	if (!keepsPlaying({ playing: watched.playing, live, paused, failed })) end(watched);
}

/** Stops the stream: player, socket and chat moderation. */
export function end(watched: Watched) {
	if (watching.current !== watched) return;
	watching.current = null;
	watched.release?.();
	watched.release = undefined;
	watched.chat.stop();
	watched.channel.close();
	watched.stop();
}

/**
 * Puts the player where it belongs. A media element taken out of the page and put back in the
 * same task keeps playing; `moveBefore`, where there is one, keeps even more of its state.
 */
export function place() {
	const target = watching.slot ?? watching.dock;
	const stage = watching.stage;
	if (!target || !stage || stage.parentNode === target) return;
	const move = (target as { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
	if (move && stage.isConnected && target.isConnected) {
		try {
			return move.call(target, stage, null);
		} catch {
			// Not movable this way (e.g. across documents): appended instead.
		}
	}
	target.appendChild(stage);
}

/** The channel page's player area: the player is shown there while the page is open. */
export function slot(node: HTMLElement) {
	untrack(() => {
		watching.slot = node;
		place();
	});
	return () =>
		untrack(() => {
			if (watching.slot !== node) return;
			watching.slot = null;
			// At once, in the same task the page is taken down in, so the video does not pause.
			place();
		});
}

/** The corner, from the root layout. */
export function dock(node: HTMLElement) {
	watching.dock = node;
	untrack(place);
	return () => {
		if (watching.dock === node) watching.dock = null;
	};
}
