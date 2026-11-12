import { defineParams } from '@sveltejs/kit/params';

const oneOf =
	<T extends string>(...values: T[]) =>
	(param: string) =>
		values.includes(param as T) ? (param as T) : undefined;

export const params = defineParams({
	relation: oneOf('followers', 'follows', 'known-followers'),
	interaction: oneOf('liked-by', 'reposted-by', 'quotes')
});
