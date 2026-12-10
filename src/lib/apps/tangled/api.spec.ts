import { describe, expect, it } from 'vitest';
import { readStrings } from './api.js';

const did = 'did:plc:257wekqxg4hyapkq6k47igmp';
const listed = (rkey: string, value: Record<string, unknown>, who = did) => ({
	uri: `at://${who}/org.tangled.snippet.string/${rkey}`,
	cid: 'bafyreichj7z3qhiqwea42ilsqewdoqkqpr4wyhit5xdpq3ue67cbowrphe',
	value: { $type: 'org.tangled.snippet.string', ...value }
});

describe('readStrings', () => {
	it('reads Tangled’s list of an account’s snippets, in its order', () => {
		const body = {
			items: [
				listed('3mtk3ro2mpm22', {
					createdAt: '2026-08-20T20:33:37.000000Z',
					description: 'subdomain api',
					snippet: { name: 'server.ts', content: { $type: 'blob' } }
				}),
				listed('3mnz57qag3s22', {
					createdAt: '2026-06-11T11:38:09.000000Z',
					snippet: { name: 'coffee.rs' }
				})
			],
			cursor: '000653f8cb5b0a400000c874'
		};
		expect(readStrings(body, did, 'flo-bit.dev')).toEqual({
			items: [
				{
					uri: `at://${did}/org.tangled.snippet.string/3mtk3ro2mpm22`,
					rkey: '3mtk3ro2mpm22',
					name: 'server.ts',
					description: 'subdomain api',
					createdAt: '2026-08-20T20:33:37.000000Z',
					url: 'https://tangled.org/strings/flo-bit.dev/3mtk3ro2mpm22'
				},
				{
					uri: `at://${did}/org.tangled.snippet.string/3mnz57qag3s22`,
					rkey: '3mnz57qag3s22',
					name: 'coffee.rs',
					createdAt: '2026-06-11T11:38:09.000000Z',
					url: 'https://tangled.org/strings/flo-bit.dev/3mnz57qag3s22'
				}
			],
			cursor: '000653f8cb5b0a400000c874'
		});
	});

	it('links by DID without a handle, and ends without a cursor', () => {
		const page = readStrings({ items: [listed('3abc', { snippet: {} })] }, did);
		expect(page.items[0]).toMatchObject({
			name: 'snippet',
			url: `https://tangled.org/strings/${did}/3abc`
		});
		expect(page.cursor).toBeUndefined();
	});

	it('keeps only the account’s own snippets, and nothing malformed', () => {
		const body = {
			items: [
				listed('3abc', { snippet: { name: 'a.ts' } }, 'did:plc:someoneelsesomeoneelse'),
				{ uri: 42 },
				null,
				{ uri: `at://${did}/org.tangled.snippet.string` },
				listed('3def', { snippet: { name: 'b.ts' } })
			]
		};
		expect(readStrings(body, did).items.map((item) => item.name)).toEqual(['b.ts']);
		expect(readStrings(null, did)).toEqual({ items: [] });
		expect(readStrings({ items: 'nope' }, did)).toEqual({ items: [] });
	});
});
