import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { starRecord, starRepo, unstarRepo } from '@atmo-dev/kit/tangled-data';
import { setHandler, settleAuth } from '#lib/api.js';
import { accountChanged } from '#lib/state/account-change.js';
import { writerFor } from './write.js';

const session = vi.hoisted(() => ({ did: null as string | null }));
vi.mock('#lib/state/session.svelte.js', () => ({ session }));
const viewer = 'did:plc:viewerviewerviewerviewer';
const repo = 'did:plc:repo2repo2repo2repo2repo';
const other = 'did:plc:otherotherotherotherothe';
const star = `at://${viewer}/org.tangled.feed.star/3kstar`;
const handle = vi.fn<(path: string, init: RequestInit) => Promise<Response>>();
let starWriter: ReturnType<typeof writerFor>;

beforeEach(() => {
	settleAuth();
	session.did = viewer;
	setHandler({ handle }, viewer);
	starWriter = writerFor(viewer);
	handle.mockImplementation(async () =>
		Response.json({ uri: star, cid: 'bafystar', value: starRecord(repo) })
	);
});
afterEach(() => {
	accountChanged();
	setHandler(null);
	handle.mockReset();
});

describe('writerFor', () => {
	it('stars a repository in the signed-in account’s repository', async () => {
		await expect(starRepo(starWriter, repo)).resolves.toBe(star);
		expect(handle).toHaveBeenCalledOnce();
		const [path, init] = handle.mock.calls[0];
		expect(path).toContain('com.atproto.repo.createRecord');
		const { repo: owner, collection, record } = JSON.parse(init.body as string);
		expect(owner).toBe(viewer);
		expect(collection).toBe('org.tangled.feed.star');
		expect(record).toEqual(starRecord(repo, record.createdAt));
		expect(record.subject).toEqual({ $type: 'org.tangled.feed.star#repo', identity: repo });
	});

	it('takes back the signed-in account’s own star at the verified revision', async () => {
		await unstarRepo(starWriter, star);
		expect(handle.mock.calls[0][0]).toContain('com.atproto.repo.getRecord');
		expect(handle.mock.calls[1][0]).toContain('com.atproto.repo.deleteRecord');
		expect(JSON.parse(handle.mock.calls[1][1].body as string)).toEqual({
			repo: viewer,
			collection: 'org.tangled.feed.star',
			rkey: '3kstar',
			swapRecord: 'bafystar'
		});
	});

	it('refuses a repurposed key, missing CID or mismatched URI on button undo', async () => {
		for (const fresh of [
			{ uri: star, cid: 'moved', value: starRecord(other) },
			{ uri: star, value: starRecord(repo) },
			{ uri: star + 'x', cid: 'other', value: starRecord(repo) }
		]) {
			handle.mockResolvedValueOnce(Response.json(fresh));
			await expect(unstarRepo(starWriter, star, repo)).rejects.toThrow();
		}
		expect(handle).toHaveBeenCalledTimes(3);
		expect(handle.mock.calls.every(([path]) => path.includes('getRecord'))).toBe(true);
	});

	it('writes nothing signed out', async () => {
		session.did = null;
		await expect(starRepo(starWriter, repo)).rejects.toThrow('Account changed');
		await expect(unstarRepo(starWriter, star)).rejects.toThrow('Account changed');
		expect(handle).not.toHaveBeenCalled();
	});

	it('writes only stars', async () => {
		await expect(starWriter.create('app.bsky.feed.post', { text: 'hi' })).rejects.toThrow(
			'Not a star'
		);
		await expect(starWriter.delete(`at://${viewer}/app.bsky.feed.post/3kpost`)).rejects.toThrow(
			'Not your record'
		);
		expect(handle).not.toHaveBeenCalled();
	});

	it('takes back no other account’s star, also after a switch of account', async () => {
		await expect(starWriter.delete(`at://${other}/org.tangled.feed.star/3kstar`)).rejects.toThrow(
			'Not your record'
		);
		await expect(starWriter.delete('not a uri')).rejects.toThrow('Not your record');
		session.did = other;
		setHandler({ handle }, other);
		await expect(starWriter.delete(star)).rejects.toThrow('Account changed');
		await expect(writerFor(other).delete(star)).rejects.toThrow('Not your record');
		expect(handle).not.toHaveBeenCalled();
	});

	it('stars nothing in an account switched to while the star was asked for', async () => {
		const write = writerFor(viewer);
		session.did = other;
		setHandler({ handle }, other);
		await expect(starRepo(write, repo)).rejects.toThrow('Account changed');
		expect(handle).not.toHaveBeenCalled();
		const saved = star.replace(viewer, other);
		handle.mockResolvedValueOnce(Response.json({ uri: saved, cid: 'other' }));
		await expect(starRepo(writerFor(other), repo)).resolves.toBe(saved);
	});

	it('shares a writer only within the same login and checks again after the auth wait', async () => {
		expect(writerFor(viewer)).toBe(starWriter);
		expect(writerFor(other)).not.toBe(starWriter);
		const pending = starRepo(starWriter, repo);
		accountChanged();
		expect(writerFor(viewer)).not.toBe(starWriter);
		await expect(pending).rejects.toThrow('account changed');
		await expect(starRepo(starWriter, repo)).rejects.toThrow('Account changed');
		expect(handle).not.toHaveBeenCalled();
	});

	it('rejects when the write fails, so the button takes the star back', async () => {
		handle.mockResolvedValueOnce(Response.json({ error: 'Forbidden' }, { status: 403 }));
		await expect(starRepo(starWriter, repo)).rejects.toThrow('Forbidden');
	});
});
