import { describe, expect, it } from 'vitest';
import { appsWithRecords } from '../enabled.js';
import { blog } from './index.js';

describe('where Blog is offered on a profile', () => {
	it('needs a publication: mirrored documents alone are not a blog', () => {
		expect(appsWithRecords([blog], ['app.bsky.feed.post', 'site.standard.document'])).toEqual([]);
		expect(appsWithRecords([blog], ['site.standard.publication'])).toEqual([blog]);
		expect(
			appsWithRecords([blog], ['site.standard.document', 'site.standard.publication'])
		).toEqual([blog]);
	});
});
