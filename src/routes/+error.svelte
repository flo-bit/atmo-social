<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '@atmo-dev/kit';
	import PageHeader from '#lib/components/PageHeader.svelte';
</script>

<PageHeader title={page.status === 404 ? 'Not found' : 'Error'} />
<div class="flex flex-col items-center gap-4 px-6 py-16 text-center">
	<p class="text-sm muted">
		{page.status === 404
			? 'This page does not exist.'
			: (page.error?.message ?? 'Something went wrong.')}
	</p>
	<Button href="/" variant="secondary">Go home</Button>
</div>
