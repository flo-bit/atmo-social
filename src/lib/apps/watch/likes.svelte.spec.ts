import type { ReviewCardModel } from '@atmo-dev/kit/watch';
import { beforeEach, expect, it, vi } from 'vitest';
import { accountChanged } from '#lib/state/account-change.js';
import { toast } from '#lib/state/toast.svelte.js';
import { likesFor } from './likes.svelte.js';

const api = vi.hoisted(() => ({
	get: vi.fn(),
	post: vi.fn(),
	requestAccount: vi.fn(),
	waitForAuth: async () => {}
}));
vi.mock('#lib/api.js', () => api);
vi.mock('#lib/state/toast.svelte.js', () => ({ toast: vi.fn() }));

const did = 'did:plc:reader';
const author = 'did:plc:author';
const collection = 'social.popfeed.feed.like';
const review = {
	uri: `at://${author}/social.popfeed.feed.review/test`,
	author: { did: author },
	likeCount: 2
} as ReviewCardModel;
const liked = {
	uri: `at://${did}/${collection}/3ldmti2ii3k2s`,
	cid: 'bafytest',
	value: { $type: collection, subjectUri: review.uri }
};

beforeEach(() => {
	accountChanged();
	vi.resetAllMocks();
	api.requestAccount.mockReturnValue(did);
	api.get.mockResolvedValue({ records: [] });
});

it('shares a paged read, recognizes an optional subjectType and deletes only the matched CID', async () => {
	api.get
		.mockResolvedValueOnce({ records: [], cursor: 'next' })
		.mockResolvedValueOnce({ records: [liked] });
	const viewer = likesFor(did);
	await Promise.all([viewer.load(), likesFor(did).load()]);
	expect(api.get).toHaveBeenCalledTimes(2);
	expect(viewer.view(review).viewerLikeUri).toBe(liked.uri);
	expect(await viewer.like(review)).toEqual({ created: false, uri: liked.uri });
	await expect(viewer.unlike(review, `${liked.uri}x`)).rejects.toThrow();
	expect(api.post).not.toHaveBeenCalled();
	api.post.mockRejectedValueOnce(new Error('InvalidSwap'));
	await expect(viewer.unlike(review, liked.uri)).rejects.toThrow('Could not update');
	expect(viewer.view(review)).toMatchObject({ viewerLikeUri: liked.uri, likeCount: 2 });
	await viewer.unlike(review, liked.uri);
	expect(api.post).toHaveBeenLastCalledWith(
		'com.atproto.repo.deleteRecord',
		{
			repo: did,
			collection,
			rkey: '3ldmti2ii3k2s',
			swapRecord: liked.cid
		},
		{ current: expect.any(Function) }
	);
	expect(viewer.view(review)).toMatchObject({ viewerLikeUri: null, likeCount: 1 });
});

it('coalesces clicks on different cards and ignores stale counts and viewer fields', async () => {
	const viewer = likesFor(did);
	await viewer.load();
	api.post.mockImplementation(async (_, { rkey }) => ({
		uri: `at://${did}/${collection}/${rkey}`,
		cid: 'bafylike'
	}));
	const [one, two] = await Promise.all([viewer.like(review), likesFor(did).like(review)]);
	expect(one).toEqual(two);
	expect(api.post).toHaveBeenCalledTimes(1);
	expect(viewer.view({ ...review, viewerLikeUri: 'wrong', likeCount: 12 })).toMatchObject({
		viewerLikeUri: one.uri,
		likeCount: 3
	});
});

it('drops stale writes on switch, including switching back to the same DID', async () => {
	const viewer = likesFor(did);
	await viewer.load();
	api.post.mockImplementation(async (_, { rkey }) => ({
		uri: `at://${did}/${collection}/${rkey}`,
		cid: 'bafylike'
	}));
	const writing = viewer.like(review);
	accountChanged();
	const next = likesFor(did);
	await next.load();
	await expect(writing).rejects.toThrow();
	await expect(viewer.like(review)).rejects.toThrow();
	expect(next.view(review).viewerLikeUri).toBeNull();
	expect(api.post).toHaveBeenCalledTimes(1);
});

it('does not infer absence from a truncated or failed read', async () => {
	api.get.mockResolvedValue({ records: [], cursor: 'more' });
	const viewer = likesFor(did);
	await viewer.load();
	expect(api.get).toHaveBeenCalledTimes(10);
	expect(viewer.available(review)).toBe(false);
	await expect(viewer.like(review)).rejects.toThrow();
	accountChanged();
	api.get.mockRejectedValueOnce(new Error('offline'));
	await likesFor(did).load();
	expect(likesFor(did).available(review)).toBe(false);
	expect(api.post).not.toHaveBeenCalled();
});

it('shares a failure notice and waits one minute before retrying a failed scan', async () => {
	vi.useFakeTimers({ toFake: ['Date'] });
	try {
		const viewer = likesFor(did);
		api.get.mockRejectedValueOnce(new Error('offline'));
		await Promise.all([viewer.load(), viewer.load()]);
		expect(toast).toHaveBeenCalledExactlyOnceWith('Could not load review likes.');
		vi.setSystemTime(Date.now() + 59_999);
		await viewer.load();
		expect(viewer.available(review)).toBe(false);
		expect(api.get).toHaveBeenCalledOnce();
		vi.setSystemTime(Date.now() + 1);
		await viewer.load();
		expect(viewer.available(review)).toBe(true);
		expect(api.get).toHaveBeenCalledTimes(2);
	} finally {
		vi.useRealTimers();
	}
});

it('keeps duplicates, foreign likes and mismatched review authors read-only', async () => {
	for (const uri of [`${liked.uri}x`, liked.uri.replace(did, author)]) {
		accountChanged();
		api.get.mockResolvedValueOnce({ records: [liked, { ...liked, uri }] });
		const viewer = likesFor(did);
		await viewer.load();
		expect(viewer.available(review)).toBe(false);
		await expect(viewer.unlike(review, uri)).rejects.toThrow();
		await expect(
			viewer.like({ ...review, uri: review.uri.replace(author, did) })
		).rejects.toThrow();
	}
	expect(api.post).not.toHaveBeenCalled();
});
