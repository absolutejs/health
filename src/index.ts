/**
 * @absolutejs/health — liveness + readiness probes for the
 * AbsoluteJS substrate.
 *
 * Two endpoints behind one Elysia plugin:
 *
 *   - `GET /healthz` (liveness): is this process alive at all? Used
 *     by orchestrators (Kubernetes, systemd, runtime supervisors)
 *     to decide when to restart a container.
 *   - `GET /readyz` (readiness): can this instance serve traffic
 *     RIGHT NOW? Used by load balancers to decide when to route
 *     requests. Returning false while liveness still passes is the
 *     "drain me but don't kill me" state.
 *
 * Body shape (compatible with the IETF health-check JSON draft +
 * Kubernetes conventions):
 *
 *   { status: "pass" | "warn" | "fail", checks: { name: { status, ...details } } }
 *
 * Status codes: 200 for `pass` / `warn`, 503 for `fail`. Load
 * balancers route on the HTTP status; humans + dashboards read the
 * body.
 */

// =============================================================================
// Types
// =============================================================================

import * as rules from './validation';
import { requireValid } from './validation';
export type HealthStatus = 'pass' | 'warn' | 'fail';

export type HealthKind = 'liveness' | 'readiness' | 'both';

export type CheckResult = {
	status: HealthStatus;
	/** Human-readable detail surfaced in the JSON body. */
	message?: string;
	/** Free-form structured data (latency, queue depth, etc.). */
	observed?: Record<string, unknown>;
};

/** What a failure means for the people using the app. */
export type HealthImpact = 'degraded' | 'partial_outage' | 'major_outage';

/** Who should hear about a failure: anyone (a public status page) or the
 *  team running the app. */
export type HealthAudience = 'public' | 'team';

/**
 * What a check is, for people and status pages: never a result. A
 * package describes its own checks so an app's status page can import
 * them instead of writing them by hand.
 */
export type HealthDescription = {
	/** What people know it as: "Live updates", not "sync_feed". */
	title: string;
	/** What a failure of this check means for users. */
	impact: HealthImpact;
	/** Default `'team'`: only checks a visitor would notice are public. */
	audience?: HealthAudience;
	/** A suggested heading on a status page. */
	group?: string;
	/** The package that contributed it, e.g. `'@absolutejs/sync'`. */
	source?: string;
	/** What a failure means, in one sentence. */
	summary?: string;
};

export type HealthCheckDefinition = {
	/**
	 * Snake case, `<package>_<aspect>` for package checks (`sync_feed`),
	 * so a monitor can read `$.checks.sync_feed.status` without bracket
	 * paths.
	 */
	name: string;
	/** Default `'both'` — runs under both `/healthz` and `/readyz`. */
	kind?: HealthKind;
	/** Hard ceiling per check. Default 2000 ms. */
	timeoutMs?: number;
	/** The actual probe. May be sync or async. Throwing → status `'fail'`. */
	check: (signal?: AbortSignal) => CheckResult | Promise<CheckResult>;
	/** What it is and what a failure means; see `HealthDescription`. */
	describe?: HealthDescription;
};

/** One entry of `checker.describe()`: a check without its probe. */
export type HealthCheckDescription = HealthDescription & {
	name: string;
	kind: HealthKind;
	timeoutMs: number;
};

/** The body of `GET /readyz/describe`. */
export type HealthDescriptionList = {
	checks: HealthCheckDescription[];
};

export type HealthEnvelope = {
	status: HealthStatus;
	/**
	 * Per-check results keyed by name. Each carries its own status +
	 * latency-ms + optional message / observed fields.
	 */
	checks: Record<
		string,
		CheckResult & {
			latencyMs: number;
		}
	>;
	/** Wall-clock at which this envelope was produced (ms since epoch). */
	at: number;
};

export type HealthChecker = {
	/** Add a check after construction. Replacing by name is supported. */
	register: (check: HealthCheckDefinition) => void;
	/** Remove a check by name. */
	unregister: (name: string) => void;
	/** Names of currently-registered checks. */
	names: () => string[];
	/**
	 * Run all checks matching `kind` and aggregate. `kind` defaults to
	 * `'liveness'`. Aggregate status is the WORST of any check:
	 * `fail` > `warn` > `pass`.
	 */
	run: (kind?: HealthKind) => Promise<HealthEnvelope>;
	/**
	 * Every registered check that carries a description, without running
	 * anything. Undescribed checks are listed with their name as title
	 * and `'team'` audience, so nothing is hidden from the team.
	 */
	describe: () => HealthDescriptionList;
};

