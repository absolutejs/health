# @absolutejs/health

## Migrating to 0.7

Run `bunx absolute doctor --health` or `bunx --package @absolutejs/doctor absolute-doctor --health` in the consuming project. Doctor reads supported source calls without running probes. Dynamic settings and names produced by factories still need runtime checks.

- Give every initial check a unique nonblank name. Use `checker.register(replacement)` to deliberately replace an existing name. Register again to change its kind or timeout.
- Choose liveness, readiness or both. Use integer timeouts of 1 through 2147483647 ms. Keep enabled endpoint paths absolute and distinct, including the description path.
- Supply finite thresholds. For rising values warn below fail, and for falling values warn above fail. Set a positive freshness warning delay and a longer failure delay. Use finite nonnegative startup grace.
- Invalid readings and malformed results fail even during startup grace. HTTP probes receive an abort signal at timeout. Custom checks can accept the optional signal and pass it to their own I/O. A timeout cannot interrupt synchronous work or force an uncooperative probe to stop.

Probe messages, observed values, URLs and descriptions can reach clients. Keep secrets out of these fields and limit access to detailed endpoints.


Liveness + readiness probes for the AbsoluteJS substrate. One Elysia
plugin, two endpoints, a standard JSON envelope that load balancers
and Kubernetes-style orchestrators understand out of the box.

```ts
import { Elysia } from 'elysia';
import {
  createHealthChecker,
  healthPlugin,
  metricsCheck,
  probeCheck,
  httpCheck,
} from '@absolutejs/health';

const checker = createHealthChecker({
  checks: [
    // Synthesis from a substrate package's metrics() snapshot.
    metricsCheck('queue', () => worker.metrics(), (m) => ({
      status: m.failed > 100 ? 'warn' : 'pass',
      observed: { runs: m.runs, failed: m.failed },
    })),

    // Wrap an arbitrary probe.
    probeCheck('postgres', () => pg.query('SELECT 1')),

    // Downstream HTTP dependency.
    httpCheck('otlp-collector', 'http://collector:4318/healthz', {
      kind: 'readiness',  // run only under /readyz
    }),
  ],
});

const app = new Elysia().use(await healthPlugin({ checker }));
// GET /healthz → liveness:  200 / 503 with { status, checks, at }
// GET /readyz  → readiness: same shape, filtered to readiness + both
```

## Two endpoints, two semantics

| Endpoint | Purpose | Used by |
| --- | --- | --- |
| `/healthz` | "Is this process alive?" If `fail`, the orchestrator restarts the container. | Kubernetes liveness probe, systemd `WatchdogSec`, `@absolutejs/runtime` |
| `/readyz` | "Can this instance serve traffic right now?" If `fail`, the LB stops routing to it (but doesn't kill it). | Load balancer health checks, drain workflows |

The distinction matters: a draining instance returns `readyz: fail`
+ `healthz: pass`. The LB stops sending new traffic while in-flight
requests finish.

## Body shape

```json
{
  "status": "pass",
  "at": 1717161600000,
  "checks": {
    "queue": {
      "status": "pass",
      "latencyMs": 1,
      "observed": { "runs": 1057, "failed": 0 }
    },
    "postgres": { "status": "pass", "latencyMs": 12 }
  }
}
```

Compatible with the [IETF health-check JSON
draft](https://datatracker.ietf.org/doc/html/draft-inadarei-api-health-check-06)
and the [Kubernetes `livez` /
`readyz`](https://kubernetes.io/docs/reference/using-api/health-checks/)
conventions. `content-type: application/health+json`.

## Status codes

- `pass` → `200 OK`
- `warn` → `200 OK` (don't reroute traffic; surface in your dashboard)
- `fail` → `503 Service Unavailable`

LBs route on status code; humans + dashboards read the body.

## Aggregation

Status is the WORST of any check: `fail > warn > pass`. A single
failing dependency fails the whole envelope — same as Kubernetes
`/healthz` rollup behavior.

## Check factories

- **`probeCheck(name, () => promise)`** — wrap any
  `() => Promise<unknown>`. Resolves → `pass`; throws → `fail` with
  the error message.
- **`metricsCheck(name, () => metrics(), evaluator)`** — read a
  substrate package's `metrics()` and decide pass/warn/fail. Snapshot
  values can land in `observed` for dashboards.
- **`httpCheck(name, url, options?)`** — `GET url` and grade by HTTP
  status. 2xx → `pass`, anything else → `fail`.
- **Roll your own** — any `{ name, check: () => CheckResult |
  Promise<CheckResult> }` works.

- **`thresholdCheck(name, () => number, { warn, fail, direction?, unit? })`**
  — grade a number (queue depth, error count, free disk) against
  limits, with the value in `observed` and a readable message.
- **`freshnessCheck(name, () => ({ lastSuccessAt, expected }), { warnAfterMs, failAfterMs? })`**
  — grade the age of the last success, but only while work is
  waiting. An idle system is healthy; a stalled one is not.
- **`withStartupGrace(check, { graceMs })`** — a fresh process that
  cannot know yet reports `pass` with a "starting" message (and
  `observed.wouldBe`) instead of `warn`/`fail`. A check that throws or
  times out still fails.

## Describing checks for status pages

A check can say what it is and what a failure means, so a status page
imports it instead of anyone writing the rule by hand:

```ts
{
  name: 'sync_feed',
  kind: 'readiness',
  check: () => …,
  describe: {
    title: 'Live updates',
    impact: 'degraded',        // or 'partial_outage' | 'major_outage'
    audience: 'public',        // default 'team'
    group: 'App',
    source: '@absolutejs/sync',
  },
}
```

`checker.describe()` lists every check with its description, without
running any, and `healthPlugin` serves it at `GET /readyz/describe`
(`describePath` moves it; `describe: false` removes it). Undescribed
checks are listed under their name for the team. Name package checks
`<package>_<aspect>` in snake case so a monitor reads
`$.checks.sync_feed.status`.

AbsoluteJS packages ship their own described checks under
`@absolutejs/<package>/health`; see
[docs/package-health-plan.md](docs/package-health-plan.md).

## Kind filtering

```ts
{ name: 'shutting-down', kind: 'readiness', check: () => ({
  status: draining ? 'fail' : 'pass'
})}
```

A check's `kind` (`'liveness'` / `'readiness'` / `'both'`, default
`'both'`) controls which endpoint runs it. Run heavy downstream
checks under readiness only; keep liveness limited to "the JS
process is responsive."

## License

BSL-1.1 with named carveout against hosted uptime / synthetic-
monitoring services. Change date: 2030-05-31 (Apache 2.0).

## Health

This package runs the checks; it has none of its own. A check that throws,
returns an invalid status, or runs past its timeout (`timeoutMs`, default 2
seconds) becomes a `fail` result with a message, so a broken check can't hang
`/readyz` or pass by accident. Packages with something to watch export their
checks from `@absolutejs/<package>/health`.
