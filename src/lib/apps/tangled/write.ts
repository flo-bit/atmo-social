import { STAR_COLLECTION, type RecordWriter } from '@atmo-dev/kit/tangled-data';
import { createRecord, deleteRecord } from '#lib/actions.js';
import { session } from '#lib/state/session.svelte.js';
import { parseAtUri } from '#lib/util/uri.js';

/**
 * Stars (`org.tangled.feed.star`) go to the signed-in account's repository with the app's own
 * client; `transition:generic`, which the app asks for at sign-in, covers them. Kit's Star
 * button writes through this. It writes nothing else, and takes back only the signed-in
 * account's own stars.
 */
export const starWriter: RecordWriter = {
	async create(collection, record) {
		if (!session.did) throw new Error('Sign in to continue');
		if (collection !== STAR_COLLECTION) throw new Error('Not allowed');
		const { uri, cid } = await createRecord(collection, record as Record<string, unknown>);
		return { uri, cid };
	},
	async delete(uri) {
		if (!session.did) throw new Error('Sign in to continue');
		const star = parseAtUri(uri);
		if (star?.repo !== session.did || star.collection !== STAR_COLLECTION)
			throw new Error('Not allowed');
		await deleteRecord(uri);
	}
};
