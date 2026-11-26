// Analytics computed live from the orders collection.
// Every endpoint accepts the same filters as GET /api/orders (month, from, to, channel, ...).
const express = require('express');
const store = require('../store');
const { filterOrders } = require('./orders');
const { wrap, badRequest } = require('../errors');

const router = express.Router();
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const meta = () => store.load().meta;
const isCancelled = (o) => o.status === 'cancelled';

function groupRate(list, keyFn) {
  const groups = new Map();
  for (const o of list) {
    const k = keyFn(o);
    const g = groups.get(k) || { total: 0, cancelled: 0 };
    g.total += 1;
    if (isCancelled(o)) g.cancelled += 1;
    groups.set(k, g);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, g]) => ({ key, total: g.total, cancelled: g.cancelled, ratePct: g.total ? round((g.cancelled / g.total) * 100) : 0 }));
}

function latestMonth(list) {
  return list.reduce((m, o) => (o.orderDate.slice(0, 7) > m ? o.orderDate.slice(0, 7) : m), '');
}

function reasonBreakdown(list) {
  const cancelled = list.filter(isCancelled);
  const counts = {};
  for (const o of cancelled) counts[o.cancelReason] = (counts[o.cancelReason] || 0) + 1;
  return Object.entries(counts)
    .sort(([, a], [, b]) => b - a)
    .map(([reason, count]) => ({
      reason,
      count,
      estimatedFullVolume: count * meta().scaleFactor,
      sharePct: round((count / cancelled.length) * 100),
    }));
}

const median = (nums) => {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

// GET /api/analytics/summary — headline numbers for the latest month
router.get('/summary', wrap((req, res) => {
  const all = filterOrders(req.query);
  if (!all.length) throw badRequest('No orders match these filters');
  const month = req.query.month || latestMonth(all);
  const list = all.filter((o) => o.orderDate.startsWith(month));
  const cancelled = list.filter(isCancelled);
  const { scaleFactor, costPerCancelUsd, targetCancellationRate } = meta();
  const ratePct = list.length ? round((cancelled.length / list.length) * 100) : 0;
  const reasons = reasonBreakdown(list);
  res.json({
    month,
    sampleOrders: list.length,
    sampleCancelled: cancelled.length,
    estimatedOrders: list.length * scaleFactor,
    estimatedCancelled: cancelled.length * scaleFactor,
    cancellationRatePct: ratePct,
    targetRatePct: targetCancellationRate,
    gapToTargetPts: round(ratePct - targetCancellationRate),
    estimatedHandlingCostUsd: cancelled.length * scaleFactor * costPerCancelUsd,
    estimatedLostRevenueUsd: Math.round(cancelled.reduce((s, o) => s + o.orderValueUsd, 0) * scaleFactor),
    topReason: reasons[0] || null,
    reasons,
  });
}));

// GET /api/analytics/monthly — cancellation rate per month
router.get('/monthly', wrap((req, res) => {
  const rows = groupRate(filterOrders(req.query), (o) => o.orderDate.slice(0, 7));
  res.json({ targetRatePct: meta().targetCancellationRate, data: rows.map(({ key, ...r }) => ({ month: key, ...r })) });
}));

// GET /api/analytics/reasons?month=2026-10
router.get('/reasons', wrap((req, res) => {
  const all = filterOrders(req.query);
  const month = req.query.month || (req.query.from || req.query.to ? null : latestMonth(all));
  const list = month ? all.filter((o) => o.orderDate.startsWith(month)) : all;
  res.json({ month: month || 'all', data: reasonBreakdown(list) });
}));

// GET /api/analytics/reasons-by-month — trend of each reason over time
router.get('/reasons-by-month', wrap((req, res) => {
  const map = {};
  for (const o of filterOrders(req.query).filter(isCancelled)) {
    const m = o.orderDate.slice(0, 7);
    map[m] = map[m] || {};
    map[m][o.cancelReason] = (map[m][o.cancelReason] || 0) + 1;
  }
  res.json({ data: Object.keys(map).sort().map((month) => ({ month, ...map[month] })) });
}));

router.get('/by-channel', wrap((req, res) => {
  res.json({ data: groupRate(filterOrders(req.query), (o) => o.channel).map(({ key, ...r }) => ({ channel: key, ...r })) });
}));

router.get('/by-payment', wrap((req, res) => {
  res.json({ data: groupRate(filterOrders(req.query), (o) => o.paymentMethod).map(({ key, ...r }) => ({ paymentMethod: key, ...r })) });
}));

// GET /api/analytics/hours-to-cancel — how fast each kind of cancellation happens
router.get('/hours-to-cancel', wrap((req, res) => {
  const byReason = {};
  for (const o of filterOrders(req.query).filter(isCancelled)) {
    (byReason[o.cancelReason] = byReason[o.cancelReason] || []).push(o.hoursToCancel ?? 0);
  }
  res.json({
    data: Object.entries(byReason).map(([reason, hours]) => ({
      reason,
      count: hours.length,
      avgHours: round(hours.reduce((s, h) => s + h, 0) / hours.length, 2),
      medianHours: round(median(hours), 2),
      maxHours: Math.max(...hours),
    })),
  });
}));

// GET /api/analytics/cost — estimated monthly cost of cancellations at full volume
router.get('/cost', wrap((req, res) => {
  const { scaleFactor, costPerCancelUsd } = meta();
  const map = {};
  for (const o of filterOrders(req.query).filter(isCancelled)) {
    const m = o.orderDate.slice(0, 7);
    map[m] = map[m] || { cancelled: 0, value: 0 };
    map[m].cancelled += 1;
    map[m].value += o.orderValueUsd;
  }
  const data = Object.keys(map).sort().map((month) => ({
    month,
    estimatedCancelled: map[month].cancelled * scaleFactor,
    handlingCostUsd: map[month].cancelled * scaleFactor * costPerCancelUsd,
    lostRevenueUsd: Math.round(map[month].value * scaleFactor),
  }));
  res.json({ costPerCancelUsd, scaleFactor, data });
}));

// GET /api/analytics/payback?optionId=OPT-B — payback of a solution option
router.get('/payback', wrap((req, res) => {
  const db = store.load();
  const option = db.options.find((o) => o.id === (req.query.optionId || 'OPT-B'));
  if (!option) throw badRequest(`Unknown optionId '${req.query.optionId}'`);
  const { scaleFactor, costPerCancelUsd, targetCancellationRate } = db.meta;
  const all = db.orders;
  const month = latestMonth(all);
  const list = all.filter((o) => o.orderDate.startsWith(month));
  const currentRate = list.filter(isCancelled).length / list.length;
  const expected = String(option.expectedRate).match(/[\d.]+/g).map(Number);
  const expectedRate = (expected.reduce((s, n) => s + n, 0) / expected.length) / 100;
  const monthlyOrders = list.length * scaleFactor;
  const monthlySavingUsd = Math.round((currentRate - expectedRate) * monthlyOrders * costPerCancelUsd);
  res.json({
    option: option.id,
    name: option.name,
    costUsd: option.costUsd,
    currentRatePct: round(currentRate * 100),
    expectedRatePct: round(expectedRate * 100),
    targetRatePct: targetCancellationRate,
    monthlyHandlingSavingUsd: monthlySavingUsd,
    paybackMonths: monthlySavingUsd > 0 ? round(option.costUsd / monthlySavingUsd) : null,
    note: 'Handling cost only; recovered sales would shorten payback further.',
  });
}));

module.exports = { router };
