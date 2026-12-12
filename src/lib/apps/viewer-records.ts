import { get, post, requestAccount } from '#lib/api.js';

type Target = { repo: string; collection: string };

/** Kit owns the record formats and verification. Social owns the login and transport. */
export function viewerRecords(did: string, active: () => boolean, listTimeout?: number) {
	const current = () => active() && requestAccount() === did;
	return {
		did,
		current,
		list: (input: Target & { limit: number; cursor?: string }) =>
			get('com.atproto.repo.listRecords', input, {
				current,
				signal: listTimeout ? AbortSignal.timeout(listTimeout) : undefined
			}),
		get: (input: Target & { rkey: string }) =>
			get('com.atproto.repo.getRecord', input, { current }),
		create: (input: Target & { record: unknown; rkey?: string }) =>
			post('com.atproto.repo.createRecord', input, { current }),
		delete: (input: Target & { rkey: string; swapRecord: string }) =>
			post('com.atproto.repo.deleteRecord', input, { current })
	};
}
