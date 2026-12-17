import { describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';
import {
	createHealthChecker,
	freshnessCheck,
	healthPlugin,
	httpCheck,
	thresholdCheck,
	withStartupGrace,
	type HealthCheckDefinition
} from '../src/index';

const feed: HealthCheckDefinition = {
	check: () => ({
		message: 'subscribers waiting, nothing delivered',
		status: 'warn'
	}),
	describe: {
		audience: 'public',
		group: 'App',
		impact: 'degraded',
		source: '@absolutejs/sync',
		title: 'Live updates'
	},
	kind: 'readiness',
	name: 'sync_feed'
};

describe('describe', () => {
	test('lists each check with its description and never runs one', () => {
		let ran = 0;
		const checker = createHealthChecker({
			checks: [
				feed,
				{
					check: () => {
						ran += 1;
						return { status: 'pass' };
					},
					name: 'plain',
					timeoutMs: 500
				}
			],
			defaultTimeoutMs: 2000
		});
		expect(checker.describe()).toEqual({
			checks: [
				{
					audience: 'public',
					group: 'App',
					impact: 'degraded',
					kind: 'readiness',
					name: 'sync_feed',
					source: '@absolutejs/sync',
					timeoutMs: 2000,
					title: 'Live updates'
				},
				// Undescribed: listed for the team under its own name.
				{
					audience: 'team',
					impact: 'major_outage',
					kind: 'both',
					name: 'plain',
					timeoutMs: 500,
					title: 'plain'
				}
			]
		});
		expect(ran).toBe(0);
	});

	test('httpCheck keeps its description', () => {
		const check = httpCheck('upstream', 'https://example.com', {
			describe: { impact: 'partial_outage', title: 'Upstream' }
		});
		expect(check.describe?.title).toBe('Upstream');
	});

	test('the plugin serves the list beside /readyz, and can leave it out', async () => {
		const checker = createHealthChecker({ checks: [feed] });
		const app = new Elysia().use(await healthPlugin({ checker }));
		const response = await app.handle(
			new Request('http://local/readyz/describe')
		);
		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(
			((await response.json()) as { checks: { name: string }[] }).checks[0]
				?.name
		).toBe('sync_feed');
		const moved = new Elysia().use(
			await healthPlugin({ checker, readinessPath: '/ready' })
		);
		expect(
			(await moved.handle(new Request('http://local/ready/describe'))).status
		).toBe(200);
		const off = new Elysia().use(
			await healthPlugin({ checker, describe: false })
		);
		expect(
			(await off.handle(new Request('http://local/readyz/describe'))).status
		).toBe(404);
	});
});

describe('withStartupGrace', () => {
	test('a fresh process that cannot know yet passes, says so, and keeps what it would be', async () => {
		let clock = 1_000;
		const check = withStartupGrace(feed, {
			graceMs: 60_000,
			now: () => clock,
			startedAt: 1_000
		});
		const early = await check.check();
		expect(early.status).toBe('pass');
		expect(early.message).toContain('starting');
		expect(early.observed).toMatchObject({ wouldBe: 'warn' });
		clock = 61_000;
		expect((await check.check()).status).toBe('warn');
		expect(check.describe?.title).toBe('Live updates');
	});

	test('a check that throws still fails inside the grace', async () => {
		const broken = withStartupGrace(
			{
				check: () => {
					throw new Error('no database');
				},
				name: 'db'
			},
			{ graceMs: 60_000 }
		);
		const envelope = await createHealthChecker({ checks: [broken] }).run();
		expect(envelope.checks.db?.status).toBe('fail');
	});
});

describe('thresholdCheck', () => {
	test('grades above and below, with the value and a message', async () => {
		let depth = 3;
		const backlog = thresholdCheck('queue_backlog', () => depth, {
			fail: 100,
			unit: 'jobs waiting',
			warn: 20
		});
		expect(await backlog.check()).toEqual({
			message: '3 jobs waiting',
			observed: { fail: 100, value: 3, warn: 20 },
			status: 'pass'
		});
		depth = 20;
		expect((await backlog.check()).status).toBe('warn');
		depth = 150;
		const failed = await backlog.check();
		expect(failed.status).toBe('fail');
		expect(failed.message).toBe(
			'150 jobs waiting, at or above the fail limit of 100'
		);
		let free = 50;
		const disk = thresholdCheck('disk_free', () => free, {
			direction: 'below',
			fail: 5,
			warn: 10,
			unit: '% free'
		});
		expect((await disk.check()).status).toBe('pass');
		free = 4;
		expect((await disk.check()).status).toBe('fail');
	});
});

describe('freshnessCheck', () => {
	test('quiet is healthy; waiting work that is not done is not', async () => {
		const clock = 100_000;
		let reading = { expected: false, lastSuccessAt: null as number | null };
		const feedFresh = freshnessCheck(
			'sync_feed',
			() => reading,
			{ failAfterMs: 60_000, warnAfterMs: 10_000 },
			{ now: () => clock }
		);
		expect((await feedFresh.check()).status).toBe('pass');
		reading = { expected: true, lastSuccessAt: clock - 5_000 };
		expect((await feedFresh.check()).status).toBe('pass');
		reading = { expected: true, lastSuccessAt: clock - 20_000 };
		expect((await feedFresh.check()).status).toBe('warn');
		reading = { expected: true, lastSuccessAt: null };
		const never = await feedFresh.check();
		expect(never.status).toBe('fail');
		expect(never.message).toBe('work is waiting and it never succeeded');
	});
});
