<script lang="ts">
	import { ReportDialog } from '@atmo-dev/kit';
	import { BSKY_LABELER, post } from '#lib/api.js';
	import { session } from '#lib/state/session.svelte.js';
	import { report } from '#lib/state/ui.svelte.js';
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
				{ ...input, subject: report.subject },
				{ proxy: `${BSKY_LABELER}#atproto_labeler` }
			);
		} catch {
			return { message: 'Could not send the report. Try again.' };
		}
	}}
/>
