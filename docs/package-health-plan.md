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

| Package                                   | Directory                     | Status                 |
| ----------------------------------------- | ----------------------------- | ---------------------- |
| `@absolutejs/sync`                        | `sync`                        | done — 4.3.0           |
| `@absolutejs/queue`                       | `queue`                       | done — 0.11.1          |
| `@absolutejs/auth`                        | `auth`                        | done — 0.114.0         |
| `@absolutejs/ai`                          | `ai`                          | done — 0.12.0          |
| `@absolutejs/voice`                       | `voice`                       | done — 0.0.22-beta.693 |
| `@absolutejs/email`                       | `email`                       | done — 0.13.1          |
| `@absolutejs/mcp`                         | `mcp`                         | done — 0.36.0          |
| `@absolutejs/rate-limit`                  | `rate-limit`                  | done — 0.9.0           |
| `@absolutejs/blob`                        | `blob`                        | done — 0.9.0           |
| `@absolutejs/rag`                         | `rag`                         | done — 0.29.0          |
| `@absolutejs/media`                       | `media`                       | done — 0.0.1-beta.28   |
| `@absolutejs/meeting`                     | `meeting`                     | done — 0.0.1-beta.17   |
| `@absolutejs/dispatch`                    | `dispatch`                    | done — 0.10.1          |
| `@absolutejs/billing`                     | `billing`                     | done — 0.23.0          |
| `@absolutejs/metering`                    | `metering`                    | done — 0.9.0           |
| `@absolutejs/errors`                      | `errors`                      | done — 0.12.5          |
| `@absolutejs/logs`                        | `logs`                        | done — 0.4.0           |
| `@absolutejs/telemetry`                   | `telemetry`                   | todo                   |
| `@absolutejs/observability`               | `observability`               | todo                   |
| `@absolutejs/metrics`                     | `metrics`                     | todo                   |
| `@absolutejs/audit`                       | `audit`                       | todo                   |
| `@absolutejs/secrets`                     | `secrets`                     | todo                   |
| `@absolutejs/isolated-jsc`                | `isolated-jsc`                | todo                   |
| `@absolutejs/runtime`                     | `runtime`                     | todo                   |
| `@absolutejs/compute`                     | `compute`                     | todo                   |
| `@absolutejs/autoscaler`                  | `autoscaler`                  | todo                   |
| `@absolutejs/chat`                        | `chat`                        | todo                   |
| `@absolutejs/search`                      | `search`                      | todo                   |
| `@absolutejs/commerce`                    | `commerce`                    | todo                   |
| `@absolutejs/wallet`                      | `wallet`                      | todo                   |
| `@absolutejs/onchain`                     | `onchain`                     | todo                   |
| `@absolutejs/esign`                       | `esign`                       | todo                   |
| `@absolutejs/calendar`                    | `calendar`                    | todo                   |
| `@absolutejs/crm`                         | `crm`                         | todo                   |
| `@absolutejs/support`                     | `support`                     | todo                   |
| `@absolutejs/handoff`                     | `handoff`                     | todo                   |
| `@absolutejs/incidents`                   | `incidents`                   | todo                   |
| `@absolutejs/slo`                         | `slo`                         | todo                   |
| `@absolutejs/reliability`                 | `reliability`                 | todo                   |
| `@absolutejs/secure-messaging`            | `secure-messaging`            | todo                   |
| `@absolutejs/secure-messaging-federation` | `secure-messaging-federation` | todo                   |
| `@absolutejs/secure-transfer`             | `secure-transfer`             | todo                   |
| `@absolutejs/e2ee`                        | `e2ee`                        | todo                   |
| `@absolutejs/key-transparency`            | `key-transparency`            | todo                   |
| `@absolutejs/agent-exchange`              | `agent-exchange`              | todo                   |
| `@absolutejs/agent`                       | `agent`                       | todo                   |
| `@absolutejs/a2a`                         | `a2a`                         | todo                   |
| `@absolutejs/agents-mcp`                  | `agents-mcp`                  | todo                   |
| `@absolutejs/webmcp`                      | `webmcp`                      | todo                   |
| `@absolutejs/analytics`                   | `analytics`                   | todo                   |
| `@absolutejs/product-analytics`           | `product-analytics`           | todo                   |
| `@absolutejs/beacon`                      | `beacon`                      | todo                   |
| `@absolutejs/insights`                    | `insights`                    | todo                   |
| `@absolutejs/replay`                      | `replay`                      | todo                   |
| `@absolutejs/consent`                     | `consent`                     | todo                   |
| `@absolutejs/egress`                      | `egress`                      | todo                   |
| `@absolutejs/http`                        | `http`                        | todo                   |
| `@absolutejs/policy`                      | `policy`                      | todo                   |
| `@absolutejs/vulnerabilities`             | `vulnerabilities`             | todo                   |
| `@absolutejs/absolute`                    | `absolutejs`                  | todo                   |
| `@absolutejs/router`                      | `router`                      | todo                   |
| `@absolutejs/enrich`                      | `enrich`                      | todo                   |
| `@absolutejs/execution`                   | `execution`                   | todo                   |
| `@absolutejs/job-sources`                 | `job-sources`                 | todo                   |
| `@absolutejs/linked-providers`            | `linked-providers`            | todo                   |
| `@absolutejs/marketplace`                 | `marketplace`                 | todo                   |
| `@absolutejs/partnership`                 | `partnership`                 | todo                   |
| `@absolutejs/renown`                      | `renown`                      | todo                   |
| `@absolutejs/documents`                   | `documents`                   | todo                   |
| `@absolutejs/artifacts`                   | `artifacts`                   | todo                   |
| `@absolutejs/attach`                      | `attach`                      | todo                   |
| `@absolutejs/attest`                      | `attest`                      | todo                   |
| `@absolutejs/attribution`                 | `attribution`                 | todo                   |
| `@absolutejs/audience`                    | `audience`                    | todo                   |
| `@absolutejs/outcomes`                    | `outcomes`                    | todo                   |
| `@absolutejs/collectibles`                | `collectibles`                | todo                   |
| `@absolutejs/procore`                     | `procore`                     | todo                   |
| `@absolutejs/quickbooks`                  | `quickbooks`                  | todo                   |
| `@absolutejs/stock-images`                | `stock-images`                | todo                   |
| `@absolutejs/deploy`                      | `deploy`                      | todo                   |
| `@absolutejs/git`                         | `git`                         | todo                   |
| `@absolutejs/diagnostics`                 | `diagnostics`                 | todo                   |
| `@absolutejs/performance`                 | `performance`                 | todo                   |
| `@absolutejs/pwa`                         | `pwa`                         | todo                   |
| `@absolutejs/sync-expo`                   | `sync-expo`                   | todo                   |
| `@absolutejs/auth-expo`                   | `auth-expo`                   | todo                   |
| `@absolutejs/management` (private)        | `management`                  | todo                   |
| `@absolutejs/status` (private)            | `status`                      | todo                   |
| `@absolutejs/agency`                      | `agency`                      | todo                   |
| `@absolutejs/admin`                       | `admin`                       | todo                   |
| `@absolutejs/reports`                     | `reports`                     | todo                   |
| `@absolutejs/rules`                       | `rules`                       | todo                   |
| `@absolutejs/arazzo`                      | `arazzo`                      | todo                   |
| `@absolutejs/discover`                    | `discover`                    | todo                   |
| `@absolutejs/demo`                        | `demo`                        | todo                   |
| `@absolutejs/blog`                        | `blog`                        | todo                   |

