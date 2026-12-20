# Health tracking for every AbsoluteJS package

Every `@absolutejs/*` package that does work at runtime reports its own
health: what it checks, what a failure means for the people using the
app, and whether that belongs on a public status page or only reaches
the team. An app gets the checks of everything it installed, served at
`/readyz`, and a status page imports them instead of anyone writing
them by hand.

This is separate from Doctor. Doctor inspects a project before it runs
(configuration, wiring, versions). Health reports a running app. The
two never share a field; packages ship health from their own code under
`@absolutejs/<package>/health`, and the manifest format is untouched.

## Why

On 2026-12-17 onSpark's status page showed "Live updates: degraded" for
36 minutes after a release. Nothing was broken: a fresh instance had
subscribers but no change had been saved yet, and a hand-written rule
called that silence a fault. The Sync package knows the difference
between quiet and broken; the rule belongs there, written once, tested,
and shipped to every app. Every check written by hand per app is a
check that drifts, misses a case or raises false alarms.

## The contract (`@absolutejs/health` 0.6)

A check is the existing `HealthCheckDefinition` plus a description:

```ts
type HealthDescription = {
  title: string; // what people know it as: "Live updates"
  impact: "degraded" | "partial_outage" | "major_outage";
  audience?: "public" | "team"; // default 'team'
  group?: string; // a suggested heading on a status page
  source?: string; // the package, e.g. '@absolutejs/sync'
  summary?: string; // what a failure means, one sentence
};
```

- `checker.describe()` lists every check's name, kind and description,
  never a result.
- `healthPlugin` serves it at `GET /readyz/describe` (option
  `describePath`; `describe: false` turns it off).
- Names are `<package>_<aspect>` in snake case (`sync_feed`,
  `queue_backlog`) so a status check reads `$.checks.sync_feed.status`
  without bracket paths.
- Helpers every package uses rather than reinventing:
  - `withStartupGrace(check, { graceMs })` — a check that cannot yet
    know (fresh process) reports `pass` with a "starting" message
    instead of `warn`/`fail`.
  - `thresholdCheck` — grade a number against warn/fail limits, with
    the number in `observed`.
  - `freshnessCheck` — grade the age of the last success, and only
    when work was expected (quiet is not broken).
- Every result carries `observed` numbers and a `message` a person can
  read; a status page quotes the message when it opens an incident.

## What each package ships

`@absolutejs/<package>/health` exports `create<Package>HealthChecks(instance, options?)`
returning `HealthCheckDefinition[]`, described. `@absolutejs/health`
is an optional peer dependency, imported for types only, so a package
never pulls it in at runtime.

For each package, in depth and with no gaps we can close:

1. **Everything that can break at runtime**, one check each:
   connections (database, broker, provider APIs), credentials (valid,
   not expiring), backlogs and queue depth, error and retry rates over a
   window, staleness (work expected but not done), capacity and quotas,
   background loops alive, configuration that only shows at runtime.
2. **Quiet is not broken.** A check fails only on evidence: work that
   was expected and did not happen, an error that happened, a limit that
   was crossed. A fresh or idle process is healthy.
3. **Severity is decided once**, by the package author: which failures
   are degraded, partial or major, and which are public or team-only.
   The app can override any of them.
4. **The package exposes what the check needs.** If a check needs a
   number the package does not track (last success time, error count,
   connection state), the package adds it — a gap is fixed in the
   package, not worked around in the check.
5. **Tests for every verdict**: pass, warn, fail, startup grace, timeout,
   and the quiet case.
6. **Docs**: the README lists each check, what it means and how to wire
   it into `/readyz`.
7. **Released**: changelog entry, version bump, merged to main
   (publishing is automatic from main).

Adapters and providers contribute to their host's checks (a Postgres
queue adapter reports its connection and LISTEN state; a voice
provider reports credential validity and the provider's own status).

Packages with no runtime state (lint rules, build tools, type checkers,
UI primitives) are still reviewed one by one. They are marked
"not applicable" with the reason, never assumed.

## The status page

`status` gains "Import from your app": it reads `/readyz/describe` from
a verified target and proposes components (by `group`, named by
`title`) and checks (`$.checks.<name>.status` equals `pass`, HTTP
200–599, failure state from `impact`). Team-only checks become monitors
with no public component, so they alert the team and stay off the page.
Nothing is published until the owner approves. When the app later adds
checks, the page offers them.

