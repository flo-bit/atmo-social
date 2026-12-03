import { errorMessage } from '#lib/api.js';

/** What went wrong when creating or changing a group, in plain words. */
export function groupError(e: unknown): string {
	switch ((e as { error?: string })?.error) {
		case 'BlockedSubject':
			return 'You have blocked one of these accounts';
		case 'BlockedActor':
			return 'One of these accounts has blocked you';
		case 'NotFollowedBySender':
			return 'You can only add people you follow';
		case 'UserForbidsGroups':
			return 'One of these accounts does not accept group chats';
		case 'MemberLimitReached':
			return 'This group is full';
		case 'InsufficientRole':
			return 'Only the group’s admin can do this';
		case 'ConvoLocked':
			return 'This chat is locked';
		case 'ConvoLockedByModeration':
			return 'This chat was locked by moderation';
		case 'RecipientNotFound':
			return 'Account not found';
		case 'AccountSuspended':
			return 'This account cannot use chat';
	}
	return errorMessage(e);
}
