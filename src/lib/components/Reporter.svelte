<script lang="ts">
	import { ReportDialog, type ReportReasonType } from '@atmo-dev/kit';
	import { BSKY_LABELER, post } from '#lib/api.js';
	import { session } from '#lib/state/session.svelte.js';
	import { report } from '#lib/state/ui.svelte.js';

	// Bluesky advertises Ozone reasons instead of the dialog's generic reason codes.
	const reasons = {
		'com.atproto.moderation.defs#reasonSpam': 'tools.ozone.report.defs#reasonMisleadingSpam',
		'com.atproto.moderation.defs#reasonViolation': 'tools.ozone.report.defs#reasonRuleOther',
		'com.atproto.moderation.defs#reasonOther': 'tools.ozone.report.defs#reasonOther'
	} satisfies Record<ReportReasonType, string>;
</script>

<ReportDialog
	bind:open={report.open}
	isLoggedIn={session.signedIn}
	email={import.meta.env.VITE_REPORT_EMAIL ?? ''}
	subjectUrl={report.url}
	onsignin={() => (session.loginOpen = true)}
	submit={async (input) => {
		if (!report.subject) return { message: 'Nothing to report.' };
		try {
			// Reports go to the Bluesky moderation service through the account's server.
			await post(
				'com.atproto.moderation.createReport',
				{ ...input, reasonType: reasons[input.reasonType], subject: report.subject },
				{ proxy: `${BSKY_LABELER}#atproto_labeler` }
			);
		} catch {
			return { message: 'Could not send the report. Try again.' };
		}
	}}
/>
