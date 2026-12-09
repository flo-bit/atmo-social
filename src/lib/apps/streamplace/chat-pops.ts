import type { ChatMessage } from '@atmo-dev/kit/streamplace';

/** A chat message shown briefly over the corner player. */
export type Pop = { message: ChatMessage; until: number };

/** How long a message stays, and how many are shown at once. */
export const POP_TIME = 5_000;
export const POP_MAX = 2;

/**
 * Which messages have been dealt with: shown or passed over (`seen`), and those waiting for
 * their sender's check, by when they first came (`waiting`).
 */
export type PopsSeen = { seen: Set<string>; waiting: Map<string, number> };

/** Everything in the chat now counts as seen: only messages that come later are shown. */
export function popsFrom(messages: readonly ChatMessage[]): PopsSeen {
	return { seen: new Set(messages.map((message) => message.uri)), waiting: new Map() };
}

/**
 * The messages to show over the corner player now; `state` is added to. A message waits until
 * the chat's moderation allows its sender (`allows`: `undefined` while not known), and is
 * passed over if that takes longer than it would be shown for, or if the sender is not allowed.
 * A pop whose sender is no longer allowed, or which left the chat (hidden, banned), goes at
 * once. The viewer's own messages, system lines and unsent ones are not shown.
 */
export function nextPops(
	pops: Pop[],
	messages: readonly ChatMessage[],
	state: PopsSeen,
	{
		allows,
		self,
		now,
		time = POP_TIME,
		max = POP_MAX
	}: {
		allows: (did: string) => boolean | undefined;
		self: string | null;
		now: number;
		time?: number;
		max?: number;
	}
): Pop[] {
	const { seen, waiting } = state;
	const present = new Set(messages.map((message) => message.uri));
	const next = pops.filter(
		(pop) =>
			pop.until > now && present.has(pop.message.uri) && allows(pop.message.author.did) === true
	);
	for (const message of messages) {
		const { uri } = message;
		if (seen.has(uri)) continue;
		const since = waiting.get(uri) ?? now;
		const allowed = allows(message.author.did);
		const skip =
			message.system ||
			message.pending ||
			message.deleted ||
			message.author.did === self ||
			allowed === false ||
			// Waited as long as it would have been shown: too late now.
			now - since >= time;
		if (skip) {
			waiting.delete(uri);
			seen.add(uri);
			continue;
		}
		if (allowed === undefined) {
			waiting.set(uri, since);
			continue;
		}
		waiting.delete(uri);
		seen.add(uri);
		next.push({ message, until: now + time });
	}
	for (const uri of waiting.keys()) if (!present.has(uri)) waiting.delete(uri);
	return next.slice(-max);
}

/** When the next of these pops goes, or `undefined` for none. */
export const nextExpiry = (pops: Pop[]) =>
	pops.length ? Math.min(...pops.map((pop) => pop.until)) : undefined;
