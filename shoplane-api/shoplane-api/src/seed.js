// Sample data for the ShopLane case study. ShopLane is fictional.
// Orders are a 1-in-40 sample of the real volume (1,000 per month instead of 40,000),
// generated with a fixed seed so every install gets identical data.

const SCALE_FACTOR = 40;
const ORDERS_PER_MONTH = 1000;
const COST_PER_CANCEL_USD = 9;

const MONTHS = [
  // month, cancellation rate, reason weights
  { month: '2026-05', rate: 0.061, weights: { delivery_too_slow: 55, payment_declined: 15, out_of_stock: 15, other: 15 } },
  { month: '2026-06', rate: 0.074, weights: { delivery_too_slow: 45, payment_declined: 15, out_of_stock: 30, other: 10 } },
  { month: '2026-07', rate: 0.089, weights: { delivery_too_slow: 40, payment_declined: 28, out_of_stock: 25, other: 7 } },
  { month: '2026-08', rate: 0.108, weights: { delivery_too_slow: 38, payment_declined: 31, out_of_stock: 24, other: 7 } },
  { month: '2026-09', rate: 0.126, weights: { delivery_too_slow: 38, payment_declined: 31, out_of_stock: 24, other: 7 } },
  { month: '2026-10', rate: 0.14, weights: { delivery_too_slow: 38, payment_declined: 31, out_of_stock: 24, other: 7 } },
];

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Split `total` into whole numbers proportional to weights (largest remainder).
function apportion(total, weights) {
  const keys = Object.keys(weights);
  const sum = keys.reduce((s, k) => s + weights[k], 0);
  const raw = keys.map((k) => ({ k, v: (total * weights[k]) / sum }));
  const out = Object.fromEntries(raw.map((r) => [r.k, Math.floor(r.v)]));
  let left = total - Object.values(out).reduce((s, v) => s + v, 0);
  raw.sort((a, b) => (b.v % 1) - (a.v % 1));
  for (let i = 0; left > 0; i++, left--) out[raw[i % raw.length].k] += 1;
  return out;
}

function buildOrders() {
  const rand = mulberry32(20261026);
  const pick = (options) => {
    const r = rand();
    let acc = 0;
    for (const [value, p] of options) {
      acc += p;
      if (r < acc) return value;
    }
    return options[options.length - 1][0];
  };
  const round2 = (n) => Math.round(n * 100) / 100;
  const hoursFor = {
    payment_declined: () => round2(0.05 + rand() * 0.3),
    out_of_stock: () => round2(1 + rand() * 3),
    delivery_too_slow: () => round2(12 + rand() * 24),
    duplicate_order: () => round2(0.2 + rand() * 2),
    address_error: () => round2(2 + rand() * 20),
  };

  const orders = [];
  let seq = 100001;
  for (const m of MONTHS) {
    const [year, month] = m.month.split('-').map(Number);
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const cancelled = Math.round(ORDERS_PER_MONTH * m.rate);
    const counts = apportion(cancelled, m.weights);
    const reasons = [];
    for (const [reason, n] of Object.entries(counts)) {
      for (let i = 0; i < n; i++) {
        reasons.push(reason === 'other' ? (rand() < 0.6 ? 'duplicate_order' : 'address_error') : reason);
      }
    }
    while (reasons.length < ORDERS_PER_MONTH) reasons.push(null);
    // Shuffle so cancellations are spread across the month.
    for (let i = reasons.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [reasons[i], reasons[j]] = [reasons[j], reasons[i]];
    }

    const monthDates = reasons.map(() => 1 + Math.floor(rand() * days)).sort((a, b) => a - b);
    reasons.forEach((reason, i) => {
      const day = String(monthDates[i]).padStart(2, '0');
      orders.push({
        id: `SL-${seq++}`,
        orderDate: `${m.month}-${day}`,
        channel: pick([['web', 0.55], ['app', 0.45]]),
        paymentMethod: pick([['card', 0.7], ['wallet', 0.2], ['cash_on_delivery', 0.1]]),
        status: reason ? 'cancelled' : 'delivered',
        cancelReason: reason,
        hoursToCancel: reason ? hoursFor[reason]() : null,
        orderValueUsd: round2(15 + Math.pow(rand(), 2.2) * 385),
      });
    });
  }
  return orders;
}

