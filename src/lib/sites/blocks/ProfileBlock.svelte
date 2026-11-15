<script lang="ts">
	import { UserProfile, blueskyProfileToProfileData } from '@atmo-dev/kit';
	import { profileHref } from '#lib/util/uri.js';

	let { profile }: { profile: unknown } = $props();
	let data = $derived(blueskyProfileToProfileData(profile));
</script>

{#if data}
	<UserProfile profile={data} mentionUrl={(actor) => profileHref({ handle: actor, did: actor })} />
{/if}
