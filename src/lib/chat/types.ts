import type { ChatBskyActorDefs, ChatBskyConvoDefs } from '@atcute/bluesky';

export type Convo = ChatBskyConvoDefs.ConvoView;
export type Group = ChatBskyConvoDefs.GroupConvo;
export type ChatProfile = ChatBskyActorDefs.ProfileViewBasic;
export type Reaction = { value: string; sender: { did: string }; createdAt: string };

// Message views, deleted placeholders and system notices share id, rev and sentAt.
export type Message = {
	id: string;
	rev?: string;
	sentAt: string;
	$type?: string;
	[key: string]: any;
};

/** One entry of `chat.bsky.convo.getLog`. */
export type LogEvent = {
	$type?: string;
	convoId: string;
	rev: string;
	message?: Message;
	reaction?: Reaction;
	relatedProfiles?: ChatProfile[];
	member?: ChatProfile;
};

const DEFS = 'chat.bsky.convo.defs#';
export const MESSAGE = `${DEFS}messageView`;
export const DELETED = `${DEFS}deletedMessageView`;
export const SYSTEM = `${DEFS}systemMessageView`;

export const isMessage = (m: Message | undefined) => m?.$type === MESSAGE;
export const isSystem = (m: Message | undefined) => m?.$type === SYSTEM;
/** `logCreateMessage` → `CreateMessage`. */
export const eventKind = (event: LogEvent) =>
	event.$type?.startsWith(`${DEFS}log`) ? event.$type.slice(DEFS.length + 3) : '';

export const groupOf = (convo: Convo | undefined): Group | undefined =>
	convo?.kind?.$type === `${DEFS}groupConvo` ? (convo.kind as Group) : undefined;
export const isGroup = (convo: Convo | undefined) => !!groupOf(convo);
/** Nobody can write in a locked group. */
export const isLocked = (convo: Convo | undefined) => {
	const group = groupOf(convo);
	return !!group && group.lockStatus !== 'unlocked';
};
