// A pretend chat service for browser tests: conversations, messages and the event log are
// kept here, in Node, and every request the app makes is answered from them. No real
// account, credentials or remote writes are used.
import * as lexicons from '@atcute/bluesky';
import { safeParse } from '@atcute/lexicons/validations';
import { chromium } from 'playwright';

export const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
export const me = { did: 'did:plc:me', handle: 'me.test', displayName: 'Me' };
export const ada = { did: 'did:plc:ada', handle: 'ada.test', displayName: 'Ada' };
export const ben = { did: 'did:plc:ben', handle: 'ben.test', displayName: 'Ben' };
export const cleo = { did: 'did:plc:cleo', handle: 'cleo.test', displayName: 'Cleo' };
export const dan = { did: 'did:plc:dan', handle: 'dan.test', displayName: 'Dan' };
/** Blocked by the fixture account, and one who blocks it. */
export const eve = {
	did: 'did:plc:eve',
	handle: 'eve.test',
	displayName: 'Eve',
	viewer: { blocking: 'at://did:plc:me/app.bsky.graph.block/eve' }
};
export const fay = {
	did: 'did:plc:fay',
	handle: 'fay.test',
	displayName: 'Fay',
	viewer: { blockedBy: true }
};
export const people = [me, ada, ben, cleo, dan, eve, fay];

const T = 'chat.bsky.convo.defs#';

/** `chat.bsky.convo.getLog` → the lexicon's schema, as `@atcute/bluesky` exports it. */
const schemaOf = (nsid) =>
	lexicons[
		nsid
			.split('.')
			.map((part) => part[0].toUpperCase() + part.slice(1))
			.join('')
	]?.mainSchema;
const unwrap = (schema) => (schema?.type === 'optional' ? schema.wrapped : schema);
const describe = (result) => {
	try {
		return result.message ?? JSON.stringify(result.issues ?? result);
	} catch {
		return 'invalid';
	}
};

/**
 * What the lexicon says about a request, as a real service would check it: the method
 * exists and is called the right way, query parameters have the right names and types, and
 * the body has the right shape. Returns what is wrong, or nothing.
 */
export function checkRequest(nsid, method, params, input) {
	const schema = schemaOf(nsid);
	if (!schema) return `${nsid}: no such method in the lexicons`;
	const wanted = schema.type === 'xrpc_query' ? 'GET' : 'POST';
	if (method && method !== wanted) return `${nsid}: ${method}, expected ${wanted}`;
	const shape = schema.params?.shape ?? {};
	const values = {};
	for (const key of new Set(params.keys())) {
		const field = unwrap(shape[key]);
		if (!field) return `${nsid}: unknown parameter "${key}"`;
		const all = params.getAll(key);
		if (field.type === 'array') values[key] = all;
		else if (all.length > 1) return `${nsid}: "${key}" given ${all.length} times`;
		else if (field.type === 'integer')
			values[key] = /^-?\d+$/.test(all[0]) ? Number(all[0]) : all[0];
		else if (field.type === 'boolean')
			values[key] = all[0] === 'true' ? true : all[0] === 'false' ? false : all[0];
		else values[key] = all[0];
	}
	if (schema.params) {
		const result = safeParse(schema.params, values);
		if (!result.ok) return `${nsid}: parameters ${describe(result)}`;
	}
	if (wanted === 'GET') return input === undefined ? undefined : `${nsid}: a query with a body`;
	const body = schema.input?.schema;
	if (!body) return;
	if (input === null || typeof input !== 'object') return `${nsid}: no JSON body`;
	const known = body.shape ?? {};
	for (const key of Object.keys(input))
		if (!(key in known)) return `${nsid}: unknown field "${key}"`;
	const result = safeParse(body, input);
	if (!result.ok) return `${nsid}: body ${describe(result)}`;
}
/** Whether an answer has the shape the lexicon promises. */
export function checkResponse(nsid, body) {
	const output = schemaOf(nsid)?.output?.schema;
	if (!output) return;
	const result = safeParse(output, body);
	if (!result.ok) return `${nsid}: response ${describe(result)}`;
}
const minutesAgo = (n) => new Date(Date.now() - n * 60_000).toISOString();

