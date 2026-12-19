// Doctor substitutes dynamic only when a value cannot be established statically.
export const dynamic = Symbol('dynamic');
export const maxTimeout = 2147483647;
export const duplicate =
	'Give initial checks unique names. Use register() to replace a check intentionally.';
export function timeout(value: unknown) {
	if (
		value !== dynamic &&
		value !== undefined &&
		!(
			typeof value === 'number' &&
			Number.isInteger(value) &&
			value >= 1 &&
			value <= maxTimeout
		)
	)
		return 'Use a timeout of 1 to 2147483647 whole milliseconds.';
}
export function kind(value: unknown) {
	if (
		value !== dynamic &&
		value !== undefined &&
		!['both', 'liveness', 'readiness'].includes(value as string)
	)
		return 'Choose liveness, readiness or both.';
}
export function definition(
	name: unknown,
	type: unknown,
	ms: unknown,
	callable: unknown
) {
	if (name !== dynamic && (typeof name !== 'string' || !name.trim()))
		return 'Give the check a nonempty name.';
	if (callable !== dynamic && callable !== true)
		return 'Provide a check function.';
	return kind(type) ?? timeout(ms);
}
export function threshold(warn: unknown, fail: unknown, direction: unknown) {
	if (
		direction !== dynamic &&
		direction !== undefined &&
		direction !== 'above' &&
		direction !== 'below'
	)
		return 'Choose above or below for direction.';
	if (
		(warn === undefined && fail === undefined) ||
		[warn, fail].some(
			(v) => v !== dynamic && v !== undefined && !Number.isFinite(v)
		)
	)
		return 'Set at least one threshold and use finite limits.';
	if (
		typeof warn === 'number' &&
		typeof fail === 'number' &&
		direction !== dynamic &&
		(direction === 'below' ? warn <= fail : warn >= fail)
	)
		return 'Place warn before fail in the chosen direction.';
}
export function freshness(warn: unknown, fail: unknown) {
	if (
		[warn, fail].some(
			(v, i) =>
				v !== dynamic &&
				!(i === 1 && v === undefined) &&
				!(typeof v === 'number' && Number.isFinite(v) && v > 0)
		) ||
		(typeof warn === 'number' && typeof fail === 'number' && warn >= fail)
	)
		return 'Set a positive warnAfterMs and a larger optional failAfterMs.';
}
export function grace(ms: unknown, start: unknown) {
	if (
		(ms !== dynamic &&
			!(typeof ms === 'number' && Number.isFinite(ms) && ms >= 0)) ||
		(start !== dynamic && start !== undefined && !Number.isFinite(start))
	)
		return 'Use finite startup times and a nonnegative graceMs.';
}
export function routes(
	live: unknown = '/healthz',
	ready: unknown = '/readyz',
	describe: unknown = true,
	path: unknown = ready === dynamic ? dynamic : String(ready) + '/describe'
) {
	if (describe !== dynamic && typeof describe !== 'boolean')
		return 'Set describe to true or false.';
	const paths = [live, ready, ...(describe === true ? [path] : [])].filter(
		(p) => p !== dynamic
	);
	if (
		paths.some(
			(p) => typeof p !== 'string' || !p.startsWith('/') || /[?#\s]/.test(p)
		)
	)
		return 'Choose absolute probe paths without queries, whitespace or fragments.';
	const normalized = paths.map((p) => String(p).replace(/\/$/, ''));
	if (new Set(normalized).size !== paths.length)
		return 'Use distinct liveness, readiness and enabled description paths.';
}
export function requireValid(issue: string | undefined) {
	if (issue) throw new TypeError(issue);
}