### Tier 2 — adapters, providers and packs (149)

| Package                                              | Directory                                          | Status       |
| ---------------------------------------------------- | -------------------------------------------------- | ------------ |
| `@absolutejs/agent-exchange-a2a`                     | `agent-exchange-providers/a2a`                     | todo         |
| `@absolutejs/agent-exchange-broker`                  | `agent-exchange-providers/broker`                  | todo         |
| `@absolutejs/agent-exchange-browser`                 | `agent-exchange-providers/browser`                 | todo         |
| `@absolutejs/browser-session`                        | `agent-exchange-providers/browser-session`         | todo         |
| `@absolutejs/agent-exchange-provider-conformance`    | `agent-exchange-providers/conformance`             | todo         |
| `@absolutejs/agent-exchange-destinations`            | `agent-exchange-providers/destinations`            | todo         |
| `@absolutejs/agent-exchange-discovery`               | `agent-exchange-providers/discovery`               | todo         |
| `@absolutejs/agent-exchange-google`                  | `agent-exchange-providers/google`                  | todo         |
| `@absolutejs/agent-exchange-http-destination`        | `agent-exchange-providers/http-destination`        | todo         |
| `@absolutejs/agent-exchange-local`                   | `agent-exchange-providers/local`                   | todo         |
| `@absolutejs/agent-exchange-mandate-stores`          | `agent-exchange-providers/mandate-stores`          | todo         |
| `@absolutejs/agent-exchange-mandate-webcrypto`       | `agent-exchange-providers/mandate-webcrypto`       | todo         |
| `@absolutejs/agent-exchange-microsoft`               | `agent-exchange-providers/microsoft`               | todo         |
| `@absolutejs/agent-exchange-oauth`                   | `agent-exchange-providers/oauth`                   | todo         |
| `@absolutejs/agent-exchange-oauth-stores`            | `agent-exchange-providers/oauth-stores`            | todo         |
| `@absolutejs/agent-exchange-oauth-webcrypto`         | `agent-exchange-providers/oauth-webcrypto`         | todo         |
| `@absolutejs/agent-exchange-permissions`             | `agent-exchange-providers/permissions`             | todo         |
| `@absolutejs/agent-exchange-postgres`                | `agent-exchange-providers/postgres`                | todo         |
| `@absolutejs/agent-exchange-secure-messaging`        | `agent-exchange-providers/secure-messaging`        | todo         |
| `@absolutejs/agent-exchange-secure-messaging-stores` | `agent-exchange-providers/secure-messaging-stores` | todo         |
| `@absolutejs/agent-exchange-webauthn`                | `agent-exchange-providers/webauthn`                | todo         |
| `@absolutejs/agent-exchange-email`                   | `agent-exchange-sources/email`                     | todo         |
| `@absolutejs/agent-conformance`                      | `agent-modules/conformance`                        | todo         |
| `@absolutejs/agent-control`                          | `agent-modules/control`                            | todo         |
| `@absolutejs/agent-discovery`                        | `agent-modules/discovery`                          | todo         |
| `@absolutejs/agent-inbox`                            | `agent-modules/inbox`                              | todo         |
| `@absolutejs/agent-memory`                           | `agent-modules/memory`                             | todo         |
| `@absolutejs/agent-reputation`                       | `agent-modules/reputation`                         | todo         |
| `@absolutejs/agent-runtime`                          | `agent-modules/runtime`                            | todo         |
| `@absolutejs/agent-sandbox`                          | `agent-modules/sandbox`                            | todo         |
| `@absolutejs/agent-trust`                            | `agent-modules/trust`                              | todo         |
| `@absolutejs/public-agent-registry` (private)        | `agents`                                           | todo         |
| `@absolutejs/audit-elysia`                           | `audit-adapters/elysia`                            | todo         |
| `@absolutejs/audit-postgres`                         | `audit-adapters/postgres`                          | todo         |
| `@absolutejs/audit-s3`                               | `audit-adapters/s3`                                | todo         |
| `@absolutejs/auth-twilio`                            | `auth-adapters/twilio`                             | todo         |
| `@absolutejs/chat-matrix`                            | `chat-adapters/matrix`                             | todo         |
| `@absolutejs/chat-slack`                             | `chat-adapters/slack`                              | todo         |
| `@absolutejs/machines-bridge`                        | `commerce-adapters/bridge`                         | todo         |
| `@absolutejs/commerce-customcat`                     | `commerce-adapters/customcat`                      | todo         |
| `@absolutejs/commerce-dubow`                         | `commerce-adapters/dubow`                          | todo         |
| `@absolutejs/commerce-easypost`                      | `commerce-adapters/easypost`                       | todo         |
| `@absolutejs/commerce-machines`                      | `commerce-adapters/machines`                       | todo         |
| `@absolutejs/commerce-programs`                      | `commerce-adapters/programs`                       | todo         |
| `@absolutejs/commerce-resend`                        | `commerce-adapters/resend`                         | todo         |
| `@absolutejs/commerce-square`                        | `commerce-adapters/square`                         | todo         |
| `@absolutejs/commerce-stores`                        | `commerce-adapters/stores`                         | todo         |
| `@absolutejs/commerce-stripe`                        | `commerce-adapters/stripe`                         | todo         |
| `@absolutejs/commerce-wishes`                        | `commerce-adapters/wishes`                         | todo         |
| `@absolutejs/commerce-barcodes`                      | `commerce-operations/barcodes`                     | todo         |
| `@absolutejs/commerce-barcode-adapter-browser`       | `commerce-operations/browser`                      | todo         |
| `@absolutejs/commerce-barcodes-bwip`                 | `commerce-operations/bwip`                         | todo         |
| `@absolutejs/commerce-operations`                    | `commerce-operations/operations`                   | todo         |
| `@absolutejs/commerce-operations-procurement`        | `commerce-operations/procurement`                  | todo         |
| `@absolutejs/commerce-operations-promostandards`     | `commerce-operations/promostandards`               | todo         |
| `@absolutejs/commerce-barcode-adapter-zpl`           | `commerce-operations/zpl`                          | todo         |
| `@absolutejs/dataset-github`                         | `dataset-adapters/github`                          | todo         |
| `@absolutejs/dataset-gleif`                          | `dataset-adapters/gleif`                           | todo         |
| `@absolutejs/dataset-sec-edgar`                      | `dataset-adapters/sec-edgar`                       | todo         |
| `@absolutejs/devices`                                | `devices/packages/devices`                         | todo         |
| `@absolutejs/devices-capacitor`                      | `devices/packages/devices-capacitor`               | todo         |
| `@absolutejs/devices-expo`                           | `devices/packages/devices-expo`                    | todo         |
| `@absolutejs/dispatch-apns`                          | `dispatch-adapters/apns`                           | todo         |
| `@absolutejs/dispatch-aws-end-user-messaging`        | `dispatch-adapters/aws-end-user-messaging`         | todo         |
| `@absolutejs/dispatch-fcm`                           | `dispatch-adapters/fcm`                            | todo         |
| `@absolutejs/dispatch-infobip`                       | `dispatch-adapters/infobip`                        | todo         |
| `@absolutejs/dispatch-postmark`                      | `dispatch-adapters/postmark`                       | todo         |
| `@absolutejs/dispatch-push-postgres`                 | `dispatch-adapters/push-postgres`                  | todo         |
| `@absolutejs/dispatch-resend`                        | `dispatch-adapters/resend`                         | todo         |
| `@absolutejs/dispatch-sinch`                         | `dispatch-adapters/sinch`                          | todo         |
| `@absolutejs/dispatch-smsboosting`                   | `dispatch-adapters/smsboosting`                    | todo         |
| `@absolutejs/dispatch-telnyx`                        | `dispatch-adapters/telnyx`                         | todo         |
| `@absolutejs/dispatch-twilio`                        | `dispatch-adapters/twilio`                         | todo         |
| `@absolutejs/dispatch-vonage`                        | `dispatch-adapters/vonage`                         | todo         |
| `@absolutejs/dispatch-whatsapp-cloud`                | `dispatch-adapters/whatsapp-cloud`                 | todo         |
| `@absolutejs/e2ee-mls`                               | `e2ee-providers/mls`                               | todo         |
| `@absolutejs/e2ee-webcrypto`                         | `e2ee-providers/webcrypto`                         | todo         |
| `@absolutejs/engagement-apollo`                      | `engagement-adapters/apollo`                       | todo         |
| `@absolutejs/engagement`                             | `engagement-adapters/core`                         | todo         |
| `@absolutejs/engagement-moltsets`                    | `engagement-adapters/moltsets`                     | todo         |
| `@absolutejs/errors-postgres`                        | `errors-adapters/postgres`                         | todo         |
| `@absolutejs/esign-docusign`                         | `esign-adapters/docusign`                          | todo         |
| `@absolutejs/esign-dropbox-sign`                     | `esign-adapters/dropbox-sign`                      | todo         |
| `@absolutejs/key-transparency-memory`                | `key-transparency-providers/memory`                | todo         |
| `@absolutejs/meeting-discord`                        | `meeting-adapters/discord`                         | todo         |
| `@absolutejs/meeting-recall`                         | `meeting-adapters/recall`                          | todo         |
| `@absolutejs/onchain-base`                           | `onchain-adapters/base`                            | todo         |
| `@absolutejs/queue-postgres`                         | `queue-adapters/postgres`                          | done — 0.3.0 |
| `@absolutejs/queue-redis`                            | `queue-adapters/redis`                             | done — 0.1.0 |
| `@absolutejs/rag-pinecone`                           | `rag-adapters/pinecone`                            | todo         |
| `@absolutejs/rag-postgres`                           | `rag-adapters/postgres`                            | todo         |
| `@absolutejs/rag-sqlite`                             | `rag-adapters/sqlite`                              | todo         |
| `@absolutejs/renown-core` (private)                  | `renown/core`                                      | todo         |
| `@absolutejs/renown-web` (private)                   | `renown/web`                                       | todo         |
| `@absolutejs/secure-messaging-store-conformance`     | `secure-messaging-adapters/conformance`            | todo         |
| `@absolutejs/secure-messaging-postgres`              | `secure-messaging-adapters/postgres`               | todo         |
| `@absolutejs/secure-messaging-redis`                 | `secure-messaging-adapters/redis`                  | todo         |
| `@absolutejs/secure-messaging-federation-delivery`   | `secure-messaging-federation-adapters/delivery`    | todo         |
| `@absolutejs/secure-messaging-federation-https`      | `secure-messaging-federation-adapters/https`       | todo         |
| `@absolutejs/secure-messaging-federation-mimi`       | `secure-messaging-federation-adapters/mimi`        | todo         |
| `@absolutejs/secure-messaging-federation-webcrypto`  | `secure-messaging-federation-adapters/webcrypto`   | todo         |
| `@absolutejs/secure-transfer-local`                  | `secure-transfer-adapters/local`                   | todo         |
| `@absolutejs/secure-transfer-s3`                     | `secure-transfer-adapters/s3`                      | todo         |
| `@absolutejs/secure-transfer-webcrypto`              | `secure-transfer-providers/webcrypto`              | todo         |
| `@absolutejs/stock-images-pexels`                    | `stock-images-providers/pexels`                    | todo         |
| `@absolutejs/stock-images-unsplash`                  | `stock-images-providers/unsplash`                  | todo         |
| `@absolutejs/sync-automerge`                         | `sync-adapters/automerge`                          | todo         |
| `@absolutejs/sync-bus-pg`                            | `sync-adapters/bus-pg`                             | todo         |
| `@absolutejs/sync-capacitor`                         | `sync-adapters/capacitor`                          | todo         |
| `@absolutejs/sync-loro`                              | `sync-adapters/loro`                               | todo         |
| `@absolutejs/sync-pubsub`                            | `sync-adapters/pubsub`                             | todo         |
| `@absolutejs/sync-bus-redis`                         | `sync-adapters/redis`                              | todo         |
| `@absolutejs/sync-yjs`                               | `sync-adapters/yjs`                                | todo         |
| `@absolutejs/sync-pack-chat`                         | `sync-packs/chat`                                  | todo         |
| `@absolutejs/sync-pack-comments`                     | `sync-packs/comments`                              | todo         |
| `@absolutejs/sync-pack-counters`                     | `sync-packs/counters`                              | todo         |
| `@absolutejs/sync-pack-digest`                       | `sync-packs/digest`                                | todo         |
| `@absolutejs/sync-pack-favorites`                    | `sync-packs/favorites`                             | todo         |
| `@absolutejs/sync-pack-mentions`                     | `sync-packs/mentions`                              | todo         |
| `@absolutejs/sync-pack-notifications`                | `sync-packs/notifications`                         | todo         |
| `@absolutejs/sync-pack-presence`                     | `sync-packs/presence`                              | todo         |
| `@absolutejs/sync-pack-triage`                       | `sync-packs/triage`                                | todo         |
| `@absolutejs/sync-pack-utils`                        | `sync-packs/utils`                                 | todo         |
| `@absolutejs/voice-assemblyai`                       | `voice-adapters/assemblyai`                        | todo         |
| `@absolutejs/voice-azure`                            | `voice-adapters/azure`                             | todo         |
| `@absolutejs/voice-cartesia`                         | `voice-adapters/cartesia`                          | todo         |
| `@absolutejs/voice-deepgram`                         | `voice-adapters/deepgram`                          | todo         |
| `@absolutejs/voice-elevenlabs`                       | `voice-adapters/elevenlabs`                        | todo         |
| `@absolutejs/voice-gemini`                           | `voice-adapters/gemini`                            | todo         |
| `@absolutejs/voice-gladia`                           | `voice-adapters/gladia`                            | todo         |
| `@absolutejs/voice-google-speech`                    | `voice-adapters/google-speech`                     | todo         |
| `@absolutejs/voice-lmnt`                             | `voice-adapters/lmnt`                              | todo         |
| `@absolutejs/voice-neets`                            | `voice-adapters/neets`                             | todo         |
| `@absolutejs/voice-openai`                           | `voice-adapters/openai`                            | todo         |
| `@absolutejs/voice-openai-whisper`                   | `voice-adapters/openai-whisper`                    | todo         |
| `@absolutejs/voice-playht`                           | `voice-adapters/playht`                            | todo         |
| `@absolutejs/voice-rime`                             | `voice-adapters/rime`                              | todo         |
| `@absolutejs/voice-smallest`                         | `voice-adapters/smallest`                          | todo         |
| `@absolutejs/voice-soniox`                           | `voice-adapters/soniox`                            | todo         |
| `@absolutejs/voice-speechmatics`                     | `voice-adapters/speechmatics`                      | todo         |
| `@absolutejs/vulnerabilities-epss`                   | `vulnerabilities-adapters/epss`                    | todo         |
| `@absolutejs/vulnerabilities-kev`                    | `vulnerabilities-adapters/kev`                     | todo         |
| `@absolutejs/vulnerabilities-osv`                    | `vulnerabilities-adapters/osv`                     | todo         |
| `@absolutejs/vulnerabilities-postgres`               | `vulnerabilities-adapters/postgres`                | todo         |
| `@absolutejs/vulnerabilities-ubuntu`                 | `vulnerabilities-adapters/ubuntu`                  | todo         |
| `@absolutejs/vulnerabilities-report`                 | `vulnerabilities-modules/report`                   | todo         |
| `@absolutejs/vulnerabilities-witness`                | `vulnerabilities-modules/witness`                  | todo         |
| `@absolutejs/vulnerabilities-worker`                 | `vulnerabilities-modules/worker`                   | todo         |
| `@absolutejs/wallet-stripe`                          | `wallet-adapters/stripe`                           | todo         |

