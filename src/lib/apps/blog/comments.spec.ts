import { describe, expect, it } from 'vitest';
import { ApiError } from '#lib/api.js';
import { commentsPost, loadComments } from './comments.js';

const did = 'did:plc:izttpdp3l6vss5crelt5kcux';
const uri = `at://${did}/app.bsky.feed.post/3kannounce`;

describe('commentsPost', () => {
	it('is the announcement the document names, of its own account', () => {
		expect(commentsPost(did, uri)).toEqual({ uri, did, rkey: '3kannounce' });
	});

	it('is nothing without one, for another account’s post, or for another kind of record', () => {
		expect(commentsPost(did, undefined)).toBeNull();
		expect(commentsPost('did:plc:someoneelse', uri)).toBeNull();
		expect(commentsPost(did, `at://${did}/app.bsky.feed.like/3kannounce`)).toBeNull();
		expect(commentsPost(did, 'https://bsky.app/profile/a/post/b')).toBeNull();
	});
});

describe('loadComments', () => {
	const thread = (type: string) => ({ thread: { $type: `app.bsky.feed.defs#${type}` } });

	it('gives the thread', async () => {
		const found = thread('threadViewPost');
		expect(await loadComments(async () => found)).toBe(found);
	});

	it('gives nothing for a deleted or blocked announcement, without an error', async () => {
		expect(await loadComments(async () => thread('notFoundPost'))).toBeNull();
		expect(await loadComments(async () => thread('blockedPost'))).toBeNull();
		expect(
			await loadComments(async () => {
				throw new ApiError('NotFound', 'Post not found', 400);
			})
		).toBeNull();
	});

	it('passes every other failure on, to be tried again', async () => {
		await expect(
			loadComments(async () => {
				throw new ApiError('InternalServerError', 'Down', 500);
			})
		).rejects.toThrow('Down');
		await expect(
			loadComments(async () => {
				throw new TypeError('Failed to fetch');
			})
		).rejects.toThrow();
	});
});