export class FakeChat {
	#rev = 1000;
	convos = new Map();
	messages = new Map();
	members = new Map();
	joinRequests = new Map();
	log = [];
	/** Every request, as `nsid` strings, in order. */
	calls = [];
	/** The same with parameters and time. */
	requests = [];
	/** Procedures named here answer with a server error. */
	failing = new Set();
	/** Every request fails, as when the network is down. */
	down = false;
	/** Procedures named here are carried out, but their answer never arrives. */
	lost = new Set();
	/** Requests that do not follow the lexicons, and answers that would not. */
	invalid = [];
	/** `getLog` without a cursor names no place in the log, as an older service might. */
	noCursor = false;
	/** Cursors older than this revision are refused, as expired ones would be. */
	expired = '';
	/** Every cursor is refused, whatever its age. */
	expireAll = false;
	/** How many events one `getLog` answer holds. */
	logPage = 50;
	/** Until this moment (ms), methods named here answer 429 with a Retry-After. */
	limited = { until: 0, methods: new Set(), retryAfter: 0 };
	/** The service's own unread count also counts muted chats, unlike the app's. */
	countsMuted = false;
	/** Leave `kind.role` out of members, as the conversation views may. */
	noRoles = false;

	/** Refuse the next `seconds` of requests to these methods. */
	limit(seconds, ...methods) {
		this.limited = {
			until: Date.now() + seconds * 1000,
			methods: new Set(methods),
			retryAfter: seconds
		};
	}
	/** Every cursor handed out so far stops being accepted. */
	expire() {
		this.expired = this.rev();
	}

	rev() {
		// Fixed width, so revisions compare as strings.
		return String(++this.#rev).padStart(13, '0');
	}

	direct(id, other, { status = 'accepted', muted = false } = {}) {
		this.convos.set(id, {
			id,
			rev: this.rev(),
			members: [me, other],
			kind: { $type: `${T}directConvo` },
			status,
			muted,
			unreadCount: 0
		});
		this.messages.set(id, []);
		this.members.set(id, [me, other]);
		return id;
	}

	group(id, name, members, owner = me) {
		const role = (p) => ({
			...p,
			kind: {
				$type: 'chat.bsky.actor.defs#groupConvoMember',
				role: p.did === owner.did ? 'owner' : 'standard'
			}
		});
		const all = [me, ...members].map(role);
		this.convos.set(id, {
			id,
			rev: this.rev(),
			// As the service does: only a few members come with the conversation. Whether they
			// carry their role there is not known; `noRoles` leaves it to the member list.
			members: all.slice(0, 3).map((m) => (this.noRoles ? { ...m, kind: undefined } : m)),
			kind: {
				$type: `${T}groupConvo`,
				name,
				createdAt: minutesAgo(600),
				lockStatus: 'unlocked',
				lockStatusModerationOverride: false,
				memberCount: all.length,
				memberLimit: 100
			},
			status: 'accepted',
			muted: false,
			unreadCount: 0
		});
		this.messages.set(id, []);
		this.members.set(id, all);
		return id;
	}

	#touch(id, patch) {
		const convo = { ...this.convos.get(id), ...patch, rev: this.rev() };
		this.convos.set(id, convo);
		return convo;
	}