### Tier 3 — reviewed one by one (22)

| Package                         | Directory           | Status |
| ------------------------------- | ------------------- | ------ |
| `@absolutejs/angular-check`     | `angular-check`     | todo   |
| `@absolutejs/audience-audiense` | `audience-audiense` | todo   |
| `@absolutejs/changelog`         | `changelog`         | todo   |
| `@absolutejs/cli`               | `cli`               | todo   |
| `@absolutejs/compliance`        | `compliance`        | todo   |
| `@absolutejs/dbml`              | `dbml`              | todo   |
| `@absolutejs/doctor`            | `doctor`            | todo   |
| `@absolutejs/eden`              | `eden`              | todo   |
| `@absolutejs/hcss`              | `hcss`              | todo   |
| `@absolutejs/health`            | `health`            | todo   |
| `@absolutejs/hotkeys`           | `hotkeys`           | todo   |
| `@absolutejs/manifest`          | `manifest`          | todo   |
| `@absolutejs/rapier3d`          | `rapier3d`          | todo   |
| `@absolutejs/rendering`         | `rendering`         | todo   |
| `@absolutejs/scoped-state`      | `scoped-state`      | todo   |
| `@absolutejs/scripts` (private) | `scripts`           | todo   |
| `@absolutejs/svg-parts`         | `svg-parts`         | todo   |
| `@absolutejs/theme`             | `theme`             | todo   |
| `@absolutejs/tour`              | `tour`              | todo   |
| `@absolutejs/voice-tester`      | `voice-tester`      | todo   |
| `@absolutejs/vue-check`         | `vue-check`         | todo   |
| `@absolutejs/vue-composables`   | `vue-composables`   | todo   |
