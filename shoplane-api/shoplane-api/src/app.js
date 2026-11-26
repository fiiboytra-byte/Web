const path = require('path');
const express = require('express');
const cors = require('cors');
const store = require('./store');
const { createCrudRouter } = require('./crud');
const { router: ordersRouter, filterOrders } = require('./routes/orders');
const { router: analyticsRouter } = require('./routes/analytics');
const { errorHandler, wrap, notFound, badRequest } = require('./errors');

const LEVELS = ['High', 'Medium', 'Low'];
const PRIORITIES = ['Must', 'Should', 'Could', "Won't"];
const REQ_TYPES = { business: 'BR', functional: 'FR', 'non-functional': 'NFR' };
const RACI_CODES = ['R', 'A', 'C', 'I'];

const ENDPOINTS = [
  'GET    /api/health',
  'GET    /api/project',
  'PATCH  /api/project',
  'CRUD   /api/stakeholders        ?influenceLevel= &interestLevel= &q=',
  'CRUD   /api/raci',
  'CRUD   /api/pain-points',
  'CRUD   /api/requirements        ?type=business|functional|non-functional &priority= &status= &q=',
  'GET    /api/requirements/:id/trace',
  'CRUD   /api/user-stories        ?requirement=',
  'CRUD   /api/options',
  'CRUD   /api/roadmap             ?status=',
  'CRUD   /api/kpis',
  'CRUD   /api/risks               ?likelihood= &impact= &status= &owner=',
  'GET    /api/checklist',
  'PATCH  /api/checklist/:id       { done: true }',
  'GET    /api/orders              ?status= &reason= &channel= &paymentMethod= &month= &from= &to= &minValue= &maxValue= &page= &limit= &sort=',
  'GET    /api/orders/meta/options',
  'GET    /api/orders/:id',
  'POST   /api/orders              { channel, paymentMethod, orderValueUsd, orderDate? }',
  'PATCH  /api/orders/:id          { status: picked|shipped|delivered }',
  'POST   /api/orders/:id/cancel   { reason, hoursToCancel? }',
  'DELETE /api/orders/:id',
  'GET    /api/analytics/summary   ?month=',
  'GET    /api/analytics/monthly',
  'GET    /api/analytics/reasons   ?month=',
  'GET    /api/analytics/reasons-by-month',
  'GET    /api/analytics/by-channel',
  'GET    /api/analytics/by-payment',
  'GET    /api/analytics/hours-to-cancel',
  'GET    /api/analytics/cost',
  'GET    /api/analytics/payback   ?optionId=OPT-B',
  'GET    /api/export/orders.csv   (same filters as /api/orders)',
  'POST   /api/admin/reset         (re-seed sample data)',
];