function buildSeed() {
  return {
    meta: {
      seededAt: new Date().toISOString(),
      scaleFactor: SCALE_FACTOR,
      costPerCancelUsd: COST_PER_CANCEL_USD,
      targetCancellationRate: 7,
      note: 'ShopLane is fictional. Orders are a 1-in-40 sample of real volume.',
    },
    project: {
      name: 'Reducing Online Order Cancellations',
      company: 'ShopLane',
      industry: 'E-commerce (home goods and electronics)',
      problem: 'Order cancellations rose from 6% to 14% of all orders between May and October 2026.',
      monthlyOrders: 40000,
      objectives: [
        'Find the root causes of the rise in cancellations.',
        'Recommend changes that bring the rate below 7% within six months.',
        'Write requirements product and operations teams can build from.',
      ],
      scope: {
        in: ['Web and app orders', 'Checkout, stock check, payment, order tracking', 'Customer and system cancellations', 'Support cancellation handling'],
        out: ['In-store and phone orders', 'Returns after delivery', 'Supplier contracts and pricing', 'Marketing campaigns'],
      },
    },
    stakeholders: [
      { id: 'S-01', name: 'Head of E-commerce', role: 'Project sponsor', interest: 'Revenue and conversion', influenceLevel: 'High', interestLevel: 'High' },
      { id: 'S-02', name: 'Operations Manager', role: 'Owns warehouse and fulfilment', interest: 'Fewer failed shipments, lower cost', influenceLevel: 'High', interestLevel: 'High' },
      { id: 'S-03', name: 'Product Owner', role: 'Owns checkout and tracking features', interest: 'A clear, prioritised backlog', influenceLevel: 'Medium', interestLevel: 'High' },
      { id: 'S-04', name: 'Customer Service Lead', role: 'Handles cancellation calls and chats', interest: 'Fewer contacts, faster answers', influenceLevel: 'Medium', interestLevel: 'High' },
      { id: 'S-05', name: 'Finance Analyst', role: 'Tracks fees and refunds', interest: 'Lower refund and payment costs', influenceLevel: 'Medium', interestLevel: 'Medium' },
      { id: 'S-06', name: 'IT / Integration Lead', role: 'Owns inventory and payment systems', interest: 'Feasible, low-risk changes', influenceLevel: 'High', interestLevel: 'Medium' },
    ],
    raci: [
      { id: 'R-01', activity: 'Stakeholder interviews', BA: 'R', Sponsor: 'A', Ops: 'C', Product: 'C', CS: 'C', IT: 'C' },
      { id: 'R-02', activity: 'As-Is process map', BA: 'R', Sponsor: 'I', Ops: 'C', Product: 'C', CS: 'C', IT: 'C' },
      { id: 'R-03', activity: 'Data analysis', BA: 'R', Sponsor: 'A', Ops: 'C', Product: 'I', CS: 'C', IT: 'C' },
      { id: 'R-04', activity: 'Requirements sign-off', BA: 'R', Sponsor: 'A', Ops: 'C', Product: 'C', CS: 'C', IT: 'C' },
      { id: 'R-05', activity: 'Solution selection', BA: 'C', Sponsor: 'A', Ops: 'C', Product: 'R', CS: 'I', IT: 'C' },
      { id: 'R-06', activity: 'Implementation', BA: 'C', Sponsor: 'A', Ops: 'R', Product: 'R', CS: 'I', IT: 'R' },
    ],
    painPoints: [
      { id: 'P-01', painPoint: 'Stock syncs only every 4 hours since the June inventory migration', evidence: 'Customers buy items already sold out', affects: 'Customers, Operations' },
      { id: 'P-02', painPoint: 'New payment gateway declines more cards as suspected fraud', evidence: 'Decline rate up from 3% to 9% of attempts', affects: 'Customers, Finance' },
      { id: 'P-03', painPoint: 'No self-service cancel or order edit', evidence: '26-minute average chat wait', affects: 'Customers, Customer Service' },
      { id: 'P-04', painPoint: 'Checkout promises 2–3 day delivery; actual average is 5.2 days', evidence: 'Most customer cancels mention delivery time', affects: 'Customers' },
      { id: 'P-05', painPoint: 'Cancellation reasons stored as free text', evidence: 'Reports take 2 days of manual tagging', affects: 'Customer Service, BA' },
    ],
    requirements: [
      { id: 'BR-01', type: 'business', title: 'Reduce the cancellation rate from 14% to below 7% within six months of go-live', priority: 'Must', status: 'Approved', tracesTo: 'Problem statement' },
      { id: 'BR-02', type: 'business', title: 'Cut avoidable out-of-stock cancellations by at least 80%', priority: 'Must', status: 'Approved', tracesTo: 'P-01' },
      { id: 'BR-03', type: 'business', title: 'Reduce cancellation contacts to customer service by 50%', priority: 'Must', status: 'Approved', tracesTo: 'P-03' },
      { id: 'BR-04', type: 'business', title: 'Report cancellation reasons daily without manual tagging', priority: 'Should', status: 'Approved', tracesTo: 'P-05' },
      { id: 'FR-01', type: 'functional', title: 'Update stock on web and app within 1 minute of any warehouse change', priority: 'Must', status: 'Approved', tracesTo: 'BR-02' },
      { id: 'FR-02', type: 'functional', title: 'Reserve stock for an order the moment payment is approved', priority: 'Must', status: 'Approved', tracesTo: 'BR-02' },
      { id: 'FR-03', type: 'functional', title: 'Let customers cancel an order themselves until it is picked', priority: 'Must', status: 'Approved', tracesTo: 'BR-03' },
      { id: 'FR-04', type: 'functional', title: 'Show a delivery estimate based on postcode and warehouse load', priority: 'Should', status: 'Draft', tracesTo: 'P-04' },
      { id: 'FR-05', type: 'functional', title: 'Offer another payment method when a card is declined, before cancelling', priority: 'Should', status: 'Draft', tracesTo: 'P-02' },
      { id: 'FR-06', type: 'functional', title: 'Require a cancellation reason from a fixed list', priority: 'Must', status: 'Approved', tracesTo: 'BR-04' },
      { id: 'FR-07', type: 'functional', title: 'Provide a daily cancellation dashboard by reason, channel and payment method', priority: 'Should', status: 'Draft', tracesTo: 'BR-04' },
      { id: 'FR-08', type: 'functional', title: 'Notify customers if dispatch will miss the promised date', priority: 'Could', status: 'Draft', tracesTo: 'P-04' },
      { id: 'NFR-01', type: 'non-functional', title: 'Stock sync latency: 99% of updates within 60 seconds', priority: 'Must', status: 'Approved', tracesTo: 'FR-01' },
      { id: 'NFR-02', type: 'non-functional', title: 'Self-service cancel available 99.5% of the time', priority: 'Must', status: 'Approved', tracesTo: 'FR-03' },
      { id: 'NFR-03', type: 'non-functional', title: 'Checkout page loads in under 2 seconds', priority: 'Should', status: 'Approved', tracesTo: 'FR-04' },
      { id: 'NFR-04', type: 'non-functional', title: 'Payment data handling stays PCI DSS compliant', priority: 'Must', status: 'Approved', tracesTo: 'FR-05' },
    ],
    userStories: [
      {
        id: 'US-01', title: 'Self-service cancel', requirement: 'FR-03',
        story: "As a customer, I want to cancel my order in the app, so that I don't have to wait for support.",
        acceptanceCriteria: [
          'Given my order is not yet picked, when I tap "Cancel order" and pick a reason, then the order is cancelled and confirmed within 1 minute.',
          'Given my order is already picked, when I open it, then the cancel button is hidden and I see how to return it instead.',
          'Given I cancel, then my refund starts automatically and I see the expected refund date.',
        ],
      },
      {
        id: 'US-02', title: 'Accurate stock', requirement: 'FR-01',
        story: 'As a customer, I want to see only items that are really in stock, so that my order is not cancelled later.',
        acceptanceCriteria: ["Given an item's stock reaches zero in the warehouse, when I view it within 1 minute, then it shows \"Out of stock\" and cannot be added to the basket."],
      },
      {
        id: 'US-03', title: 'Payment retry', requirement: 'FR-05',
        story: "As a customer, I want to try another payment method if my card is declined, so that I don't lose my order.",
        acceptanceCriteria: ['Given my card is declined, when I return to checkout, then my basket is kept for 30 minutes and I can choose another method.'],
      },
      {
        id: 'US-04', title: 'Cancellation dashboard', requirement: 'FR-07',
        story: 'As the Operations Manager, I want a daily view of cancellations by reason, so that I can spot problems the same day.',
        acceptanceCriteria: ["Given it is 8:00 each morning, then the dashboard shows the previous day's cancellations by reason, channel and payment method."],
      },
    ],
    options: [
      { id: 'OPT-A', name: 'Quick fixes', includes: 'Tune fraud rules, fix delivery-estimate text, add reason dropdown', costUsd: 15000, months: 1, expectedRate: '10–11%', risk: 'Leaves stock sync and self-service gaps', recommended: false },
      { id: 'OPT-B', name: 'Targeted system fixes', includes: 'Option A plus real-time stock sync, stock reservation, self-service cancel, payment retry, dashboard', costUsd: 120000, months: 4, expectedRate: '6–7%', risk: 'Integration work with the new inventory system', recommended: true },
      { id: 'OPT-C', name: 'Replace order management system', includes: 'New platform covering inventory, orders and payments', costUsd: 650000, months: 15, expectedRate: '5–6%', risk: 'Long timeline; losses continue meanwhile', recommended: false },
    ],
    roadmap: [
      { id: 'PH-1', name: 'Quick fixes', start: '2026-12-01', end: '2026-12-31', scope: 'Fraud rule tuning, fixed reason list, honest delivery text', status: 'Planned' },
      { id: 'PH-2', name: 'Stock accuracy', start: '2027-01-04', end: '2027-02-26', scope: 'Real-time sync and stock reservation, after a 2-week spike', status: 'Planned' },
      { id: 'PH-3', name: 'Self-service', start: '2027-03-01', end: '2027-03-31', scope: 'Customer cancel, payment retry, delay alerts', status: 'Planned' },
      { id: 'PH-4', name: 'Measure and tune', start: '2027-04-01', end: '2027-05-31', scope: 'Track KPIs against the 7% goal and adjust', status: 'Planned' },
    ],
    kpis: [
      { id: 'KPI-1', name: 'Order cancellation rate', unit: '%', baseline: 14.0, target: 7, direction: 'below' },
      { id: 'KPI-2', name: 'Out-of-stock cancellations per month', unit: 'orders', baseline: 1344, target: 270, direction: 'below' },
      { id: 'KPI-3', name: 'Card decline rate', unit: '%', baseline: 9, target: 4, direction: 'below' },
      { id: 'KPI-4', name: 'Cancellation contacts to customer service per month', unit: 'contacts', baseline: 2128, target: 1064, direction: 'below' },
      { id: 'KPI-5', name: 'Delivered by promised date', unit: '%', baseline: 41, target: 90, direction: 'above' },
    ],
    risks: [
      { id: 'RK-01', risk: 'Inventory system cannot support real-time sync', likelihood: 'Medium', impact: 'High', mitigation: 'Run a 2-week technical spike before committing Phase 2', owner: 'IT / Integration Lead', status: 'Open' },
      { id: 'RK-02', risk: 'Looser fraud rules raise chargebacks', likelihood: 'Medium', impact: 'Medium', mitigation: 'Change rules in small steps; Finance reviews chargebacks weekly', owner: 'Finance Analyst', status: 'Open' },
      { id: 'RK-03', risk: 'Self-service cancel increases total cancels at first', likelihood: 'Low', impact: 'Medium', mitigation: 'Track net cancels and add a "Change delivery date" option', owner: 'Product Owner', status: 'Open' },
      { id: 'RK-04', risk: 'IT team capacity shared with other projects', likelihood: 'High', impact: 'Medium', mitigation: 'Agree dedicated sprint capacity with the IT Lead upfront', owner: 'Head of E-commerce', status: 'Open' },
    ],
    checklist: [
      { id: 'd1', item: 'Project charter', sections: '1–2', done: false },
      { id: 'd2', item: 'Stakeholder register and RACI', sections: '2', done: false },
      { id: 'd3', item: 'As-Is process map in BPMN', sections: '3', done: false },
      { id: 'd4', item: 'Analysis workbook or SQL, with a dashboard', sections: '4', done: false },
      { id: 'd5', item: 'Business requirements document with traceability', sections: '5', done: false },
      { id: 'd6', item: 'User stories in Jira or Trello', sections: '5', done: false },
      { id: 'd7', item: 'To-Be process map and options analysis', sections: '6', done: false },
      { id: 'd8', item: '10-slide recommendation deck for the sponsor', sections: '1, 4, 6, 7', done: false },
    ],
    orders: buildOrders(),
  };
}

module.exports = { buildSeed, SCALE_FACTOR, COST_PER_CANCEL_USD };
