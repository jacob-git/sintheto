# Managed runtime scale baseline

Run this from a repository checkout using Node.js 22 or newer:

```sh
node scripts/benchmark-runtime.mjs
```

The benchmark creates temporary, synthetic definitions, versions, and
records. It serves the same published workflow page with and without
the verified release cache. Each measurement warms the server, then
loads the entire HTML response in ten batches at the listed concurrency.
This is single-process local HTTP latency, not browser rendering or
user-perceived delay.

Example run on Linux x64, Node v24.22.3:

| Apps | Releases | Rows on page | Concurrent requests | HTML bytes | p95 without cache | p95 with cache | Requests/sec with cache |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 1 | 100 | 4 | 11,580 | 11.9 ms | 9.7 ms | 762.6 |
| 25 | 10 | 1,000 | 8 | 78,180 | 101.8 ms | 36.2 ms | 354.9 |
| 50 | 20 | 5,000 | 16 | 378,182 | 315.5 ms | 83.6 ms | 193.1 |

These are observations from one run, not capacity guarantees. The
largest case renders and transfers about 378 KB of HTML per request
even with definition caching. Cache tuning alone will not address that
cost; add pagination or bounded query results before treating full
workflow lists as production-scale views. Mixed workloads, background
jobs, browser performance, and agreed production targets still need
separate measurement.

## Release invalidation

The managed server opens the release ledger on each read. If its
filesystem identity and revision have not changed, it reuses the
validated active snapshot. Atomic replacement by publish or rollback
changes that identity, triggering a fresh fingerprint, capability pin,
and definition check. A missing or invalid ledger is rejected rather
than serving a stale snapshot. This optimization applies to managed
releases, not a directory of mutable drafts.

## Paginated queues

Repeat with `node scripts/benchmark-runtime.mjs --paginate` to render
25 visible rows per page. In the 50-app, 20-release, 5,000-row,
16-concurrent-request case with caching, one Linux x64 run measured
6,305 HTML bytes, 37.3 ms p95, and 474 requests/s, compared with the
unpaged baseline above. The smaller response doesn't eliminate JSON
collection reads or authorization filtering; both still process the
collection. The synthetic fixture is injected directly into storage
and is not a claim that the demo allows 5,000 workflow submissions.

## Mixed reads, writes, and timer work

Run `node scripts/benchmark-mixed.mjs` from a checkout. Each case
uses managed releases, real local file storage, and a 25-row queue.
It sends batches with 50% queue reads, 25% form submissions to the
populated queue, and 25% submissions that schedule a 100 ms workflow
timer. The worker polls every 25 ms. The script checks that all direct
writes persist, every timer reaches its final state, and each timer
creates one receipt file. It reports how many receipts landed before
HTTP traffic finished instead of assuming that the two overlapped.

One run on Linux x64, Node v24.22.3:

| Apps | Initial rows in the queue | Concurrency | Reads p95 | Writes p95 | Timer submission p95 | Receipts during traffic / total |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 100 | 4 | 5.5 ms | 5.9 ms | 6.2 ms | 0 / 20 |
| 25 | 300 | 8 | 8.0 ms | 9.2 ms | 8.8 ms | 6 / 40 |
| 50 | 600 | 16 | 15.0 ms | 18.5 ms | 18.0 ms | 48 / 80 |

Timer submission latency is measured until HTTP response, not timer
completion. In the smallest case traffic stopped before any timer was
due. The benchmark does not exercise browsers, authenticated tenants,
network-backed storage, or multiple workers; it is not evidence of a
production target. Use the pilot's expected row counts, concurrent
users, background rates, and tolerated p95 before setting a gate. See [operational limits](operational-limits.md) and `node scripts/benchmark-limits.mjs` for CSV import, backup/restore, worker lag, and byte-per-row growth measurements.
