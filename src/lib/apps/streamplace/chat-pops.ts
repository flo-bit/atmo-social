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
 * its sender has been checked by the chat's moderation (`checked`), and is passed over if that
 * takes longer than it would be shown for. One taken out of the chat since (hidden, banned)
 * goes at once. The viewer's own messages, system lines and unsent ones are not shown.
 */
export function nextPops(
	pops: Pop[],
	messages: readonly ChatMessage[],
	state: PopsSeen,
	{
		checked,
		self,
		now,
		time = POP_TIME,
		max = POP_MAX
	}: {
		checked: (did: string) => boolean;
		self: string | null;
		now: number;
		time?: number;
		max?: number;
	}
): Pop[] {
	const { seen, waiting } = state;
	const present = new Set(messages.map((message) => message.uri));
	const next = pops.filter((pop) => pop.until > now && present.has(pop.message.uri));
	for (const message of messages) {
		const { uri } = message;
		if (seen.has(uri)) continue;
		if (message.system || message.pending || message.deleted || message.author.did === self) {
			seen.add(uri);
			continue;
		}
		if (!checked(message.author.did)) {
			const since = waiting.get(uri) ?? now;
			waiting.set(uri, since);
			if (now - since < time) continue;
			waiting.delete(uri);
			seen.add(uri);
			continue;
		}
		waiting.delete(uri);
		seen.add(uri);
		next.push({ message, until: now + time });
	}
	for (const uri of waiting.keys()) if (!present.has(uri)) waiting.delete(uri);
	return next.filter((pop) => pop.until > now).slice(-max);
}

/** When the next of these pops goes, or `undefined` for none. */
export const nextExpiry = (pops: Pop[]) =>
	pops.length ? Math.min(...pops.map((pop) => pop.until)) : undefined;
