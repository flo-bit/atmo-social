import type { FlatEventRecord } from '@atmo-dev/kit/events-data';
import { SvelteMap } from 'svelte/reactivity';
import type { LocalAnswer, RsvpStatus } from './api.js';

/*
 * Answers given in this session. The index hears of an answer through the network's stream,
 * a moment after it is written, and this app has no server to tell it sooner. Until then the
 * answer is known here, so the event's page and the reader's own lists show it at once.
 */

/** Long enough for the index to have caught up; after that it is believed again. */
const TRUSTED = 5 * 60_000;

const answers = new SvelteMap<string, LocalAnswer & { at: number }>();
/** Events seen in this session, so that a new answer can be listed without asking for its event. */
const events = new Map<string, FlatEventRecord>();
/** Which event an answer record of the account belongs to, by `did/rkey`. */
const subjects = new Map<string, string>();

export function sawEvent(event: FlatEventRecord) {
	events.set(event.uri, event);
	if (events.size > 200) events.delete(events.keys().next().value!);
}
export const sawAnswer = (did: string, rkey: string, eventUri: string) =>
	void subjects.set(`${did}/${rkey}`, eventUri);

/** An answer was written (`status`) or removed (null). Unknown records are ignored. */
export function noteAnswer(
	did: string,
	rkey: string,
	status: RsvpStatus | null,
	eventUri = subjects.get(`${did}/${rkey}`)
) {
	if (!eventUri) return;
	subjects.set(`${did}/${rkey}`, eventUri);
	answers.set(`${did}\n${eventUri}`, {
		status,
		rkey,
		event: events.get(eventUri),
		at: Date.now()
	});
}

/** The account's recent answer to one event; undefined when none was given here. */
export function localAnswer(did: string | null | undefined, eventUri: string) {
	const found = did ? answers.get(`${did}\n${eventUri}`) : undefined;
	return found && Date.now() - found.at < TRUSTED ? found : undefined;
}

/** The account's recent answers, by event. */
export function localAnswers(did: string): Map<string, LocalAnswer> {
	const found = new Map<string, LocalAnswer>();
	for (const [key, answer] of answers) {
		const [who, uri] = key.split('\n');
		if (who === did && Date.now() - answer.at < TRUSTED) found.set(uri, answer);
	}
	return found;
}
