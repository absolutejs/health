import { expect, test } from 'bun:test';
import {
	createHealthChecker,
	thresholdCheck,
	freshnessCheck,
	healthPlugin,
	httpCheck,
	withStartupGrace
} from '../src';
const good = { name: 'one', check: () => ({ status: 'pass' as const }) };
test('registration rejects collisions and invalid config before replacing a check', async () => {
	expect(() => createHealthChecker({ checks: [good, good] })).toThrow('unique');
	for (const ms of [0, -1, 0.5, NaN, Infinity, 2147483648]) {
		expect(() => createHealthChecker({ defaultTimeoutMs: ms })).toThrow();
	}
	const checker = createHealthChecker({ checks: [good] });
	for (const override of [
		{ kind: 'ready' },
		{ name: ' ' },
		{ timeoutMs: 0 },
		{ check: false }
	])
		expect(() =>
			checker.register({ ...good, ...override } as typeof good)
		).toThrow();
	expect((await checker.run()).status).toBe('pass');
	checker.register({ name: '__proto__', check: () => ({ status: 'fail' }) });
	expect((await checker.run()).checks.__proto__?.status).toBe('fail');
});
test('limits, grace and enabled paths must make sense', async () => {
	for (const limits of [
		{},
		{ warn: 10, fail: 10 },
		{ direction: 'below' as const, warn: 1, fail: 2 },
		{ fail: Infinity }
	])
		expect(() => thresholdCheck('a', () => 0, limits)).toThrow();
	expect(() =>
		freshnessCheck('a', () => ({ expected: false, lastSuccessAt: null }), {
			warnAfterMs: 10,
			failAfterMs: 5
		})
	).toThrow();
	expect(() => withStartupGrace(good, { graceMs: NaN })).toThrow();
	const checker = createHealthChecker();
	for (const readinessPath of ['relative', '/healthz/', '/healthz'])
		await expect(healthPlugin({ checker, readinessPath })).rejects.toThrow();
	await expect(
		healthPlugin({ checker, describePath: '/readyz' })
	).rejects.toThrow();
	await healthPlugin({ checker, describePath: '/readyz', describe: false });
});
test('malformed results cannot pass during grace', async () => {
	for (const check of [
		thresholdCheck('a', () => NaN, { fail: 1 }),
		freshnessCheck('a', () => ({ expected: true, lastSuccessAt: NaN }), {
			warnAfterMs: 10
		}),
		{ name: 'a', check: () => ({ status: 'bad' as never }) }
	]) {
		const checker = createHealthChecker({
			checks: [withStartupGrace(check, { graceMs: 60000 })]
		});
		expect((await checker.run()).status).toBe('fail');
	}
});
test('timeout aborts downstream HTTP even during startup grace', async () => {
	let aborted = false;
	const slow = httpCheck('a', 'https://example.invalid', {
		timeoutMs: 10,
		fetch: ((_: unknown, options: RequestInit) =>
			new Promise<Response>((_, reject) =>
				options.signal?.addEventListener('abort', () => {
					aborted = true;
					reject(Error('aborted'));
				})
			)) as unknown as typeof fetch
	});
	const checker = createHealthChecker({
		checks: [withStartupGrace(slow, { graceMs: 60000 })]
	});
	expect((await checker.run()).checks.a?.message).toContain('timed out');
	expect(aborted).toBe(true);
});