// =============================================================================
// createHealthChecker
// =============================================================================

const WORSE_THAN: Record<HealthStatus, number> = {
	fail: 2,
	pass: 0,
	warn: 1
};

const aggregate = (results: ReadonlyArray<HealthStatus>): HealthStatus => {
	let worst: HealthStatus = 'pass';
	for (const status of results) {
		if (WORSE_THAN[status] > WORSE_THAN[worst]) worst = status;
	}
	return worst;
};

const matchesKind = (
	check: HealthCheckDefinition,
	kind: HealthKind
): boolean => {
	const checkKind = check.kind ?? 'both';
	if (checkKind === 'both') return true;
	if (kind === 'both') return true;
	return checkKind === kind;
};

export type HealthCheckerOptions = {
	checks?: ReadonlyArray<HealthCheckDefinition>;
	/** Default 2000 ms — applies to checks that don't set their own. */
	defaultTimeoutMs?: number;
	/** Override clock for deterministic tests. */
	now?: () => number;
};

const runOne = async (
	check: HealthCheckDefinition,
	defaultTimeout: number,
	now: () => number
): Promise<{ name: string; result: CheckResult & { latencyMs: number } }> => {
	const started = now();
	const timeout = check.timeoutMs ?? defaultTimeout;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const controller = new AbortController();
	const timeoutPromise = new Promise<CheckResult>((resolve) => {
		timer = setTimeout(() => {
			resolve({
				message: `check timed out after ${timeout}ms`,
				status: 'fail'
			});
			controller.abort();
		}, timeout);
	});
	let result: CheckResult;
	try {
		const probe = Promise.resolve().then(() => check.check(controller.signal));
		result = await Promise.race([probe, timeoutPromise]);
		if (!['pass', 'warn', 'fail'].includes(result?.status))
			throw new TypeError('Invalid health status.');
	} catch (error) {
		result = {
			message: error instanceof Error ? error.message : String(error),
			status: 'fail'
		};
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
	return {
		name: check.name,
		result: { ...result, latencyMs: now() - started }
	};
};

export const createHealthChecker = (
	options: HealthCheckerOptions = {}
): HealthChecker => {
	requireValid(rules.timeout(options.defaultTimeoutMs));
	const defaultTimeout = options.defaultTimeoutMs ?? 2000;
	const now = options.now ?? Date.now;
	const checks = new Map<string, HealthCheckDefinition>();
	const register = (check: HealthCheckDefinition) => {
		requireValid(
			rules.definition(
				check?.name,
				check?.kind,
				check?.timeoutMs,
				typeof check?.check === 'function'
			)
		);
		checks.set(check.name, {
			name: check.name,
			check: check.check.bind(check),
			kind: check.kind,
			timeoutMs: check.timeoutMs,
			describe: check.describe
		});
	};
	if (options.checks !== undefined && !Array.isArray(options.checks))
		throw new TypeError('Supply an array of checks.');
	for (const check of options.checks ?? []) {
		if (checks.has(check?.name)) throw new TypeError(rules.duplicate);
		register(check);
	}

	return {
		describe: () => ({
			checks: [...checks.values()].map((check) => ({
				audience: 'team',
				impact: 'major_outage',
				title: check.name,
				...check.describe,
				kind: check.kind ?? 'both',
				name: check.name,
				timeoutMs: check.timeoutMs ?? defaultTimeout
			}))
		}),
		names: () => [...checks.keys()],
		register,
		run: async (kind = 'liveness') => {
			requireValid(rules.kind(kind));
			const at = now();
			const selected = [...checks.values()].filter((c) => matchesKind(c, kind));
			const results = await Promise.all(
				selected.map((c) => runOne(c, defaultTimeout, now))
			);
			const envelope: HealthEnvelope = {
				at,
				checks: Object.create(null),
				status: aggregate(results.map((r) => r.result.status))
			};
			for (const { name, result } of results) envelope.checks[name] = result;
			return envelope;
		},
		unregister: (name) => {
			checks.delete(name);
		}
	};
};

// =============================================================================
// Convenience: built-in check factories
// =============================================================================

/**
 * Wrap an arbitrary `() => Promise<unknown>` into a check. Resolves
 * → `pass`; rejects → `fail` with the error message.
 */
export const probeCheck = (
	name: string,
	probe: () => Promise<unknown> | unknown,
	options: Omit<HealthCheckDefinition, 'name' | 'check'> = {}
): HealthCheckDefinition => ({
	check: async () => {
		await probe();
		return { status: 'pass' };
	},
	name,
	...options
});

/**
 * Build a check from a substrate package's `metrics()` snapshot.
 * Pass a predicate that returns `pass` / `warn` / `fail` plus an
 * optional message.
 *
 * @example
 *   metricsCheck('queue', () => worker.metrics(), (m) => ({
 *     status: m.failed > 100 ? 'warn' : 'pass',
 *     observed: { failed: m.failed, runs: m.runs },
 *   }))
 */
export const metricsCheck = <M>(
	name: string,
	source: () => M | Promise<M>,
	evaluate: (snapshot: M) => CheckResult | Promise<CheckResult>,
	options: Omit<HealthCheckDefinition, 'name' | 'check'> = {}
): HealthCheckDefinition => ({
	check: async () => {
		const snapshot = await source();
		return evaluate(snapshot);
	},
	name,
	...options
});

/**
 * HTTP probe — `pass` if the URL returns 2xx within `timeoutMs`,
 * `fail` otherwise. Useful for downstream-dependency checks
 * (database HTTP gateway, OTLP collector, etc.).
 */
export const httpCheck = (
	name: string,
	url: string,
	options: Omit<HealthCheckDefinition, 'name' | 'check'> & {
		fetch?: typeof fetch;
	} = {}
): HealthCheckDefinition => {
	const f = options.fetch ?? fetch;
	const checkOpts: Omit<HealthCheckDefinition, 'name' | 'check'> = {};
	if (options.kind !== undefined) checkOpts.kind = options.kind;
	if (options.timeoutMs !== undefined) checkOpts.timeoutMs = options.timeoutMs;
	if (options.describe !== undefined) checkOpts.describe = options.describe;
	return {
		check: async (signal) => {
			const response = await f(url, { signal });
			void response.body?.cancel().catch(() => {});
			if (response.ok) {
				return {
					observed: { status: response.status, url },
					status: 'pass'
				};
			}
			return {
				message: `${url} returned ${response.status}`,
				observed: { status: response.status, url },
				status: 'fail'
			};
		},
		name,
		...checkOpts
	};
};

/**
 * A check that cannot know yet in a fresh process (no traffic, no
 * first event) reports `pass` with a "starting" message for `graceMs`
 * after `startedAt`, instead of `warn` or `fail`. A check that throws or
 * times out still fails: being new does not excuse being broken.
 */
export const withStartupGrace = (
	definition: HealthCheckDefinition,
	options: { graceMs: number; startedAt?: number; now?: () => number }
): HealthCheckDefinition => {
	const now = options.now ?? Date.now;
	const startedAt = options.startedAt === undefined ? now() : options.startedAt;
	const graceMs = options.graceMs;
	requireValid(rules.grace(graceMs, startedAt));

	return {
		...definition,
		check: async (signal) => {
			const result = await definition.check(signal);
			const age = now() - startedAt;
			if (
				!Number.isFinite(age) ||
				!['warn', 'fail'].includes(result.status) ||
				age >= graceMs
			)
				return result;

			return {
				message: `starting (${Math.round(age / 1000)}s of ${Math.round(graceMs / 1000)}s grace): ${result.message ?? result.status}`,
				observed: {
					...result.observed,
					graceRemainingMs: graceMs - age,
					wouldBe: result.status
				},
				status: 'pass'
			};
		}
	};
};

export type ThresholdOptions = {
	/** At or above: `warn`. */
	warn?: number;
	/** At or above: `fail`. */
	fail?: number;
	/** `'below'` grades low values instead (free disk, remaining quota). */
	direction?: 'above' | 'below';
	/** Shown in the message: "12 jobs waiting". */
	unit?: string;
};

/**
 * Grade a number against warn/fail limits, with the number in
 * `observed.value` and a readable message.
 */
export const thresholdCheck = (
	name: string,
	read: () => number | Promise<number>,
	limits: ThresholdOptions,
	options: Omit<HealthCheckDefinition, 'name' | 'check'> = {}
): HealthCheckDefinition => {
	limits = { ...limits };
	requireValid(rules.threshold(limits.warn, limits.fail, limits.direction));
	return {
		check: async () => {
			const value = await read();
			if (!Number.isFinite(value))
				throw new TypeError('Expected a finite threshold reading.');
			const below = limits.direction === 'below';
			const crossed = (limit: number | undefined) =>
				limit !== undefined && (below ? value <= limit : value >= limit);
			const status: HealthStatus = crossed(limits.fail)
				? 'fail'
				: crossed(limits.warn)
					? 'warn'
					: 'pass';
			const unit = limits.unit === undefined ? '' : ` ${limits.unit}`;
			const limit = status === 'fail' ? limits.fail : limits.warn;

			return {
				message:
					status === 'pass'
						? `${value}${unit}`
						: `${value}${unit}, ${below ? 'at or below' : 'at or above'} the ${status} limit of ${limit}`,
				observed: { fail: limits.fail, value, warn: limits.warn },
				status
			};
		},
		name,
		...options
	};
};

export type FreshnessReading = {
	/** When it last succeeded; `null` if never. */
	lastSuccessAt: number | null;
	/** Whether work was expected since then (pending items, subscribers
	 *  waiting, writes made). Without it, quiet is healthy. */
	expected: boolean;
};

/**
 * Grade the age of the last success, but only when work was expected:
 * an idle system is healthy, a stalled one is not.
 */
export const freshnessCheck = (
	name: string,
	read: () => FreshnessReading | Promise<FreshnessReading>,
	limits: { warnAfterMs: number; failAfterMs?: number },
	options: Omit<HealthCheckDefinition, 'name' | 'check'> & {
		now?: () => number;
	} = {}
): HealthCheckDefinition => {
	limits = { ...limits };
	requireValid(rules.freshness(limits.warnAfterMs, limits.failAfterMs));
	const { now = Date.now, ...rest } = options;

	return {
		check: async () => {
			const reading = await read();
			const age =
				reading.lastSuccessAt === null ? null : now() - reading.lastSuccessAt;
			if (
				typeof reading.expected !== 'boolean' ||
				(age !== null &&
					(!Number.isFinite(reading.lastSuccessAt) ||
						!Number.isFinite(age) ||
						age < 0))
			)
				throw new TypeError('Invalid freshness reading.');
			const observed = {
				ageMs: age,
				expected: reading.expected,
				lastSuccessAt: reading.lastSuccessAt
			};
			if (!reading.expected)
				return { message: 'idle', observed, status: 'pass' };
			const overdue = (limit: number | undefined) =>
				limit !== undefined && (age === null || age >= limit);
			const status: HealthStatus = overdue(limits.failAfterMs)
				? 'fail'
				: overdue(limits.warnAfterMs)
					? 'warn'
					: 'pass';
			const since =
				age === null
					? 'never succeeded'
					: `last succeeded ${Math.round(age / 1000)}s ago`;

			return {
				message: status === 'pass' ? since : `work is waiting and it ${since}`,
				observed,
				status
			};
		},
		name,
		...rest
	};
};

// =============================================================================
// Elysia plugin
// =============================================================================

export type HealthPluginOptions<
	LivenessPath extends string = string,
	ReadinessPath extends string = string
> = {
	checker: HealthChecker;
	/** Liveness endpoint path. Default `/healthz`. */
	livenessPath?: LivenessPath;
	/** Readiness endpoint path. Default `/readyz`. */
	readinessPath?: ReadinessPath;
	/** Where `checker.describe()` is served. Default `/readyz/describe`. */
	describePath?: string;
	/** Default `true`. The list holds names and descriptions, never results. */
	describe?: boolean;
};

const statusCode = (status: HealthStatus): number =>
	status === 'fail' ? 503 : 200;

/** A real, typed Elysia plugin; importing the checker alone does not load Elysia. */
export const healthPlugin = async <
	const LivenessPath extends string = '/healthz',
	const ReadinessPath extends string = '/readyz'
>(
	options: HealthPluginOptions<LivenessPath, ReadinessPath>
) => {
	requireValid(
		rules.routes(
			options.livenessPath,
			options.readinessPath,
			options.describe,
			options.describePath
		)
	);
	if (
		typeof options.checker?.run !== 'function' ||
		(options.describe !== false &&
			typeof options.checker.describe !== 'function')
	)
		throw new TypeError('Provide a health checker.');
	const { Elysia } = await import('elysia');
	const handler = (kind: HealthKind) => async (): Promise<Response> => {
		const envelope = await options.checker.run(kind);
		return Response.json(envelope, {
			headers: {
				'cache-control': 'no-store',
				'content-type': 'application/health+json'
			},
			status: statusCode(envelope.status)
		});
	};
	const app = new Elysia({ name: '@absolutejs/health' })
		.get(options.livenessPath ?? '/healthz', handler('liveness'))
		.get(options.readinessPath ?? '/readyz', handler('readiness'));
	if (options.describe === false) return app;

	return app.get(
		options.describePath ?? `${options.readinessPath ?? '/readyz'}/describe`,
		(): Response =>
			Response.json(options.checker.describe(), {
				headers: { 'cache-control': 'no-store' }
			})
	);
};
