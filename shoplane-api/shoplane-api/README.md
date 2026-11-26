# ShopLane BA Case Study — API

A REST API for the ShopLane order cancellations case study, built with Node.js and Express.
It serves the case study website, stores 6,000 sample orders, computes cancellation analytics
live, and provides full CRUD for the project's business analysis artefacts.

> ShopLane is a fictional company. Orders are a 1-in-40 sample of real volume
> (1,000 a month instead of 40,000); analytics scale estimates back up by 40.

## Quick start (Windows, macOS, Linux)

Requires Node.js 18 or newer.

```bash
npm install
npm run dev        # starts on http://localhost:3000 and restarts when you edit files
```

- Website: http://localhost:3000/ (the "Live API" badge turns green when data loads)
- API index: http://localhost:3000/api
- Tests: `npm test`
- Reset sample data: `npm run seed` (or `POST /api/admin/reset`)
- Different port: `set PORT=4000 && npm start` (Windows cmd) or `PORT=4000 npm start`

Data is saved to `data/db.json`, created on first run.

## Project structure

```
server.js              starts the server
src/app.js             routes and wiring
src/crud.js            reusable CRUD router with validation
src/store.js           JSON-file database
src/seed.js            sample data (fixed seed, same on every install)
src/errors.js          error responses
src/routes/orders.js   orders, status changes, self-service cancel
src/routes/analytics.js  rates, reasons, cost, payback
public/index.html      the case study website
test/api.test.js       12 automated tests
api.http               ready-to-send requests for VS Code REST Client
```

## Endpoints

CRUD means: `GET /` (list), `GET /:id`, `POST /`, `PUT /:id`, `PATCH /:id`, `DELETE /:id`.
List endpoints accept `?q=` for text search plus the filters shown.

### Analytics (computed live from orders)

| Method | Path | What it returns |
| --- | --- | --- |
| GET | `/api/analytics/summary?month=` | Rate, target gap, estimated cost and lost revenue, reasons |
| GET | `/api/analytics/monthly` | Total, cancelled and rate per month |
| GET | `/api/analytics/reasons?month=` | Count and share per cancellation reason |
| GET | `/api/analytics/reasons-by-month` | Each reason's count per month |
| GET | `/api/analytics/by-channel` | Rate for web vs app |
| GET | `/api/analytics/by-payment` | Rate per payment method |
| GET | `/api/analytics/hours-to-cancel` | Average and median hours to cancel, per reason |
| GET | `/api/analytics/cost` | Handling cost and lost revenue per month |
| GET | `/api/analytics/payback?optionId=OPT-B` | Monthly saving and payback for a solution option |

All analytics endpoints also accept the order filters below (e.g. `?channel=app`).

### Orders

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/orders` | Filters: `status`, `reason`, `channel`, `paymentMethod`, `month`, `from`, `to`, `minValue`, `maxValue`. Paging: `page`, `limit` (max 500). Sort: `sort=-orderValueUsd` |
| GET | `/api/orders/meta/options` | Allowed channels, statuses, reasons, transitions |
| GET | `/api/orders/:id` | |
| POST | `/api/orders` | `{ channel, paymentMethod, orderValueUsd, orderDate? }` |
| PATCH | `/api/orders/:id` | `{ status }`: placed → picked → shipped → delivered |
| POST | `/api/orders/:id/cancel` | `{ reason, hoursToCancel? }`; only while `placed`, else 409 (FR-03) |
| DELETE | `/api/orders/:id` | |
| GET | `/api/export/orders.csv` | Same filters; downloads a CSV for Excel or Power BI |

### Project artefacts

| Path | Type | Filters |
| --- | --- | --- |
| `/api/project` | GET, PATCH | |
| `/api/stakeholders` | CRUD | `influenceLevel`, `interestLevel` |
| `/api/raci` | CRUD | |
| `/api/pain-points` | CRUD | |
| `/api/requirements` | CRUD | `type`, `priority`, `status` |
| `/api/requirements/:id/trace` | GET | What it traces to, what traces to it, linked user stories |
| `/api/user-stories` | CRUD | `requirement` |
| `/api/options` | CRUD | |
| `/api/roadmap` | CRUD | `status` |
| `/api/kpis` | CRUD | |
| `/api/risks` | CRUD | `likelihood`, `impact`, `status`, `owner` |
| `/api/checklist` | GET; PATCH `/:id` `{ done }` | |

New items get ids automatically: a functional requirement becomes `FR-09`, a risk `RK-05`.

## Errors

Every error has the same shape:

```json
{ "error": { "status": 400, "message": "Validation failed", "details": ["'priority' must be one of: Must, Should, Could, Won't"] } }
```

| Status | Meaning |
| --- | --- |
| 400 | Invalid input or JSON |
| 404 | Item or endpoint not found |
| 409 | Conflict, e.g. cancelling an order that was already picked |

## Example

```bash
curl http://localhost:3000/api/analytics/summary
curl -X POST http://localhost:3000/api/orders -H "Content-Type: application/json" -d "{\"channel\":\"app\",\"paymentMethod\":\"card\",\"orderValueUsd\":89.5}"
```

## Next steps

- Swap `src/store.js` for SQLite or PostgreSQL to practise SQL on the same data.
- Connect Power BI or Excel to `/api/export/orders.csv` for a cancellation dashboard.
- Add authentication (e.g. an API key header) before deploying anywhere public.