## Order

1. `@absolutejs/health` 0.6: the contract, `describe`, the helpers.
2. `status`: Import from your app.
3. Tier 1 — packages that do work at runtime, in the order below
   (Sync first: it carries the false alarm that started this).
4. Tier 2 — adapters, providers and packs, each beside its host.
5. Tier 3 — everything else, reviewed one by one.

## What is left

Sorted on 2026-12-19 from each package's source and from what PAAS, onSpark,
Management, Closer Arcade and the shops have installed. It is a first sort: a
row is confirmed against the code when its turn comes.

| Status       | Packages | Means                                                                           |
| ------------ | -------- | ------------------------------------------------------------------------------- |
| `done`       | 24       | Published with checks                                                           |
| `next`       | 64       | One of our apps uses it and it needs its own checks                             |
| `with X`     | 53       | An adapter of a package still to do: both are done together                     |
| `check`      | 56       | An adapter of a finished package: confirm its failures are seen, and fix if not |
| `later`      | 17       | Needs checks, but none of our apps uses it yet                                  |
| `app`        | 4        | Our own app, not a package: it only turns on the checks of what it installed    |
| `not needed` | 49       | Nothing in it can break while a server runs                                     |

## Working beside other agents

Another agent is adding Doctor configuration across the same
repositories. Every package change here is made in its own git worktree
from the latest `origin/main`, touches only health files plus the
version, changelog and README section, and is rebased onto
`origin/main` immediately before it is pushed. A version already bumped
by someone else is bumped again, never overwritten. Main checkouts are
never edited.

## Packages (267)

### Tier 1 — runtime (96)

