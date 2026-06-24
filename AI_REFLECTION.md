# AI Usage Reflection

## 1. Which AI tools did you use?

Claude (Anthropic) was used throughout this assessment as a pair-programming
and drafting assistant.

## 2. How did you use them?

- **Architecture planning**: discussed the module structure, entity design, and
  concurrency strategy before writing any code.
- **Boilerplate acceleration**: generated initial NestJS module, controller, and
  service scaffolding.
- **Business logic implementation**: co-wrote the service methods, particularly
  the overlap check query and the transactional approve logic.
- **Written sections**: drafted DEBUGGING.md and DESIGN_NOTES.md with AI
  assistance, then reviewed and edited for accuracy and personal voice.

## 3. Which generated code did you modify and why?

- **Approve service method**: the initial draft used a simple `findOne` + separate
  `update`. I replaced this with a `SELECT FOR UPDATE` inside a transaction after
  identifying the race condition — this was the core insight of Section 2.
- **Overlap query**: adjusted the date boundary conditions to correctly handle
  single-day overlap edge cases.
- **Entity columns**: added explicit `type: 'varchar'` to nullable columns after
  TypeORM threw `DataTypeNotSupportedError` — learned that TypeORM cannot infer
  types from union types like `string | null` without explicit hints.
- **Error messages**: made them more specific (e.g. including the conflicting
  request ID) to aid debugging in production.

## 4. What AI suggestions did you reject and why?

- Suggested using TypeORM's `@Transaction()` decorator — rejected because it
  relies on cls-hooked context and is deprecated in newer TypeORM versions.
  Used `DataSource.transaction()` instead, which is explicit and testable.
- Suggested caching the leave balance in Redis — out of scope for this assessment
  and premature optimisation; documented the tradeoff in DESIGN_NOTES.md instead.

## 5. What technical decisions were entirely mine?

- Choosing `SELECT FOR UPDATE` (pessimistic locking) over optimistic locking with
  a version column. For a low-throughput approval flow, pessimistic locking is
  simpler and easier to reason about.
- The idempotency design: returning the already-approved request rather than
  throwing a 409, making retries safe by default.
- Including `leave_audit_logs` as a first-class entity rather than an afterthought.
- The data retention strategy for Scenario C (nulling FK + anonymised token).

## 6. What part of the work would I be most comfortable defending in a technical interview?

The concurrency handling in the approve endpoint. The race condition, why
`SELECT FOR UPDATE` fixes it, why the atomic conditional update prevents negative
balances, and why idempotency is handled at the status-check level — I can walk
through each of these decisions and their tradeoffs confidently.