	/** A message arrives, or is sent. `quiet` keeps it out of the event log (old history). */
	say(id, from, text, { ago = 0, quiet = false, replyTo, facets, embed } = {}) {
		const convo = this.convos.get(id);
		const list = this.messages.get(id);
		const message = {
			$type: `${T}messageView`,
			id: `m${this.#rev + 1}`,
			rev: '',
			text,
			facets,
			embed,
			replyTo,
			sender: { did: from.did },
			sentAt: minutesAgo(ago)
		};
		const updated = this.#touch(id, {
			// As the service does: whoever wrote last comes with the conversation.
			members: convo.members.some((m) => m.did === from.did)
				? convo.members
				: [...convo.members, this.members.get(id).find((m) => m.did === from.did) ?? from],
			lastMessage: message,
			unreadCount: from.did === me.did ? convo.unreadCount : convo.unreadCount + 1
		});
		message.rev = updated.rev;
		updated.lastMessage = message;
		list.push(message);
		if (!quiet)
			this.log.push({
				$type: `${T}logCreateMessage`,
				convoId: id,
				rev: updated.rev,
				message,
				relatedProfiles: [from]
			});
		return message;
	}

	react(id, messageId, from, value, remove = false) {
		const list = this.messages.get(id);
		const index = list.findIndex((m) => m.id === messageId);
		const before = list[index];
		const reactions = (before.reactions ?? []).filter(
			(r) => !(r.value === value && r.sender.did === from.did)
		);
		const reaction = { value, sender: { did: from.did }, createdAt: new Date().toISOString() };
		if (!remove) reactions.push(reaction);
		const rev = this.#touch(id, {}).rev;
		const message = { ...before, reactions, rev };
		list[index] = message;
		this.log.push({
			$type: `${T}${remove ? 'logRemoveReaction' : 'logAddReaction'}`,
			convoId: id,
			rev,
			message,
			reaction,
			relatedProfiles: [from]
		});
		return message;
	}

	/** A message carrying an invitation to another group. */
	invite(id, from, { name = 'Climbing', requireApproval = false, memberCount = 12 } = {}) {
		return this.say(id, from, 'Join us', {
			quiet: true,
			embed: {
				$type: 'chat.bsky.embed.joinLink#view',
				joinLinkPreview: {
					$type: 'chat.bsky.group.defs#joinLinkPreviewView',
					code: 'climb1',
					convoId: 'climbing',
					joinRule: 'anyone',
					memberCount,
					memberLimit: 100,
					name,
					owner: from,
					requireApproval
				}
			}
		});
	}

	/** A line such as "Ada added Dan". */
	system(id, kind, data, related = []) {
		const convo = this.convos.get(id);
		const message = {
			$type: `${T}systemMessageView`,
			id: `m${this.#rev + 1}`,
			rev: '',
			sentAt: new Date().toISOString(),
			data: { $type: `${T}systemMessageData${kind}`, ...data }
		};
		const updated = this.#touch(id, { lastMessage: message, unreadCount: convo.unreadCount });
		message.rev = updated.rev;
		this.messages.get(id).push(message);
		this.log.push({
			$type: `${T}log${kind}`,
			convoId: id,
			rev: updated.rev,
			message,
			relatedProfiles: related
		});
		return message;
	}

	addMember(id, by, who) {
		const convo = this.convos.get(id);
		const entry = {
			...who,
			kind: { $type: 'chat.bsky.actor.defs#groupConvoMember', role: 'standard' }
		};
		this.members.set(id, [...this.members.get(id), entry]);
		this.convos.set(id, {
			...convo,
			kind: { ...convo.kind, memberCount: convo.kind.memberCount + 1 }
		});
		return this.system(
			id,
			'AddMember',
			{ member: { did: who.did }, addedBy: { did: by.did }, role: 'standard' },
			[by, who]
		);
	}

	removeMember(id, by, who, left = false) {
		const convo = this.convos.get(id);
		this.members.set(
			id,
			this.members.get(id).filter((m) => m.did !== who.did)
		);
		this.convos.set(id, {
			...convo,
			members: convo.members.filter((m) => m.did !== who.did),
			kind: { ...convo.kind, memberCount: convo.kind.memberCount - 1 }
		});
		return left
			? this.system(id, 'MemberLeave', { member: { did: who.did } }, [who])
			: this.system(id, 'RemoveMember', { member: { did: who.did }, removedBy: { did: by.did } }, [
					by,
					who
				]);
	}

	#counts() {
		const unread = (status) =>
			[...this.convos.values()].filter(
				(c) =>
					c.status === status &&
					(this.countsMuted || !c.muted) &&
					(c.unreadCount > 0 || (c.kind.unreadJoinRequestCount ?? 0) > 0)
			).length;
		return { unreadAcceptedConvos: unread('accepted'), unreadRequestConvos: unread('request') };
	}

	/** Answer one request: `[body, status, headers]`, checked against the lexicons both ways. */
	handle(nsid, params, input, method) {
		this.calls.push(nsid);
		this.requests.push({ nsid, params: params.toString(), at: Date.now() });
		const wrong = checkRequest(nsid, method, params, input);
		if (wrong) {
			this.invalid.push(wrong);
			return [{ error: 'InvalidRequest', message: wrong }, 400];
		}
		if (Date.now() < this.limited.until && this.limited.methods.has(nsid))
			return [
				{ error: 'RateLimitExceeded', message: 'Rate Limit Exceeded' },
				429,
				{ 'retry-after': String(this.limited.retryAfter) }
			];
		const answer = this.answer(nsid, params, input);
		if ((answer[1] ?? 200) < 300) {
			// Through JSON, as it travels: fields left undefined are not there.
			const drift = checkResponse(nsid, JSON.parse(JSON.stringify(answer[0])));
			if (drift) this.invalid.push(drift);
		}
		return answer;
	}

	answer(nsid, params, input) {
		const error = (name, status = 400) => [{ error: name, message: name }, status];
		if (this.down || this.failing.has(nsid)) return error('InternalServerError', 500);
		const id = params.get('convoId') ?? input?.convoId;
		const convo = id ? this.convos.get(id) : undefined;
		const need = () => (convo ? undefined : error('InvalidConvo'));
		switch (nsid) {
			case 'chat.bsky.convo.getUnreadCounts':
				return [this.#counts()];
			case 'chat.bsky.convo.listConvos': {
				const status = params.get('status');
				const convos = [...this.convos.values()]
					.filter((c) => !status || c.status === status)
					.sort((a, b) => (a.rev < b.rev ? 1 : -1));
				return [{ convos }];
			}
			case 'chat.bsky.convo.getConvo':
				return need() ?? [{ convo }];
			case 'chat.bsky.convo.getConvoForMembers': {
				const dids = params.getAll('members');
				const hit = [...this.convos.values()].find(
					(c) =>
						c.kind.$type === `${T}directConvo` &&
						dids.every((d) => c.members.some((m) => m.did === d))
				);
				if (hit) return [{ convo: hit }];
				const other = people.find((p) => p.did === dids[0]);
				const made = this.direct(`new-${dids[0].split(':').pop()}`, other);
				this.log.push({
					$type: `${T}logBeginConvo`,
					convoId: made,
					rev: this.convos.get(made).rev
				});
				return [{ convo: this.convos.get(made) }];
			}
			case 'chat.bsky.convo.getConvoMembers':
				return need() ?? [{ members: this.members.get(id) }];
			case 'chat.bsky.convo.getMessages': {
				if (!convo) return error('InvalidConvo');
				const all = [...this.messages.get(id)].reverse();
				const limit = Number(params.get('limit') ?? 50);
				const start = Number(params.get('cursor') ?? 0);
				const page = all.slice(start, start + limit);
				return [
					{
						messages: page,
						cursor: start + limit < all.length ? String(start + limit) : undefined,
						relatedProfiles: this.members.get(id)
					}
				];
			}
			case 'chat.bsky.convo.getLog': {
				const cursor = params.get('cursor');
				// Where the log ends now: a place it will accept.
				const end = this.log.at(-1)?.rev ?? String(this.#rev).padStart(13, '0');
				const last = end > this.expired ? end : this.expired;
				if (cursor === null) return [this.noCursor ? { logs: [] } : { logs: [], cursor: last }];
				// An empty cursor is not a place in the log. Nothing should ever send one.
				if (cursor === '') {
					this.invalid.push('chat.bsky.convo.getLog: empty cursor');
					return [{ logs: this.log.slice(0, this.logPage), cursor: last }];
				}
				if (this.expireAll || cursor < this.expired) return error('InvalidRequest');
				const logs = this.log.filter((entry) => entry.rev > cursor).slice(0, this.logPage);
				return [{ logs, cursor: logs.at(-1)?.rev ?? cursor }];
			}
			case 'chat.bsky.convo.updateRead': {
				if (!convo) return error('InvalidConvo');
				const updated = this.#touch(id, { unreadCount: 0 });
				this.log.push({
					$type: `${T}logReadMessage`,
					convoId: id,
					rev: updated.rev,
					message: updated.lastMessage
				});
				return [{ convo: updated }];
			}
			case 'chat.bsky.convo.sendMessage': {
				if (!convo) return error('InvalidConvo');
				const replied = input.message.replyTo
					? this.messages.get(id).find((m) => m.id === input.message.replyTo.messageId)
					: undefined;
				return [
					this.say(id, me, input.message.text, {
						facets: input.message.facets,
						replyTo: replied && { ...replied, replyTo: undefined }
					})
				];
			}
			case 'chat.bsky.convo.addReaction':
			case 'chat.bsky.convo.removeReaction': {
				if (!convo) return error('InvalidConvo');
				const remove = nsid.endsWith('removeReaction');
				const target = this.messages.get(id).find((m) => m.id === input.messageId);
				const mine = (target.reactions ?? []).filter((r) => r.sender.did === me.did);
				if (!remove && mine.length >= 5 && !mine.some((r) => r.value === input.value))
					return error('ReactionLimitReached');
				return [{ message: this.react(id, input.messageId, me, input.value, remove) }];
			}
			case 'chat.bsky.convo.deleteMessageForSelf': {
				if (!convo) return error('InvalidConvo');
				const list = this.messages.get(id);
				const target = list.find((m) => m.id === input.messageId);
				this.messages.set(
					id,
					list.filter((m) => m !== target)
				);
				const rev = this.#touch(id, { lastMessage: this.messages.get(id).at(-1) }).rev;
				const deleted = {
					$type: `${T}deletedMessageView`,
					id: target.id,
					rev,
					sender: target.sender,
					sentAt: target.sentAt
				};
				this.log.push({ $type: `${T}logDeleteMessage`, convoId: id, rev, message: deleted });
				return [deleted];
			}
			case 'chat.bsky.convo.acceptConvo': {
				if (!convo) return error('InvalidConvo');
				const updated = this.#touch(id, { status: 'accepted' });
				this.log.push({ $type: `${T}logAcceptConvo`, convoId: id, rev: updated.rev });
				return [{ rev: updated.rev }];
			}
			case 'chat.bsky.convo.muteConvo':
			case 'chat.bsky.convo.unmuteConvo': {
				if (!convo) return error('InvalidConvo');
				const muted = nsid.endsWith('.muteConvo');
				const updated = this.#touch(id, { muted });
				this.log.push({
					$type: `${T}${muted ? 'logMuteConvo' : 'logUnmuteConvo'}`,
					convoId: id,
					rev: updated.rev
				});
				return [{ convo: updated }];
			}
			case 'chat.bsky.convo.lockConvo':
			case 'chat.bsky.convo.unlockConvo': {
				if (!convo) return error('InvalidConvo');
				const locked = nsid.endsWith('.lockConvo');
				this.convos.set(id, {
					...convo,
					kind: { ...convo.kind, lockStatus: locked ? 'locked' : 'unlocked' }
				});
				this.system(
					id,
					locked ? 'LockConvo' : 'UnlockConvo',
					{ [locked ? 'lockedBy' : 'unlockedBy']: { did: me.did } },
					[me]
				);
				return [{ convo: this.convos.get(id) }];
			}
			case 'chat.bsky.convo.leaveConvo': {
				if (!convo) return error('InvalidConvo');
				this.convos.delete(id);
				const rev = this.rev();
				this.log.push({ $type: `${T}logLeaveConvo`, convoId: id, rev });
				return [{ convoId: id, rev }];
			}
			case 'chat.bsky.group.createGroup': {
				const made = this.group(
					`group-${this.#rev}`,
					input.name,
					people.filter((p) => input.members.includes(p.did))
				);
				this.log.push({
					$type: `${T}logBeginConvo`,
					convoId: made,
					rev: this.convos.get(made).rev
				});
				return [{ convo: this.convos.get(made) }];
			}
			case 'chat.bsky.group.editGroup': {
				if (!convo) return error('InvalidConvo');
				const oldName = convo.kind.name;
				this.convos.set(id, { ...convo, kind: { ...convo.kind, name: input.name } });
				this.system(id, 'EditGroup', { oldName, newName: input.name });
				return [{ convo: this.convos.get(id) }];
			}
			case 'chat.bsky.group.addMembers': {
				if (!convo) return error('InvalidConvo');
				const added = people.filter((p) => input.members.includes(p.did));
				for (const who of added) this.addMember(id, me, who);
				return [{ convo: this.convos.get(id), addedMembers: added }];
			}
			case 'chat.bsky.group.removeMembers': {
				if (!convo) return error('InvalidConvo');
				for (const did of input.members)
					this.removeMember(
						id,
						me,
						people.find((p) => p.did === did)
					);
				return [{ convo: this.convos.get(id) }];
			}
			case 'chat.bsky.group.requestJoin':
				return [{ status: 'pending' }];
			case 'chat.bsky.group.listJoinRequests':
				return [{ requests: this.joinRequests.get(id) ?? [] }];
			case 'chat.bsky.group.updateJoinRequestsRead': {
				if (!convo) return error('InvalidConvo');
				const updated = this.#touch(id, { kind: { ...convo.kind, unreadJoinRequestCount: 0 } });
				this.log.push({ $type: `${T}logReadJoinRequests`, convoId: id, rev: updated.rev });
				return [{}];
			}
			case 'chat.bsky.group.approveJoinRequest':
			case 'chat.bsky.group.rejectJoinRequest': {
				if (!convo) return error('InvalidConvo');
				const who = people.find((p) => p.did === input.member);
				this.joinRequests.set(
					id,
					(this.joinRequests.get(id) ?? []).filter((r) => r.requestedBy.did !== who.did)
				);
				const kind = this.convos.get(id).kind;
				this.convos.set(id, {
					...this.convos.get(id),
					kind: { ...kind, joinRequestCount: Math.max(0, (kind.joinRequestCount ?? 1) - 1) }
				});
				if (nsid.endsWith('approveJoinRequest')) {
					const entry = {
						...who,
						kind: { $type: 'chat.bsky.actor.defs#groupConvoMember', role: 'standard' }
					};
					this.members.set(id, [...this.members.get(id), entry]);
					const now = this.convos.get(id);
					this.convos.set(id, {
						...now,
						kind: { ...now.kind, memberCount: now.kind.memberCount + 1 }
					});
					this.system(
						id,
						'MemberJoin',
						{ member: { did: who.did }, approvedBy: { did: me.did }, role: 'standard' },
						[who, me]
					);
				}
				return [{ convo: this.convos.get(id) }];
			}
			case 'chat.bsky.group.createJoinLink':
			case 'chat.bsky.group.enableJoinLink':
			case 'chat.bsky.group.disableJoinLink': {
				if (!convo) return error('InvalidConvo');
				const joinLink = {
					code: 'abc123',
					createdAt: new Date().toISOString(),
					joinRule: 'anyone',
					requireApproval: true,
					...convo.kind.joinLink,
					enabledStatus: nsid.endsWith('disableJoinLink') ? 'disabled' : 'enabled'
				};
				this.#touch(id, { kind: { ...convo.kind, joinLink } });
				return [{ joinLink }];
			}
		}
		return error('MethodNotImplemented', 501);
	}
}

/** Paces for tests, where waiting half a minute for the list would only cost time. */
export const QUICK = { list: 3000, elsewhere: 3000 };

/**
 * The app, signed in as the fixture account, talking to `chat`. `pace` replaces some of the
 * poller's paces (`{}` keeps the real ones); `resyncEvery` its periodic re-read.
 */
export async function openChat(
	chat,
	{ mobile = false, scheme = 'dark', touch = false, pace = QUICK, resyncEvery } = {}
) {
	const browser = await chromium.launch();
	const context = await browser.newContext({
		viewport: mobile ? { width: 390, height: 844 } : { width: 1200, height: 900 },
		hasTouch: touch || mobile,
		colorScheme: scheme,
		serviceWorkers: 'block'
	});
	const errors = [];
	const json = (route, body, status = 200) =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
	// Nothing leaves the machine but the emoji picker's public data file: the fixture account
	// does not exist anywhere. (Registered first: later routes are asked first.)
	await context.route(
		/^https:\/\/(?!public\.api\.bsky\.app|fixture\.invalid|cdn\.jsdelivr\.net)/,
		(route) => route.fulfill({ status: 404, body: '' })
	);
	await context.route(
		/https:\/\/(public\.api\.bsky\.app|fixture\.invalid)\/xrpc\//,
		async (route) => {
			const request = route.request();
			const url = new URL(request.url());
			const nsid = url.pathname.split('/').at(-1);
			if (nsid.startsWith('chat.bsky.')) {
				if (chat.down) return route.abort('internetdisconnected');
				// Handled, and the answer lost on its way back.
				if (chat.lost.has(nsid)) {
					chat.handle(nsid, url.searchParams, request.postDataJSON(), request.method());
					return route.abort('connectionreset');
				}
				let input;
				try {
					input = request.postDataJSON() ?? undefined;
				} catch {
					/* no body */
				}
				const [body, status, headers] = chat.handle(
					nsid,
					url.searchParams,
					input,
					request.method()
				);
				return route.fulfill({
					status: status ?? 200,
					contentType: 'application/json',
					headers: {
						...headers,
						'access-control-allow-origin': '*',
						// Readable across origins, as the service's are.
						'access-control-expose-headers': 'retry-after, ratelimit-reset'
					},
					body: JSON.stringify(body)
				});
			}
			if (nsid === 'app.bsky.actor.getProfile')
				return json(
					route,
					people.find((p) => p.did === url.searchParams.get('actor')) ?? people[1]
				);
			if (nsid === 'app.bsky.actor.getPreferences') return json(route, { preferences: [] });
			if (nsid === 'app.bsky.labeler.getServices') return json(route, { views: [] });
			if (nsid === 'app.bsky.notification.getUnreadCount') return json(route, { count: 0 });
			if (nsid.startsWith('app.bsky.actor.searchActors')) {
				const q = (url.searchParams.get('q') ?? '').toLowerCase();
				return json(route, {
					actors: people.filter((p) => p !== me && p.handle.includes(q))
				});
			}
			if (nsid === 'app.bsky.feed.getTimeline' || nsid === 'app.bsky.feed.getFeed')
				return json(route, { feed: [] });
			return json(route, {});
		}
	);

	/** One tab of the app. Tabs of one browser share storage, locks and channels. */
	const tab = async () => {
		const page = await context.newPage();
		page.on('pageerror', (error) => errors.push(String(error)));
		await page.goto(`${base}/settings`);
		await page.waitForFunction(() => document.querySelector('main')?.textContent.trim());
		await page.evaluate(
			async ([me, pace, resyncEvery]) => {
				const load = (path) => {
					const url = performance
						.getEntriesByType('resource')
						.map((r) => r.name)
						.find((url) => new URL(url).pathname === path);
					return url ? import(/* @vite-ignore */ url) : undefined;
				};
				const { auth } = await load('/src/lib/atproto.ts');
				await auth.init();
				const { session } = await load('/src/lib/state/session.svelte.ts');
				const { parsePrefs } = await load('/src/lib/state/prefs.ts');
				const { setHandler, settleAuth } = await load('/src/lib/api.ts');
				setHandler(
					{
						handle: (pathname, init) => fetch(new URL(pathname, 'https://fixture.invalid'), init)
					},
					me.did
				);
				settleAuth();
				session.did = me.did;
				session.profile = me;
				session.prefs = parsePrefs([
					{
						$type: 'app.bsky.actor.defs#savedFeedsPrefV2',
						items: [{ id: 'timeline', type: 'timeline', value: 'following', pinned: true }]
					}
				]);
				session.ready = session.prefsReady = true;
				// What signing in does: unread counts, and the chat poller where there is one.
				void session.pollUnread();
				const store = await load('/src/lib/chat/store.svelte.ts');
				if (store?.chat.pace) Object.assign(store.chat.pace, pace);
				if (store && resyncEvery) store.chat.resyncEvery = resyncEvery;
				store?.chat.start();
			},
			[me, pace, resyncEvery]
		);
		// By address: an unread count is part of a link's name.
		const nav = (name) =>
			page.locator(`a[href="${name === 'Home' ? '/' : '/messages'}"]:visible`).first();
		return {
			page,
			/** The conversation list, reached as a reader would. */
			async list() {
				await nav('Messages').click();
				await page.getByRole('heading', { name: 'Messages' }).waitFor();
			},
			async convo(id) {
				if (!new URL(page.url()).pathname.startsWith('/messages')) await nav('Messages').click();
				await page.locator(`a[href="/messages/${id}"]`).click();
				await page
					.getByRole('textbox', { name: 'Message', exact: true })
					.or(page.getByText('Accept'))
					.first()
					.waitFor();
			},
			home: () => nav('Home').click(),
			badge: () =>
				page.evaluate(async () => {
					const url = performance
						.getEntriesByType('resource')
						.map((r) => r.name)
						.find((url) => new URL(url).pathname === '/src/lib/state/session.svelte.ts');
					return (await import(/* @vite-ignore */ url)).session.unreadMessages;
				}),
			/** As when the tab is put in the background, or brought back. */
			hide: (hidden) =>
				page.evaluate((hidden) => {
					Object.defineProperty(document, 'visibilityState', {
						configurable: true,
						get: () => (hidden ? 'hidden' : 'visible')
					});
					document.dispatchEvent(new Event('visibilitychange'));
				}, hidden),
			/** As when another window takes the keyboard, or gives it back. */
			focus: (focused) =>
				page.evaluate((focused) => {
					document.hasFocus = () => focused;
					dispatchEvent(new Event(focused ? 'focus' : 'blur'));
				}, focused)
		};
	};
	return { browser, errors, tab, ...(await tab()) };
}

/** A small world: two direct chats, a group, a muted chat and a request. */
export function world() {
	const chat = new FakeChat();
	chat.direct('ada', ada);
	chat.say('ada', ada, 'Are you coming on Friday?', { ago: 190, quiet: true });
	chat.say('ada', me, 'Yes, I’ll bring the projector.', { ago: 185, quiet: true });
	chat.say('ada', ada, 'Perfect. Doors open at seven.', { ago: 3, quiet: true });
	chat.say('ada', ada, 'Can you also bring an HDMI cable?', { ago: 2, quiet: true });
	chat.direct('ben', ben);
	chat.say('ben', me, 'Thanks for the review!', { ago: 1500, quiet: true });
	chat.say('ben', ben, 'Any time.', { ago: 1490, quiet: true });
	chat.convos.get('ben').unreadCount = 0;
	chat.group('trip', 'Lake trip', [ada, ben, cleo]);
	chat.say('trip', ada, 'I booked the cabin for the 14th.', { ago: 60, quiet: true });
	chat.say('trip', ada, 'It sleeps six.', { ago: 59, quiet: true });
	chat.say('trip', ben, 'Great, I can drive.', { ago: 50, quiet: true });
	chat.say('trip', me, 'I’ll sort out food.', { ago: 45, quiet: true });
	chat.say('trip', cleo, 'Who has the tent?', { ago: 5, quiet: true });
	chat.direct('muted', cleo, { muted: true });
	chat.say('muted', cleo, 'Newsletter no. 42', { ago: 400, quiet: true });
	chat.direct('request', dan, { status: 'request' });
	chat.say('request', dan, 'Hi! We met at the meetup.', { ago: 30, quiet: true });
	return chat;
}
