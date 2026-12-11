import { STAR_COLLECTION, type RecordWriter } from '@atmo-dev/kit/tangled-data';
import { createRecord, deleteRecord } from '#lib/actions.js';
import { session } from '#lib/state/session.svelte.js';
import { parseAtUri } from '#lib/util/uri.js';

/** Refuses unless `did` is still the account signed in. */
function check(did: string) {
	if (!session.did) throw new Error('Sign in to continue');
	if (session.did !== did) throw new Error('Not allowed');
}

const writers = new Map<string, RecordWriter>();

/**
 * Stars (`org.tangled.feed.star`) in one account's repository, with the app's own client;
 * `transition:generic`, which the app asks for at sign-in, covers them. Kit's Star button
 * writes through this. It writes nothing else, takes back only that account's own stars, and
 * refuses once another account is signed in: a star asked for as one account, whose earlier
 * star Kit was still looking up, never lands in the next. One writer per account, so that the
 * cards are given the same one on every read.
 */
export function writerFor(did: string): RecordWriter {
	let writer = writers.get(did);
	if (!writer)
		writers.set(
			did,
			(writer = {
				async create(collection, record) {
					check(did);
					if (collection !== STAR_COLLECTION) throw new Error('Not allowed');
					const { uri, cid } = await createRecord(collection, record as Record<string, unknown>);
					return { uri, cid };
				},
				async delete(uri) {
					check(did);
					const star = parseAtUri(uri);
					if (star?.repo !== did || star.collection !== STAR_COLLECTION)
						throw new Error('Not allowed');
					await deleteRecord(uri);
				}
			})
		);
	return writer;
}