| Package                                   | Directory                     | Status                                            |
| ----------------------------------------- | ----------------------------- | ------------------------------------------------- |
| `@absolutejs/sync`                        | `sync`                        | done — 4.3.0                                      |
| `@absolutejs/queue`                       | `queue`                       | done — 0.11.1                                     |
| `@absolutejs/auth`                        | `auth`                        | done — 0.114.0                                    |
| `@absolutejs/ai`                          | `ai`                          | done — 0.12.0                                     |
| `@absolutejs/voice`                       | `voice`                       | done — 0.0.22-beta.693                            |
| `@absolutejs/email`                       | `email`                       | done — 0.13.1                                     |
| `@absolutejs/mcp`                         | `mcp`                         | done — 0.36.0                                     |
| `@absolutejs/rate-limit`                  | `rate-limit`                  | done — 0.9.0                                      |
| `@absolutejs/blob`                        | `blob`                        | done — 0.9.0                                      |
| `@absolutejs/rag`                         | `rag`                         | done — 0.29.0                                     |
| `@absolutejs/media`                       | `media`                       | done — 0.0.1-beta.28                              |
| `@absolutejs/meeting`                     | `meeting`                     | done — 0.0.1-beta.17                              |
| `@absolutejs/dispatch`                    | `dispatch`                    | done — 0.10.1                                     |
| `@absolutejs/billing`                     | `billing`                     | done — 0.23.0                                     |
| `@absolutejs/metering`                    | `metering`                    | done — 0.9.0                                      |
| `@absolutejs/errors`                      | `errors`                      | done — 0.12.5                                     |
| `@absolutejs/logs`                        | `logs`                        | done — 0.4.0                                      |
| `@absolutejs/telemetry`                   | `telemetry`                   | done — 0.4.2                                      |
| `@absolutejs/observability`               | `observability`               | done — 0.9.0                                      |
| `@absolutejs/metrics`                     | `metrics`                     | done — 0.7.0                                      |
| `@absolutejs/audit`                       | `audit`                       | done — 0.3.0                                      |
| `@absolutejs/secrets`                     | `secrets`                     | done — 0.12.0                                     |
| `@absolutejs/isolated-jsc`                | `isolated-jsc`                | next                                              |
| `@absolutejs/runtime`                     | `runtime`                     | next                                              |
| `@absolutejs/compute`                     | `compute`                     | later                                             |
| `@absolutejs/autoscaler`                  | `autoscaler`                  | next                                              |
| `@absolutejs/chat`                        | `chat`                        | later                                             |
| `@absolutejs/search`                      | `search`                      | next                                              |
| `@absolutejs/commerce`                    | `commerce`                    | next                                              |
| `@absolutejs/wallet`                      | `wallet`                      | next                                              |
| `@absolutejs/onchain`                     | `onchain`                     | later                                             |
| `@absolutejs/esign`                       | `esign`                       | next                                              |
| `@absolutejs/calendar`                    | `calendar`                    | next                                              |
| `@absolutejs/crm`                         | `crm`                         | next                                              |
| `@absolutejs/support`                     | `support`                     | next                                              |
| `@absolutejs/handoff`                     | `handoff`                     | next                                              |
| `@absolutejs/incidents`                   | `incidents`                   | next                                              |
| `@absolutejs/slo`                         | `slo`                         | not needed — only calculates                      |
| `@absolutejs/reliability`                 | `reliability`                 | later                                             |
| `@absolutejs/secure-messaging`            | `secure-messaging`            | next                                              |
| `@absolutejs/secure-messaging-federation` | `secure-messaging-federation` | next                                              |
| `@absolutejs/secure-transfer`             | `secure-transfer`             | next                                              |
| `@absolutejs/e2ee`                        | `e2ee`                        | next                                              |
| `@absolutejs/key-transparency`            | `key-transparency`            | next                                              |
| `@absolutejs/agent-exchange`              | `agent-exchange`              | next                                              |
| `@absolutejs/agent`                       | `agent`                       | next                                              |
| `@absolutejs/a2a`                         | `a2a`                         | next                                              |
| `@absolutejs/agents-mcp`                  | `agents-mcp`                  | later                                             |
| `@absolutejs/webmcp`                      | `webmcp`                      | next                                              |
| `@absolutejs/analytics`                   | `analytics`                   | next                                              |
| `@absolutejs/product-analytics`           | `product-analytics`           | next                                              |
| `@absolutejs/beacon`                      | `beacon`                      | next                                              |
| `@absolutejs/insights`                    | `insights`                    | next                                              |
| `@absolutejs/replay`                      | `replay`                      | next                                              |
| `@absolutejs/consent`                     | `consent`                     | next                                              |
| `@absolutejs/egress`                      | `egress`                      | next                                              |
| `@absolutejs/http`                        | `http`                        | later                                             |
| `@absolutejs/policy`                      | `policy`                      | next                                              |
| `@absolutejs/vulnerabilities`             | `vulnerabilities`             | next                                              |
| `@absolutejs/absolute`                    | `absolutejs`                  | next                                              |
| `@absolutejs/router`                      | `router`                      | next                                              |
| `@absolutejs/enrich`                      | `enrich`                      | next                                              |
| `@absolutejs/execution`                   | `execution`                   | next                                              |
| `@absolutejs/job-sources`                 | `job-sources`                 | later                                             |
| `@absolutejs/linked-providers`            | `linked-providers`            | next                                              |
| `@absolutejs/marketplace`                 | `marketplace`                 | not needed — only calculates                      |
| `@absolutejs/partnership`                 | `partnership`                 | next                                              |
| `@absolutejs/renown`                      | `renown`                      | not needed — only calculates                      |
| `@absolutejs/documents`                   | `documents`                   | next                                              |
| `@absolutejs/artifacts`                   | `artifacts`                   | next                                              |
| `@absolutejs/attach`                      | `attach`                      | next                                              |
| `@absolutejs/attest`                      | `attest`                      | next                                              |
| `@absolutejs/attribution`                 | `attribution`                 | next                                              |
| `@absolutejs/audience`                    | `audience`                    | next                                              |
| `@absolutejs/outcomes`                    | `outcomes`                    | next                                              |
| `@absolutejs/collectibles`                | `collectibles`                | not needed — only calculates                      |
| `@absolutejs/procore`                     | `procore`                     | later                                             |
| `@absolutejs/quickbooks`                  | `quickbooks`                  | later                                             |
| `@absolutejs/stock-images`                | `stock-images`                | next                                              |
| `@absolutejs/deploy`                      | `deploy`                      | next                                              |
| `@absolutejs/git`                         | `git`                         | next                                              |
| `@absolutejs/diagnostics`                 | `diagnostics`                 | next                                              |
| `@absolutejs/performance`                 | `performance`                 | next                                              |
| `@absolutejs/pwa`                         | `pwa`                         | next                                              |
| `@absolutejs/sync-expo`                   | `sync-expo`                   | not needed — runs in the browser or on the device |
| `@absolutejs/auth-expo`                   | `auth-expo`                   | not needed — runs in the browser or on the device |
| `@absolutejs/management` (private)        | `management`                  | app                                               |
| `@absolutejs/status` (private)            | `status`                      | app                                               |
| `@absolutejs/agency`                      | `agency`                      | next                                              |
| `@absolutejs/admin`                       | `admin`                       | not needed — only calculates                      |
| `@absolutejs/reports`                     | `reports`                     | not needed — only calculates                      |
| `@absolutejs/rules`                       | `rules`                       | next                                              |
| `@absolutejs/arazzo`                      | `arazzo`                      | next                                              |
| `@absolutejs/discover`                    | `discover`                    | next                                              |
| `@absolutejs/demo`                        | `demo`                        | not needed — developer tool                       |
| `@absolutejs/blog`                        | `blog`                        | not needed — only calculates                      |

