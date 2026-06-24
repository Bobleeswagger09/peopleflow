# Design Notes — Sections 3 & 4

## Section 3: System Design

### 1. Scaling Leave Submissions (Friday 4pm spike)

The submission endpoint is CPU-light but DB-heavy (overlap check, balance read). I would:

- **Horizontal scale the API** behind a load balancer; NestJS is stateless so this is free.
- **Connection pooling** via PgBouncer to avoid exhausting Postgres connections under burst.
- **Read replica** for the overlap check and balance read — only the write needs the primary.
- **Rate limiting** per tenant to prevent a single large company from starving others.

What I would measure: p95/p99 submission latency, DB connection wait time, error rate,
and queue depth if we add async processing.

### 2. Duplicate Event Processing

Use the **idempotent consumer pattern**:

- Include a stable `eventId` (e.g. `approval:{requestId}`) in each published event.
- Each consumer (payroll, notifications) stores processed `eventId`s in a dedup table with a TTL (e.g. 7 days).
- On receive: `INSERT INTO processed_events (event_id) ON CONFLICT DO NOTHING` —
  if 0 rows inserted, skip processing.

### 3. Audit Logging

The `leave_audit_logs` table in this implementation handles this. Design principles:

- Write audit records **inside the same transaction** as the state change — atomicity
  guarantees the log is never missing.
- The table is append-only; no UPDATE or DELETE permissions granted to the app user.
- For query performance at scale, partition the table by month.
- This adds one extra INSERT per approve/reject — negligible overhead.

### 4. Sync vs Async Balance Deduction

**I chose synchronous** (inside the approve transaction) for this implementation.

|               | Sync                                    | Async                                                    |
| ------------- | --------------------------------------- | -------------------------------------------------------- |
| Consistency   | Strong — balance accurate immediately   | Eventual — brief window where balance appears wrong      |
| Complexity    | Low                                     | High (worker, retry, dead letter queue)                  |
| User feedback | Immediate error if balance insufficient | Approval succeeds but correction arrives later           |
| Failure mode  | Approve fails cleanly                   | Approval recorded but deduction may lag or fail silently |

For an HR/payroll-adjacent product, **correctness > performance**. Sync is the right
default; revisit only if deduction becomes a measurable bottleneck.

### 5. Monolith vs Microservice

Keep leave management inside the main HR monolith until:

- Independent deploy cadence is needed
- The leave DB is causing noticeable contention on the shared Postgres
- Team size justifies separate ownership (typically 2+ dedicated teams)

**Risks of splitting too early:**

- Distributed transaction problem — approving leave and updating payroll in two services
  requires saga/compensation logic, which is complex and error-prone.
- Network latency between services becomes a new failure mode.
- Operational overhead before the pain of a monolith is actually felt.

---

## Section 4: Product & Engineering Judgment

### Scenario A — The Quick Win: "Cancel Approved Leave"

**Risks of just flipping status back to PENDING:**

- Balance is not restored — employee loses days permanently.
- No audit trail — compliance teams cannot see what happened.
- If payroll has already ingested the approved leave, there is no rollback signal.
- It teaches the codebase that status transitions are arbitrary, making future bugs likely.

**What I would recommend:**
Ship a read-only "Cancel" button for the demo that shows a confirmation dialog:
"Cancellation will be processed manually by HR within 24 hours." This satisfies
the demo client visually without touching any state.

**What I would ship for the demo:** The UI button wired to a `leave_cancellation_requests`
table that HR reviews manually.

**What I would refuse to ship:** Any code that flips status without restoring balance,
creating an audit record, and flagging payroll.

---

### Scenario C — Conflicting Retention Requirements

**Reconciliation approach:** Decouple PII from leave records.

**High-level data model:**
employees ← hard-deleted on account deletion

id, tenant_id, name, email, ...
leave_records ← retained 7 years, PII replaced

id, employee_id (nullable FK), anonymized_employee_ref,

leave_type, dates, status, ...

retained_until DATE

On account deletion:

1. Null out `employee_id` FK in `leave_records`.
2. Replace name/email with an anonymous token (e.g. `EMP-DELETED-{hash}`).
3. Set `retained_until = NOW() + 7 years`.
4. Hard-delete the `employees` row.

A nightly job hard-deletes `leave_records` where `retained_until < NOW()`.

This satisfies both requirements: PII is gone immediately; the compliance record
survives 7 years.
