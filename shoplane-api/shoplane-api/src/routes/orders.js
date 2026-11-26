const express = require('express');
const store = require('../store');
const { notFound, badRequest, HttpError, wrap } = require('../errors');

const CHANNELS = ['web', 'app'];
const PAYMENT_METHODS = ['card', 'wallet', 'cash_on_delivery'];
const STATUSES = ['placed', 'picked', 'shipped', 'delivered', 'cancelled'];
const CANCEL_REASONS = ['delivery_too_slow', 'payment_declined', 'out_of_stock', 'duplicate_order', 'address_error', 'changed_mind'];
// Allowed status changes. Cancelling has its own endpoint.
const TRANSITIONS = { placed: ['picked'], picked: ['shipped'], shipped: ['delivered'], delivered: [], cancelled: [] };
const SORTABLE = ['orderDate', 'orderValueUsd', 'hoursToCancel', 'id'];

const router = express.Router();
const orders = () => store.collection('orders');
const findOrder = (id) => orders().find((o) => o.id.toLowerCase() === String(id).toLowerCase());
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

function nextOrderId() {
  const max = orders().reduce((m, o) => Math.max(m, parseInt(o.id.replace('SL-', ''), 10) || 0), 100000);
  return `SL-${max + 1}`;
}

function filterOrders(query) {
  let list = orders();
  const { status, reason, channel, paymentMethod, from, to, month, minValue, maxValue } = query;
  if (status) list = list.filter((o) => o.status === status);
  if (reason) list = list.filter((o) => o.cancelReason === reason);
  if (channel) list = list.filter((o) => o.channel === channel);
  if (paymentMethod) list = list.filter((o) => o.paymentMethod === paymentMethod);
  if (month) list = list.filter((o) => o.orderDate.startsWith(month));
  if (from) list = list.filter((o) => o.orderDate >= from);
  if (to) list = list.filter((o) => o.orderDate <= to);
  if (minValue) list = list.filter((o) => o.orderValueUsd >= Number(minValue));
  if (maxValue) list = list.filter((o) => o.orderValueUsd <= Number(maxValue));
  return list;
}

// GET /api/orders?status=cancelled&reason=out_of_stock&month=2026-10&page=1&limit=50&sort=-orderValueUsd
router.get('/', wrap((req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const sortParam = String(req.query.sort || '-orderDate');
  const desc = sortParam.startsWith('-');
  const sortField = desc ? sortParam.slice(1) : sortParam;
  if (!SORTABLE.includes(sortField)) throw badRequest(`'sort' must be one of: ${SORTABLE.join(', ')} (prefix with - for descending)`);

  const list = [...filterOrders(req.query)].sort((a, b) => {
    const av = a[sortField] ?? -Infinity;
    const bv = b[sortField] ?? -Infinity;
    if (av === bv) return a.id < b.id ? -1 : 1;
    return (av < bv ? -1 : 1) * (desc ? -1 : 1);
  });

  const total = list.length;
  res.json({
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
    data: list.slice((page - 1) * limit, page * limit),
  });
}));

router.get('/meta/options', (req, res) => {
  res.json({ channels: CHANNELS, paymentMethods: PAYMENT_METHODS, statuses: STATUSES, cancelReasons: CANCEL_REASONS, transitions: TRANSITIONS });
});

router.get('/:id', wrap((req, res) => {
  const order = findOrder(req.params.id);
  if (!order) throw notFound('Order', req.params.id);
  res.json(order);
}));

// POST /api/orders { channel, paymentMethod, orderValueUsd, orderDate? }
router.post('/', wrap((req, res) => {
  const { channel, paymentMethod, orderValueUsd, orderDate } = req.body || {};
  const errors = [];
  if (!CHANNELS.includes(channel)) errors.push(`'channel' must be one of: ${CHANNELS.join(', ')}`);
  if (!PAYMENT_METHODS.includes(paymentMethod)) errors.push(`'paymentMethod' must be one of: ${PAYMENT_METHODS.join(', ')}`);
  if (typeof orderValueUsd !== 'number' || orderValueUsd <= 0) errors.push("'orderValueUsd' must be a positive number");
  if (orderDate !== undefined && !isDate(orderDate)) errors.push("'orderDate' must be a date in YYYY-MM-DD format");
  if (errors.length) throw badRequest('Validation failed', errors);

  const order = {
    id: nextOrderId(),
    orderDate: orderDate || new Date().toISOString().slice(0, 10),
    channel,
    paymentMethod,
    status: 'placed',
    cancelReason: null,
    hoursToCancel: null,
    orderValueUsd: Math.round(orderValueUsd * 100) / 100,
  };
  orders().push(order);
  store.save();
  res.status(201).location(`${req.baseUrl}/${order.id}`).json(order);
}));

// PATCH /api/orders/:id { status } — moves an order forward: placed → picked → shipped → delivered
router.patch('/:id', wrap((req, res) => {
  const order = findOrder(req.params.id);
  if (!order) throw notFound('Order', req.params.id);
  const { status } = req.body || {};
  if (!STATUSES.includes(status)) throw badRequest(`'status' must be one of: ${STATUSES.join(', ')}`);
  if (status === 'cancelled') throw badRequest('Use POST /api/orders/:id/cancel to cancel an order');
  if (!TRANSITIONS[order.status].includes(status)) {
    throw new HttpError(409, `Cannot move an order from '${order.status}' to '${status}'`);
  }
  order.status = status;
  store.save();
  res.json(order);
}));

// POST /api/orders/:id/cancel { reason, hoursToCancel? } — only before the order is picked (FR-03)
router.post('/:id/cancel', wrap((req, res) => {
  const order = findOrder(req.params.id);
  if (!order) throw notFound('Order', req.params.id);
  const { reason, hoursToCancel } = req.body || {};
  if (!CANCEL_REASONS.includes(reason)) throw badRequest(`'reason' must be one of: ${CANCEL_REASONS.join(', ')}`);
  if (hoursToCancel !== undefined && (typeof hoursToCancel !== 'number' || hoursToCancel < 0)) {
    throw badRequest("'hoursToCancel' must be a non-negative number");
  }
  if (order.status !== 'placed') {
    throw new HttpError(409, `Order is '${order.status}' and can no longer be cancelled. Start a return instead.`);
  }
  order.status = 'cancelled';
  order.cancelReason = reason;
  order.hoursToCancel = hoursToCancel ?? 0;
  store.save();
  res.json(order);
}));

router.delete('/:id', wrap((req, res) => {
  const list = orders();
  const idx = list.findIndex((o) => o.id.toLowerCase() === req.params.id.toLowerCase());
  if (idx === -1) throw notFound('Order', req.params.id);
  list.splice(idx, 1);
  store.save();
  res.status(204).end();
}));

module.exports = { router, filterOrders, CANCEL_REASONS };