function createApp() {
  store.load();
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // API index
  app.get('/api', (req, res) => {
    res.json({ name: 'ShopLane BA Case Study API', version: '1.0.0', note: 'CRUD = GET list, GET /:id, POST, PUT /:id, PATCH /:id, DELETE /:id', endpoints: ENDPOINTS });
  });

  app.get('/api/health', (req, res) => {
    const db = store.load();
    res.json({ status: 'ok', orders: db.orders.length, seededAt: db.meta.seededAt, uptimeSeconds: Math.round(process.uptime()) });
  });

  // Project overview (single object)
  app.get('/api/project', (req, res) => res.json(store.load().project));
  app.patch('/api/project', wrap((req, res) => {
    const allowed = ['name', 'company', 'industry', 'problem', 'monthlyOrders', 'objectives', 'scope'];
    const body = req.body || {};
    const unknown = Object.keys(body).filter((k) => !allowed.includes(k));
    if (unknown.length) throw badRequest(`Unknown field(s): ${unknown.join(', ')}`);
    Object.assign(store.load().project, body);
    store.save();
    res.json(store.load().project);
  }));

  app.use('/api/stakeholders', createCrudRouter({
    collection: 'stakeholders', label: 'Stakeholder', idPrefix: 'S',
    fields: ['name', 'role', 'interest', 'influenceLevel', 'interestLevel'],
    required: ['name', 'role', 'influenceLevel', 'interestLevel'],
    enums: { influenceLevel: LEVELS, interestLevel: LEVELS },
    filters: ['influenceLevel', 'interestLevel'],
  }));

  app.use('/api/raci', createCrudRouter({
    collection: 'raci', label: 'RACI row', idPrefix: 'R',
    fields: ['activity', 'BA', 'Sponsor', 'Ops', 'Product', 'CS', 'IT'],
    required: ['activity'],
    enums: { BA: RACI_CODES, Sponsor: RACI_CODES, Ops: RACI_CODES, Product: RACI_CODES, CS: RACI_CODES, IT: RACI_CODES },
  }));

  app.use('/api/pain-points', createCrudRouter({
    collection: 'painPoints', label: 'Pain point', idPrefix: 'P',
    fields: ['painPoint', 'evidence', 'affects'],
    required: ['painPoint'],
  }));

  // Traceability: a requirement plus what it traces to and what traces to it.
  app.get('/api/requirements/:id/trace', wrap((req, res) => {
    const db = store.load();
    const id = req.params.id.toUpperCase();
    const reqItem = db.requirements.find((r) => r.id === id);
    if (!reqItem) throw notFound('Requirement', req.params.id);
    const findAny = (ref) => db.requirements.find((r) => r.id === ref) || db.painPoints.find((p) => p.id === ref) || ref;
    res.json({
      requirement: reqItem,
      tracesTo: findAny(reqItem.tracesTo),
      tracedBy: db.requirements.filter((r) => r.tracesTo === id),
      userStories: db.userStories.filter((s) => s.requirement === id),
    });
  }));

  app.use('/api/requirements', createCrudRouter({
    collection: 'requirements', label: 'Requirement',
    idPrefix: (body) => REQ_TYPES[body.type],
    fields: ['type', 'title', 'priority', 'status', 'tracesTo'],
    required: ['type', 'title', 'priority'],
    enums: { type: Object.keys(REQ_TYPES), priority: PRIORITIES, status: ['Draft', 'In review', 'Approved', 'Rejected'] },
    filters: ['type', 'priority', 'status'],
  }));

  app.use('/api/user-stories', createCrudRouter({
    collection: 'userStories', label: 'User story', idPrefix: 'US',
    fields: ['title', 'story', 'requirement', 'acceptanceCriteria'],
    required: ['title', 'story'],
    types: { acceptanceCriteria: 'array' },
    filters: ['requirement'],
  }));

  app.use('/api/options', createCrudRouter({
    collection: 'options', label: 'Option', idPrefix: 'OPT',
    fields: ['name', 'includes', 'costUsd', 'months', 'expectedRate', 'risk', 'recommended'],
    required: ['name', 'costUsd'],
    types: { costUsd: 'number', months: 'number', recommended: 'boolean' },
  }));

  app.use('/api/roadmap', createCrudRouter({
    collection: 'roadmap', label: 'Phase', idPrefix: 'PH',
    fields: ['name', 'start', 'end', 'scope', 'status'],
    required: ['name', 'start', 'end'],
    enums: { status: ['Planned', 'In progress', 'Done', 'At risk'] },
    filters: ['status'],
  }));

  app.use('/api/kpis', createCrudRouter({
    collection: 'kpis', label: 'KPI', idPrefix: 'KPI',
    fields: ['name', 'unit', 'baseline', 'target', 'current', 'direction'],
    required: ['name', 'baseline', 'target'],
    enums: { direction: ['below', 'above'] },
    types: { baseline: 'number', target: 'number', current: 'number' },
  }));

  app.use('/api/risks', createCrudRouter({
    collection: 'risks', label: 'Risk', idPrefix: 'RK',
    fields: ['risk', 'likelihood', 'impact', 'mitigation', 'owner', 'status'],
    required: ['risk', 'likelihood', 'impact'],
    enums: { likelihood: LEVELS, impact: LEVELS, status: ['Open', 'Mitigated', 'Closed'] },
    filters: ['likelihood', 'impact', 'status', 'owner'],
  }));

  // Portfolio checklist
  app.get('/api/checklist', (req, res) => {
    const list = store.collection('checklist');
    res.json({ done: list.filter((c) => c.done).length, total: list.length, data: list });
  });
  app.patch('/api/checklist/:id', wrap((req, res) => {
    const item = store.collection('checklist').find((c) => c.id === req.params.id);
    if (!item) throw notFound('Checklist item', req.params.id);
    if (typeof req.body?.done !== 'boolean') throw badRequest("'done' must be true or false");
    item.done = req.body.done;
    store.save();
    res.json(item);
  }));

  app.use('/api/orders', ordersRouter);
  app.use('/api/analytics', analyticsRouter);

  // CSV export for Excel / Power BI
  app.get('/api/export/orders.csv', wrap((req, res) => {
    const cols = ['id', 'orderDate', 'channel', 'paymentMethod', 'status', 'cancelReason', 'hoursToCancel', 'orderValueUsd'];
    const esc = (v) => (v === null || v === undefined ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const lines = [cols.join(','), ...filterOrders(req.query).map((o) => cols.map((c) => esc(o[c])).join(','))];
    res.type('text/csv').attachment('shoplane-orders.csv').send(lines.join('\n'));
  }));

  app.post('/api/admin/reset', (req, res) => {
    const db = store.reset();
    res.json({ status: 'reset', orders: db.orders.length });
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ error: { status: 404, message: `No endpoint ${req.method} ${req.originalUrl}. See GET /api for the list.` } });
  });

  // Website
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
