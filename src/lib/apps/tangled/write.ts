import { createStarWriter, type RecordWriter } from '@atmo-dev/kit/tangled-data';
import { viewerRecords } from '#lib/apps/viewer-records.js';
import { onAccountChange } from '#lib/state/account-change.js';
import { session } from '#lib/state/session.svelte.js';

const writers = new Map<string, RecordWriter>();
onAccountChange(() => writers.clear());

/** A delayed star lookup must not authorize a write under a subsequent login. */
export function writerFor(did: string): RecordWriter {
	const existing = writers.get(did);
	if (existing) return existing;
	const writer: RecordWriter = createStarWriter(
		viewerRecords(did, () => session.did === did && writers.get(did) === writer)
	);
	writers.set(did, writer);
	return writer;
}
