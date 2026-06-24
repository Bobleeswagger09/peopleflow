# PeopleFlow — Leave Request API

Backend take-home assessment: Leave Request & Approval module built with NestJS + TypeScript + PostgreSQL.

---

## Quick Start

### Prerequisites

- Node.js 20+
- Docker + Docker Compose

### 1. Start the database

```bash
docker-compose up -d db
```

### 2. Install dependencies

```bash
npm install
```

### 3. Run the migration

```bash
# With docker postgres running:
docker exec -i $(docker ps -qf "name=db") psql -U peopleflow -d peopleflow < src/database/migrations/001_initial.sql
```

### 4. Seed the database

```bash
npm run seed
```

This creates:

- **Tenant ID**: `00000000-0000-0000-0000-000000000001`
- **Alice Johnson** (id: `00000000-0000-0000-0000-000000000011`) — 20 days balance
- **Bob Smith** (id: `00000000-0000-0000-0000-000000000012`) — 5 days balance

### 5. Start the API

```bash
npm run start:dev
```

API available at `http://localhost:3000`

### 6. Run tests

```bash
npm test
```

---

## Docker (full stack)

```bash
docker-compose up --build
```

Then run the migration and seed against the running container.

---

## API Reference

All requests require the header:

```
X-Tenant-Id: 00000000-0000-0000-0000-000000000001
```

### Submit Leave Request

```
POST /leave-requests
Content-Type: application/json

{
  "employeeId": "00000000-0000-0000-0000-000000000011",
  "leaveType": "ANNUAL",
  "startDate": "2026-07-01",
  "endDate": "2026-07-05",
  "reason": "Summer holiday"
}
```

### Approve Leave Request

```
POST /leave-requests/:id/approve
X-Approver-Id: manager-001
X-Approver-Role: MANAGER
```

### Reject Leave Request

```
POST /leave-requests/:id/reject
Content-Type: application/json

{ "comment": "Team at full capacity during this period" }
```

### List Leave Requests

```
GET /leave-requests?status=PENDING&employeeId=xxx
```

### Get Leave Balance

```
GET /employees/:employeeId/leave-balance
```

---

## Assumptions & Design Decisions

### Tenant Isolation

Tenant ID is passed via `X-Tenant-Id` header on every request. Every DB query
filters by `tenant_id`. In production this would be enforced by a JWT claim
rather than a header — documented but not implemented as auth is out of scope.

### Who Can Approve?

Any caller who provides `X-Approver-Id` header can approve. Role enforcement
(`X-Approver-Role: MANAGER`) is accepted but not validated — documented assumption.
In production, approver identity would be resolved from the JWT and checked
against an org hierarchy.

### Days Calculation

Calendar days (inclusive). A Monday–Friday request = 5 days. Weekends and
public holidays count against leave balance. Assumption documented; a calendar
service integration would be the production solution.

### Half-Days

Not supported. Full days only. The `daysRequested` field is an integer.

### Date Storage

Dates stored as PostgreSQL `DATE` type (no timezone). Comparisons are string
comparisons in `YYYY-MM-DD` format, which works correctly for date ordering.

### Concurrency

The approve endpoint uses `SELECT FOR UPDATE` inside a transaction to prevent
duplicate balance deductions. See DEBUGGING.md for full analysis.

### Overlapping Requests

Overlap check uses date range intersection: `start_date <= :endDate AND end_date >= :startDate`.
Two concurrent submissions of overlapping dates could theoretically both pass —
a unique partial index on `(employee_id, status)` with exclusion constraints
would be the production hardening.

---

## Project Structure

```
src/
  common/
    filters/          Global exception filter (no stack traces to client)
    guards/           TenantGuard — validates X-Tenant-Id header
  database/
    migrations/       001_initial.sql — schema
    seed.ts           Seeds 2 employees
  employees/          Employee entity, service, controller
  leave-requests/     LeaveRequest entity, service, controller, DTOs
```
