# Rezlee launch monitoring

The private production dashboard is at `/admin/launch`. Its account filter accepts an internal account UUID. It reads current database state on each visit. The linked full report adds a Vercel function window, traffic by mobile route, backup age, activation cohorts and daily record activity. Inspect the observation timestamp before acting.

## What a count means

| Signal | Interpretation |
| --- | --- |
| Authenticated mobile request | One selected app endpoint response after verified account access. The stage, HTTP status, duration and account reference expire after 30 days. A 202 can precede a failed background job. |
| Deck hosted sign-in | One saved intent. Pending, expired, cancelled and completed are distinct. Import jobs and provider sync runs are separate stages. |
| Green Button job | A recorded sync or connection check. The stored phase distinguishes waiting for an account, wrong utility, no bills, saved bills and failed import. Customer cancellations stay separate. |
| Outbound HTTP | One server-side Undici request to an allowlisted vendor origin. A retry adds a request. Counts start at rollout. Times end at response headers. SDK transports outside Undici and vendor-internal calls are outside this metric. |
| AI demand | Application usage rows, admitted work by feature, outbound vendor requests and app HTTP results are separate series. An allowance refusal can return 402/429 before a model call. Reserved US cents are separate from invoiced charges. |
| First value | One bill, Vault file, task, repair, inventory item or expense saved within 24 hours of signup. Exclude registered test accounts and immature cohorts. Imported records count. Retention measures another saved record, including an import. |
| Mobile crash coverage | Existing Sentry privacy filtering remains active. Session tracking is off. Use release-specific error counts and store vitals. Verify symbols and delivery using a controlled release-build fixture. |

## Incident response

Raza is the initial operator. Open the latest incident email and follow its link. Inspect affected providers, releases, HTTP status and time window. Use the account filter and job reference for the individual report. For user-action states, check whether consent, verification or a new statement is outstanding. For 429s, inspect the application allowance and upstream rate limit separately. For repeated 5xx or network errors, inspect the vendor and the affected route. Confirm recovery with fresh measurements and a successful customer journey before closing.

Checks send transition emails to the configured Rezlee support mailbox. Unavailable observations do not close an open incident. The delivery queue retries with a stable Resend idempotency key. Its acceptance timestamp is distinct from an inbox delivery receipt. Test the route with a labelled drill and verify the receiving mailbox.

## Operation

The SQL migration is additive and restricts monitoring functions and tables to the service role. Production rollout uses the project's established migration and deployment process. Keep project IDs, tool locations, scheduler tokens and private output outside the repository.

The external reporter runs `python3 ops/launch/run.py --config <private-config.json> --state <private-state-dir> --publish`. It requires an authenticated Supabase CLI supporting read-only queries and a Vercel CLI supporting metrics. Config keys are `supabase`, `project_ref`, `vercel`, `vercel_project`, `vercel_workdir` and `backup_status`. The optional Sentry source additionally needs `sentry_org`, `sentry_project_id` and a process-scoped read token. Collected data stays aggregate. The publish operation writes only the private report and alert outbox. The report host needs persistent private state for debounce and recovery.

The independent scheduler invokes the health and mail routes with a scoped secret. A missing report for 40 minutes raises a collector-coverage incident. Scheduled provider, queue and AI budget checks continue independently of the report host. A simultaneous failure of the scheduler, deployment or notification provider requires an outside availability check.

To roll back web instrumentation, restore the previously verified Vercel deployment. Pause only the two launch-specific scheduler entries and the report sampler if retiring monitoring. Existing backup, provider, and account-deletion jobs have separate owners and schedules.

## Hosted founder overview
The default operator route is /admin/launch. Identity-bearing views require operator authorization and a successful access audit. The launch cohort starts December 19, 2026 in Toronto. Set REZLEE_LAUNCH_DATE to change it. Imported store totals keep the original reporting day. Missing or partial dates remain visible in Growth.

The production report runs on Vercel at /api/launch_sample. Apply hosted-schedule.sql to the existing Vault-authenticated Supabase cron setup. The previous publish job must stop once the hosted sampler is active. Preserve its previous checks and incident history when switching. observer_inputs.py forwards only Vercel metrics and backup evidence from the existing observer. If a project-scoped REZLEE_METRICS_TOKEN is configured, the collector queries Vercel directly. Expired external observations become unavailable. Sentry needs its own authorized reporting access.