### Tier 2 — adapters, providers and packs (149)

| Package                                              | Directory                                          | Status                                            |
| ---------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------- |
| `@absolutejs/agent-exchange-a2a`                     | `agent-exchange-providers/a2a`                     | with agent-exchange                               |
| `@absolutejs/agent-exchange-broker`                  | `agent-exchange-providers/broker`                  | with agent-exchange                               |
| `@absolutejs/agent-exchange-browser`                 | `agent-exchange-providers/browser`                 | with agent-exchange                               |
| `@absolutejs/browser-session`                        | `agent-exchange-providers/browser-session`         | next                                              |
| `@absolutejs/agent-exchange-provider-conformance`    | `agent-exchange-providers/conformance`             | not needed — developer tool                       |
| `@absolutejs/agent-exchange-destinations`            | `agent-exchange-providers/destinations`            | with agent-exchange                               |
| `@absolutejs/agent-exchange-discovery`               | `agent-exchange-providers/discovery`               | with agent-exchange                               |
| `@absolutejs/agent-exchange-google`                  | `agent-exchange-providers/google`                  | with agent-exchange                               |
| `@absolutejs/agent-exchange-http-destination`        | `agent-exchange-providers/http-destination`        | with agent-exchange                               |
| `@absolutejs/agent-exchange-local`                   | `agent-exchange-providers/local`                   | with agent-exchange                               |
| `@absolutejs/agent-exchange-mandate-stores`          | `agent-exchange-providers/mandate-stores`          | with agent-exchange                               |
| `@absolutejs/agent-exchange-mandate-webcrypto`       | `agent-exchange-providers/mandate-webcrypto`       | not needed — only calculates                      |
| `@absolutejs/agent-exchange-microsoft`               | `agent-exchange-providers/microsoft`               | with agent-exchange                               |
| `@absolutejs/agent-exchange-oauth`                   | `agent-exchange-providers/oauth`                   | with agent-exchange                               |
| `@absolutejs/agent-exchange-oauth-stores`            | `agent-exchange-providers/oauth-stores`            | with agent-exchange                               |
| `@absolutejs/agent-exchange-oauth-webcrypto`         | `agent-exchange-providers/oauth-webcrypto`         | not needed — only calculates                      |
| `@absolutejs/agent-exchange-permissions`             | `agent-exchange-providers/permissions`             | with agent-exchange                               |
| `@absolutejs/agent-exchange-postgres`                | `agent-exchange-providers/postgres`                | with agent-exchange                               |
| `@absolutejs/agent-exchange-secure-messaging`        | `agent-exchange-providers/secure-messaging`        | with agent-exchange                               |
| `@absolutejs/agent-exchange-secure-messaging-stores` | `agent-exchange-providers/secure-messaging-stores` | with agent-exchange                               |
| `@absolutejs/agent-exchange-webauthn`                | `agent-exchange-providers/webauthn`                | with agent-exchange                               |
| `@absolutejs/agent-exchange-email`                   | `agent-exchange-sources/email`                     | with agent-exchange                               |
| `@absolutejs/agent-conformance`                      | `agent-modules/conformance`                        | not needed — developer tool                       |
| `@absolutejs/agent-control`                          | `agent-modules/control`                            | later                                             |
| `@absolutejs/agent-discovery`                        | `agent-modules/discovery`                          | later                                             |
| `@absolutejs/agent-inbox`                            | `agent-modules/inbox`                              | later                                             |
| `@absolutejs/agent-memory`                           | `agent-modules/memory`                             | later                                             |
| `@absolutejs/agent-reputation`                       | `agent-modules/reputation`                         | next                                              |
| `@absolutejs/agent-runtime`                          | `agent-modules/runtime`                            | next                                              |
| `@absolutejs/agent-sandbox`                          | `agent-modules/sandbox`                            | later                                             |
| `@absolutejs/agent-trust`                            | `agent-modules/trust`                              | later                                             |
| `@absolutejs/public-agent-registry` (private)        | `agents`                                           | app                                               |
| `@absolutejs/audit-elysia`                           | `audit-adapters/elysia`                            | check                                             |
| `@absolutejs/audit-postgres`                         | `audit-adapters/postgres`                          | check                                             |
| `@absolutejs/audit-s3`                               | `audit-adapters/s3`                                | check                                             |
| `@absolutejs/auth-twilio`                            | `auth-adapters/twilio`                             | check — likely seen by auth                       |
| `@absolutejs/chat-matrix`                            | `chat-adapters/matrix`                             | with chat                                         |
| `@absolutejs/chat-slack`                             | `chat-adapters/slack`                              | with chat                                         |
| `@absolutejs/machines-bridge`                        | `commerce-adapters/bridge`                         | later                                             |
| `@absolutejs/commerce-customcat`                     | `commerce-adapters/customcat`                      | with commerce                                     |
| `@absolutejs/commerce-dubow`                         | `commerce-adapters/dubow`                          | with commerce                                     |
| `@absolutejs/commerce-easypost`                      | `commerce-adapters/easypost`                       | with commerce                                     |
| `@absolutejs/commerce-machines`                      | `commerce-adapters/machines`                       | next                                              |
| `@absolutejs/commerce-programs`                      | `commerce-adapters/programs`                       | not needed — only calculates                      |
| `@absolutejs/commerce-resend`                        | `commerce-adapters/resend`                         | with commerce                                     |
| `@absolutejs/commerce-square`                        | `commerce-adapters/square`                         | with commerce                                     |
| `@absolutejs/commerce-stores`                        | `commerce-adapters/stores`                         | with commerce                                     |
| `@absolutejs/commerce-stripe`                        | `commerce-adapters/stripe`                         | with commerce                                     |
| `@absolutejs/commerce-wishes`                        | `commerce-adapters/wishes`                         | with commerce                                     |
| `@absolutejs/commerce-barcodes`                      | `commerce-operations/barcodes`                     | not needed — only calculates                      |
| `@absolutejs/commerce-barcode-adapter-browser`       | `commerce-operations/browser`                      | not needed — runs in the browser or on the device |
| `@absolutejs/commerce-barcodes-bwip`                 | `commerce-operations/bwip`                         | not needed — only calculates                      |
| `@absolutejs/commerce-operations`                    | `commerce-operations/operations`                   | with commerce                                     |
| `@absolutejs/commerce-operations-procurement`        | `commerce-operations/procurement`                  | with commerce                                     |
| `@absolutejs/commerce-operations-promostandards`     | `commerce-operations/promostandards`               | with commerce                                     |
| `@absolutejs/commerce-barcode-adapter-zpl`           | `commerce-operations/zpl`                          | not needed — only calculates                      |
| `@absolutejs/dataset-github`                         | `dataset-adapters/github`                          | next                                              |
| `@absolutejs/dataset-gleif`                          | `dataset-adapters/gleif`                           | next                                              |
| `@absolutejs/dataset-sec-edgar`                      | `dataset-adapters/sec-edgar`                       | next                                              |
| `@absolutejs/devices`                                | `devices/packages/devices`                         | later                                             |
| `@absolutejs/devices-capacitor`                      | `devices/packages/devices-capacitor`               | not needed — runs in the browser or on the device |
| `@absolutejs/devices-expo`                           | `devices/packages/devices-expo`                    | not needed — runs in the browser or on the device |
| `@absolutejs/dispatch-apns`                          | `dispatch-adapters/apns`                           | check — likely seen by dispatch                   |
| `@absolutejs/dispatch-aws-end-user-messaging`        | `dispatch-adapters/aws-end-user-messaging`         | check — likely seen by dispatch                   |
| `@absolutejs/dispatch-fcm`                           | `dispatch-adapters/fcm`                            | check — likely seen by dispatch                   |
| `@absolutejs/dispatch-infobip`                       | `dispatch-adapters/infobip`                        | check — likely seen by dispatch                   |
| `@absolutejs/dispatch-postmark`                      | `dispatch-adapters/postmark`                       | check — likely seen by dispatch                   |
| `@absolutejs/dispatch-push-postgres`                 | `dispatch-adapters/push-postgres`                  | check — likely seen by dispatch                   |
| `@absolutejs/dispatch-resend`                        | `dispatch-adapters/resend`                         | check — likely seen by dispatch                   |
| `@absolutejs/dispatch-sinch`                         | `dispatch-adapters/sinch`                          | check — likely seen by dispatch                   |
| `@absolutejs/dispatch-smsboosting`                   | `dispatch-adapters/smsboosting`                    | check — likely seen by dispatch                   |
| `@absolutejs/dispatch-telnyx`                        | `dispatch-adapters/telnyx`                         | check — likely seen by dispatch                   |
| `@absolutejs/dispatch-twilio`                        | `dispatch-adapters/twilio`                         | check — likely seen by dispatch                   |
| `@absolutejs/dispatch-vonage`                        | `dispatch-adapters/vonage`                         | check — likely seen by dispatch                   |
| `@absolutejs/dispatch-whatsapp-cloud`                | `dispatch-adapters/whatsapp-cloud`                 | check — likely seen by dispatch                   |
| `@absolutejs/e2ee-mls`                               | `e2ee-providers/mls`                               | with e2ee                                         |
| `@absolutejs/e2ee-webcrypto`                         | `e2ee-providers/webcrypto`                         | not needed — only calculates                      |
| `@absolutejs/engagement-apollo`                      | `engagement-adapters/apollo`                       | with engagement                                   |
| `@absolutejs/engagement`                             | `engagement-adapters/core`                         | next                                              |
| `@absolutejs/engagement-moltsets`                    | `engagement-adapters/moltsets`                     | with engagement                                   |
| `@absolutejs/errors-postgres`                        | `errors-adapters/postgres`                         | check — likely seen by errors                     |
| `@absolutejs/esign-docusign`                         | `esign-adapters/docusign`                          | with esign                                        |
| `@absolutejs/esign-dropbox-sign`                     | `esign-adapters/dropbox-sign`                      | with esign                                        |
| `@absolutejs/key-transparency-memory`                | `key-transparency-providers/memory`                | not needed — only calculates                      |
| `@absolutejs/meeting-discord`                        | `meeting-adapters/discord`                         | check — likely seen by meeting                    |
| `@absolutejs/meeting-recall`                         | `meeting-adapters/recall`                          | check — likely seen by meeting                    |
| `@absolutejs/onchain-base`                           | `onchain-adapters/base`                            | with onchain                                      |
| `@absolutejs/queue-postgres`                         | `queue-adapters/postgres`                          | done — 0.3.0                                      |
| `@absolutejs/queue-redis`                            | `queue-adapters/redis`                             | done — 0.1.0                                      |
| `@absolutejs/rag-pinecone`                           | `rag-adapters/pinecone`                            | check — likely seen by rag                        |
| `@absolutejs/rag-postgres`                           | `rag-adapters/postgres`                            | check — likely seen by rag                        |
| `@absolutejs/rag-sqlite`                             | `rag-adapters/sqlite`                              | check — likely seen by rag                        |
| `@absolutejs/renown-core` (private)                  | `renown/core`                                      | not needed — only calculates                      |
| `@absolutejs/renown-web` (private)                   | `renown/web`                                       | app                                               |
| `@absolutejs/secure-messaging-store-conformance`     | `secure-messaging-adapters/conformance`            | not needed — developer tool                       |
| `@absolutejs/secure-messaging-postgres`              | `secure-messaging-adapters/postgres`               | with secure-messaging                             |
| `@absolutejs/secure-messaging-redis`                 | `secure-messaging-adapters/redis`                  | with secure-messaging                             |
| `@absolutejs/secure-messaging-federation-delivery`   | `secure-messaging-federation-adapters/delivery`    | with secure-messaging-federation                  |
| `@absolutejs/secure-messaging-federation-https`      | `secure-messaging-federation-adapters/https`       | with secure-messaging-federation                  |
| `@absolutejs/secure-messaging-federation-mimi`       | `secure-messaging-federation-adapters/mimi`        | with secure-messaging-federation                  |
| `@absolutejs/secure-messaging-federation-webcrypto`  | `secure-messaging-federation-adapters/webcrypto`   | not needed — only calculates                      |
| `@absolutejs/secure-transfer-local`                  | `secure-transfer-adapters/local`                   | with secure-transfer                              |
| `@absolutejs/secure-transfer-s3`                     | `secure-transfer-adapters/s3`                      | with secure-transfer                              |
| `@absolutejs/secure-transfer-webcrypto`              | `secure-transfer-providers/webcrypto`              | not needed — only calculates                      |
| `@absolutejs/stock-images-pexels`                    | `stock-images-providers/pexels`                    | with stock-images                                 |
| `@absolutejs/stock-images-unsplash`                  | `stock-images-providers/unsplash`                  | with stock-images                                 |
| `@absolutejs/sync-automerge`                         | `sync-adapters/automerge`                          | check — likely seen by sync                       |
| `@absolutejs/sync-bus-pg`                            | `sync-adapters/bus-pg`                             | check — likely seen by sync                       |
| `@absolutejs/sync-capacitor`                         | `sync-adapters/capacitor`                          | not needed — runs in the browser or on the device |
| `@absolutejs/sync-loro`                              | `sync-adapters/loro`                               | check — likely seen by sync                       |
| `@absolutejs/sync-pubsub`                            | `sync-adapters/pubsub`                             | check — likely seen by sync                       |
| `@absolutejs/sync-bus-redis`                         | `sync-adapters/redis`                              | check — likely seen by sync                       |
| `@absolutejs/sync-yjs`                               | `sync-adapters/yjs`                                | check — likely seen by sync                       |
| `@absolutejs/sync-pack-chat`                         | `sync-packs/chat`                                  | check — likely seen by sync                       |
| `@absolutejs/sync-pack-comments`                     | `sync-packs/comments`                              | check — likely seen by sync                       |
| `@absolutejs/sync-pack-counters`                     | `sync-packs/counters`                              | check — likely seen by sync                       |
| `@absolutejs/sync-pack-digest`                       | `sync-packs/digest`                                | check — likely seen by sync                       |
| `@absolutejs/sync-pack-favorites`                    | `sync-packs/favorites`                             | check — likely seen by sync                       |
| `@absolutejs/sync-pack-mentions`                     | `sync-packs/mentions`                              | check — likely seen by sync                       |
| `@absolutejs/sync-pack-notifications`                | `sync-packs/notifications`                         | check — likely seen by sync                       |
| `@absolutejs/sync-pack-presence`                     | `sync-packs/presence`                              | check — likely seen by sync                       |
| `@absolutejs/sync-pack-triage`                       | `sync-packs/triage`                                | check — likely seen by sync                       |
| `@absolutejs/sync-pack-utils`                        | `sync-packs/utils`                                 | check — likely seen by sync                       |
| `@absolutejs/voice-assemblyai`                       | `voice-adapters/assemblyai`                        | check — likely seen by voice                      |
| `@absolutejs/voice-azure`                            | `voice-adapters/azure`                             | check — likely seen by voice                      |
| `@absolutejs/voice-cartesia`                         | `voice-adapters/cartesia`                          | check — likely seen by voice                      |
| `@absolutejs/voice-deepgram`                         | `voice-adapters/deepgram`                          | check — likely seen by voice                      |
| `@absolutejs/voice-elevenlabs`                       | `voice-adapters/elevenlabs`                        | check — likely seen by voice                      |
| `@absolutejs/voice-gemini`                           | `voice-adapters/gemini`                            | check — likely seen by voice                      |
| `@absolutejs/voice-gladia`                           | `voice-adapters/gladia`                            | check — likely seen by voice                      |
| `@absolutejs/voice-google-speech`                    | `voice-adapters/google-speech`                     | check — likely seen by voice                      |
| `@absolutejs/voice-lmnt`                             | `voice-adapters/lmnt`                              | check — likely seen by voice                      |
| `@absolutejs/voice-neets`                            | `voice-adapters/neets`                             | check — likely seen by voice                      |
| `@absolutejs/voice-openai`                           | `voice-adapters/openai`                            | check — likely seen by voice                      |
| `@absolutejs/voice-openai-whisper`                   | `voice-adapters/openai-whisper`                    | check — likely seen by voice                      |
| `@absolutejs/voice-playht`                           | `voice-adapters/playht`                            | check — likely seen by voice                      |
| `@absolutejs/voice-rime`                             | `voice-adapters/rime`                              | check — likely seen by voice                      |
| `@absolutejs/voice-smallest`                         | `voice-adapters/smallest`                          | check — likely seen by voice                      |
| `@absolutejs/voice-soniox`                           | `voice-adapters/soniox`                            | check — likely seen by voice                      |
| `@absolutejs/voice-speechmatics`                     | `voice-adapters/speechmatics`                      | check — likely seen by voice                      |
| `@absolutejs/vulnerabilities-epss`                   | `vulnerabilities-adapters/epss`                    | with vulnerabilities                              |
| `@absolutejs/vulnerabilities-kev`                    | `vulnerabilities-adapters/kev`                     | with vulnerabilities                              |
| `@absolutejs/vulnerabilities-osv`                    | `vulnerabilities-adapters/osv`                     | with vulnerabilities                              |
| `@absolutejs/vulnerabilities-postgres`               | `vulnerabilities-adapters/postgres`                | with vulnerabilities                              |
| `@absolutejs/vulnerabilities-ubuntu`                 | `vulnerabilities-adapters/ubuntu`                  | with vulnerabilities                              |
| `@absolutejs/vulnerabilities-report`                 | `vulnerabilities-modules/report`                   | not needed — only calculates                      |
| `@absolutejs/vulnerabilities-witness`                | `vulnerabilities-modules/witness`                  | next                                              |
| `@absolutejs/vulnerabilities-worker`                 | `vulnerabilities-modules/worker`                   | next                                              |
| `@absolutejs/wallet-stripe`                          | `wallet-adapters/stripe`                           | with wallet                                       |

