import { beforeEach, describe, expect, it, vi } from 'vitest';
import { starRecord, starRepo, unstarRepo } from '@atmo-dev/kit/tangled-data';

const session = vi.hoisted(() => ({ did: null as string | null }));
vi.mock('#lib/state/session.svelte.js', () => ({ session }));
const actions = vi.hoisted(() => ({ createRecord: vi.fn(), deleteRecord: vi.fn() }));
vi.mock('#lib/actions.js', () => actions);

const { starWriter } = await import('./write.js');

const viewer = 'did:plc:viewerviewerviewerviewer';
const repo = 'did:plc:repo2repo2repo2repo2repo';
const star = `at://${viewer}/org.tangled.feed.star/3kstar`;

beforeEach(() => {
	session.did = viewer;
	actions.createRecord.mockReset().mockResolvedValue({ uri: star, cid: 'bafystar' });
	actions.deleteRecord.mockReset().mockResolvedValue(undefined);
});

describe('starWriter', () => {
	it('stars a repository in the signed-in account’s repository', async () => {
		await expect(starRepo(starWriter, repo)).resolves.toBe(star);
		expect(actions.createRecord).toHaveBeenCalledOnce();
		const [collection, record] = actions.createRecord.mock.calls[0];
		expect(collection).toBe('org.tangled.feed.star');
		expect(record).toEqual({ ...starRecord(repo, record.createdAt) });
		expect(record.subject).toEqual({ $type: 'org.tangled.feed.star#repo', identity: repo });
	});

	it('takes back the signed-in account’s own star', async () => {
		await unstarRepo(starWriter, star);
		expect(actions.deleteRecord).toHaveBeenCalledWith(star);
	});

	it('writes nothing signed out', async () => {
		session.did = null;
		await expect(starRepo(starWriter, repo)).rejects.toThrow('Sign in');
		await expect(unstarRepo(starWriter, star)).rejects.toThrow('Sign in');
		expect(actions.createRecord).not.toHaveBeenCalled();
		expect(actions.deleteRecord).not.toHaveBeenCalled();
	});

	it('writes only stars', async () => {
		await expect(starWriter.create('app.bsky.feed.post', { text: 'hi' })).rejects.toThrow(
			'Not allowed'
		);
		await expect(starWriter.delete(`at://${viewer}/app.bsky.feed.post/3kpost`)).rejects.toThrow(
			'Not allowed'
		);
		expect(actions.createRecord).not.toHaveBeenCalled();
		expect(actions.deleteRecord).not.toHaveBeenCalled();
	});

	it('takes back no other account’s star, also after a switch of account', async () => {
		session.did = 'did:plc:otherotherotherotherothe';
		await expect(starWriter.delete(star)).rejects.toThrow('Not allowed');
		await expect(starWriter.delete('not a uri')).rejects.toThrow('Not allowed');
		expect(actions.deleteRecord).not.toHaveBeenCalled();
	});

	it('rejects when the write fails, so the button takes the star back', async () => {
		actions.createRecord.mockRejectedValueOnce(new Error('Forbidden'));
		await expect(starRepo(starWriter, repo)).rejects.toThrow('Forbidden');
	});
});
