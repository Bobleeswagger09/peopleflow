# Section 2: Debugging Exercise — Duplicate Balance Deduction

## What Went Wrong

The approval handler has a classic **check-then-act race condition**. It reads the
request status and the employee balance in separate queries, then updates them
separately — with no locking and no transaction wrapping the whole operation.

When the UI retried after a timeout, a second concurrent call entered the handler
within milliseconds of the first. Both calls read status = `PENDING` and both read
`annualLeaveBalance = 10`. Both passed the balance check. Both deducted 5 days.
Result: balance went from 10 → 5 → 0.

## Why It Happened — Step by Step

Request A: read status=PENDING ✓

Request B: read status=PENDING ✓ ← B sneaks in before A updates status

Request A: read balance=10, deduct 5 → balance=5

Request B: read balance=5, deduct 5 → balance=0 ← double deduction

Request A: update status=APPROVED

Request B: update status=APPROVED ← no-op, but damage done

The status check `if (request.status !== 'PENDING')` is useless as a concurrency
guard because both reads happen before either write.

## Fixed Code

```typescript
async approveLeaveRequest(requestId: string, approverId: string) {
  return this.dataSource.transaction(async (manager) => {
    // 1. Lock the row — only one transaction proceeds at a time
    const request = await manager
      .createQueryBuilder(LeaveRequest, 'lr')
      .setLock('pessimistic_write')   // SELECT ... FOR UPDATE
      .where('lr.id = :id', { id: requestId })
      .getOne();

    if (!request) throw new NotFoundError('Leave request not found');

    // 2. Idempotency guard — already approved, return safely
    if (request.status === 'APPROVED') return request;

    // 3. Terminal state guard
    if (request.status !== 'PENDING') {
      throw new ConflictError('Leave request is not pending');
    }

    // 4. Atomic conditional deduction
    if (request.leaveType === 'ANNUAL') {
      const result = await manager
        .createQueryBuilder()
        .update(Employee)
        .set({ annualLeaveBalance: () => `annual_leave_balance - ${request.daysRequested}` })
        .where('id = :id', { id: request.employeeId })
        .andWhere('annual_leave_balance >= :days', { days: request.daysRequested })
        .execute();

      if (result.affected === 0) {
        throw new UnprocessableError('Insufficient leave balance');
      }
    }

    // 5. Update status inside the same transaction
    request.status = 'APPROVED';
    request.approvedBy = approverId;
    request.approvedAt = new Date();
    await manager.save(LeaveRequest, request);

    return request;
  });
}
```

## Why This Fix Works

| Problem                               | Fix                                                    |
| ------------------------------------- | ------------------------------------------------------ |
| Two concurrent reads both see PENDING | `SELECT FOR UPDATE` serialises access                  |
| Balance deducted twice                | Atomic SQL update inside transaction                   |
| Retry causes double deduction         | Idempotency check returns early if already APPROVED    |
| Balance could go negative             | `WHERE annual_leave_balance >= days` guards the update |

## What I Would Add to Prevent Recurrence

1. **Idempotency key header** (`X-Idempotency-Key`): store in a `processed_requests` table, return cached response on duplicate.
2. **Integration test for concurrent approval**: two parallel requests against a real DB, assert balance deducted exactly once.
3. **Monitoring alert** on `annualLeaveBalance < 0` as a canary.
4. **Outbox pattern** for event publishing: write the event inside the same transaction so it only publishes if approval committed.