### Tier 3 — reviewed one by one (22)

| Package                         | Directory           | Status                                            |
| ------------------------------- | ------------------- | ------------------------------------------------- |
| `@absolutejs/angular-check`     | `angular-check`     | not needed — developer tool                       |
| `@absolutejs/audience-audiense` | `audience-audiense` | with audience                                     |
| `@absolutejs/changelog`         | `changelog`         | not needed — developer tool                       |
| `@absolutejs/cli`               | `cli`               | not needed — developer tool                       |
| `@absolutejs/compliance`        | `compliance`        | next                                              |
| `@absolutejs/dbml`              | `dbml`              | not needed — developer tool                       |
| `@absolutejs/doctor`            | `doctor`            | not needed — developer tool                       |
| `@absolutejs/eden`              | `eden`              | not needed — only calculates                      |
| `@absolutejs/hcss`              | `hcss`              | not needed — runs in the browser or on the device |
| `@absolutejs/health`            | `health`            | not needed — the checks themselves                |
| `@absolutejs/hotkeys`           | `hotkeys`           | not needed — runs in the browser or on the device |
| `@absolutejs/manifest`          | `manifest`          | not needed — developer tool                       |
| `@absolutejs/rapier3d`          | `rapier3d`          | not needed — runs in the browser or on the device |
| `@absolutejs/rendering`         | `rendering`         | not needed — runs in the browser or on the device |
| `@absolutejs/scoped-state`      | `scoped-state`      | not needed — runs in the browser or on the device |
| `@absolutejs/scripts` (private) | `scripts`           | not needed — developer tool                       |
| `@absolutejs/svg-parts`         | `svg-parts`         | not needed — runs in the browser or on the device |
| `@absolutejs/theme`             | `theme`             | not needed — runs in the browser or on the device |
| `@absolutejs/tour`              | `tour`              | not needed — runs in the browser or on the device |
| `@absolutejs/voice-tester`      | `voice-tester`      | not needed — developer tool                       |
| `@absolutejs/vue-check`         | `vue-check`         | not needed — developer tool                       |
| `@absolutejs/vue-composables`   | `vue-composables`   | not needed — runs in the browser or on the device |
