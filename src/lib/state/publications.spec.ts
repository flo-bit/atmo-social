import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./session.svelte.js', () => ({
	session: {
		did: 'did:plc:me',
		profile: { did: 'did:plc:me', handle: 'me.test' }
	}
}));
vi.mock('./toast.svelte.js', () => ({ toast: vi.fn() }));
vi.mock('../api.js', async (original) => ({
	...(await original<typeof import('../api.js')>()),
	get: vi.fn(),
	post: vi.fn()
}));

import { ApiError, get, post } from '../api.js';
import { session } from './session.svelte.js';
import {
	clearPublications,
	publications,
	publishText,
	retryPublication
} from './publications.svelte.js';
import { clearShadows, incrementReplies, postState } from './shadow.svelte.js';
import type { AppBskyFeedDefs } from '@atcute/bluesky';

beforeEach(() => {
	clearPublications();
	clearShadows();
	vi.resetAllMocks();
	session.did = 'did:plc:me';
});
const text = { text: 'A small thought', facets: [], languages: ['en'] };

describe('plain-text publishing', () => {
	it('creates an immediate preview and confirms the same post after acknowledgment', async () => {
		let finish!: (value: { uri: string; cid: string }) => void;
		vi.mocked(post).mockReturnValue(
			new Promise((resolve) => {
				finish = resolve;
			}) as any
		);
		const onpost = vi.fn();
		const uri = publishText({ ...text, onpost })!;
		expect(publications.items[0].status).toBe('sending');
		expect(publications.items[0].record.text).toBe(text.text);
		expect(onpost).not.toHaveBeenCalled();
		finish({ uri, cid: 'confirmed-cid' });
		await vi.waitFor(() => expect(publications.items[0].status).toBe('sent'));
		expect(publications.items[0].post.cid).toBe('confirmed-cid');
		expect(onpost).toHaveBeenCalledWith(uri);
	});

	it('checks an ambiguously completed write before retrying, without duplicating it', async () => {
		vi.mocked(post).mockRejectedValue(new Error('Lost response'));
		const uri = publishText(text)!;
		await vi.waitFor(() => expect(publications.items[0].status).toBe('failed'));
		const entry = publications.items[0];
		vi.mocked(get).mockResolvedValue({ uri, cid: 'existing-cid', value: entry.record } as any);
		retryPublication(uri);
		await vi.waitFor(() => expect(entry.status).toBe('sent'));
		expect(post).toHaveBeenCalledTimes(1);
		expect(entry.post.cid).toBe('existing-cid');
	});

	it('retries a missing record using the original key and preserves failures', async () => {
		vi.mocked(post)
			.mockRejectedValueOnce(new Error('Offline'))
			.mockResolvedValueOnce({ cid: 'ok' } as any);
		const uri = publishText(text)!;
		await vi.waitFor(() => expect(publications.items[0].status).toBe('failed'));
		vi.mocked(get).mockRejectedValue(new ApiError('RecordNotFound', undefined, 400));
		retryPublication(uri);
		await vi.waitFor(() => expect(publications.items[0].status).toBe('sent'));
		expect(vi.mocked(post).mock.calls[1][1]).toEqual(vi.mocked(post).mock.calls[0][1]);
	});

	it('does not notify a different account when a write completes late', async () => {
		let finish!: (value: { cid: string }) => void;
		vi.mocked(post).mockReturnValue(
			new Promise((resolve) => {
				finish = resolve;
			}) as any
		);
		const onpost = vi.fn();
		publishText({ ...text, onpost });
		session.did = 'did:plc:someoneelse';
		clearPublications();
		finish({ cid: 'late' });
		await Promise.resolve();
		expect(onpost).not.toHaveBeenCalled();
		expect(publications.items).toEqual([]);
	});

	it('does not double-count acknowledged replies when a fresh server view arrives', () => {
		const post = {
			uri: 'at://did:plc:me/app.bsky.feed.post/root',
			replyCount: 3
		} as unknown as AppBskyFeedDefs.PostView;
		incrementReplies(post);
		incrementReplies(post);
		expect(postState(post).replyCount).toBe(5);
		expect(postState({ ...post, replyCount: 5 }).replyCount).toBe(5);
	});
});
