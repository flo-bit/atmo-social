import { isRecordKey } from '@atcute/lexicons/syntax';
import { getRepo, isTangledHost } from '@atmo-dev/kit/tangled-data';
import { loadAccount } from '#lib/apps/blog/api.js';
import { withoutSourceName } from '#lib/apps/tangled/moderation.js';
import { tangledFetch } from '#lib/apps/tangled/reader.js';
import { ATMOSPHERE_COLLECTIONS } from './types.js';

/** A legacy sh.tangled.repo key isn't a slug. Read just that declaration, then ask Kit
 * for its current card. Never enumerate repos or contact an arbitrary PDS or did:web host. */
export async function recommendedRepo(did: string, rkey: string, signal: AbortSignal) {
	if (!/^did:plc:[a-z2-7]{24}$/.test(did)) return null;
	const fetch = tangledFetch();
	const account = await loadAccount(did);
	if (account.did !== did || !isTangledHost(account.pds)) return null;
	const collection = ATMOSPHERE_COLLECTIONS.repo;
	const params = new URLSearchParams({ repo: did, collection, rkey });
	const response = await fetch(
		`${new URL(account.pds).origin}/xrpc/com.atproto.repo.getRecord?${params}`,
		{
			signal,
			redirect: 'error',
			credentials: 'omit'
		}
	);
	if (!response.ok) return null;
	const record = await response.json();
	const value = record?.value;
	if (
		record?.uri !== `at://${did}/${collection}/${rkey}` ||
		value?.$type !== collection ||
		value.visibility === 'private' ||
		typeof value.name !== 'string' ||
		!isRecordKey(value.name)
	)
		return null;
	const repo = await getRepo(did, value.name, { signal, fetch });
	if (
		!repo ||
		repo.owner.did !== did ||
		repo.name !== value.name ||
		(value.repoDid !== undefined && value.repoDid !== repo.did)
	)
		return null;
	// A fork's parent wasn't recommended or moderated for this reader.
	return withoutSourceName(repo);
}
