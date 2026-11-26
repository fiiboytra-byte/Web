// Builds a standard REST router for one collection:
//   GET /            list, with ?field=value filters and ?q= text search
//   GET /:id         one item
//   POST /           create (validated)
//   PUT /:id         replace (all required fields)
//   PATCH /:id       partial update
//   DELETE /:id      delete
const express = require('express');
const store = require('./store');
const { notFound, badRequest, HttpError, wrap } = require('./errors');

function createCrudRouter({ collection, label, fields, required = [], enums = {}, types = {}, idPrefix, filters = [] }) {
  const router = express.Router();
  const items = () => store.collection(collection);
  const find = (id) => items().find((i) => i.id.toLowerCase() === String(id).toLowerCase());

  function validate(body, { partial }) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('Request body must be a JSON object');
    const errors = [];
    const unknown = Object.keys(body).filter((k) => k !== 'id' && !fields.includes(k));
    if (unknown.length) errors.push(`Unknown field(s): ${unknown.join(', ')}`);
    if (!partial) {
      for (const f of required) {
        if (body[f] === undefined || body[f] === null || body[f] === '') errors.push(`'${f}' is required`);
      }
    }
    for (const [f, allowed] of Object.entries(enums)) {
      if (body[f] !== undefined && !allowed.includes(body[f])) errors.push(`'${f}' must be one of: ${allowed.join(', ')}`);
    }
    for (const [f, type] of Object.entries(types)) {
      if (body[f] === undefined) continue;
      const ok = type === 'array' ? Array.isArray(body[f]) : typeof body[f] === type;
      if (!ok) errors.push(`'${f}' must be a ${type}`);
    }
    if (errors.length) throw badRequest('Validation failed', errors);
    return Object.fromEntries(fields.filter((f) => body[f] !== undefined).map((f) => [f, body[f]]));
  }

  function nextId(body) {
    const prefix = typeof idPrefix === 'function' ? idPrefix(body) : idPrefix;
    const nums = items()
      .filter((i) => i.id.startsWith(`${prefix}-`))
      .map((i) => parseInt(i.id.slice(prefix.length + 1), 10))
      .filter((n) => !Number.isNaN(n));
    const n = (nums.length ? Math.max(...nums) : 0) + 1;
    return `${prefix}-${String(n).padStart(2, '0')}`;
  }

  router.get('/', wrap((req, res) => {
    let list = items();
    for (const f of filters) {
      if (req.query[f] !== undefined) {
        const want = String(req.query[f]).toLowerCase();
        list = list.filter((i) => String(i[f]).toLowerCase() === want);
      }
    }
    if (req.query.q) {
      const q = String(req.query.q).toLowerCase();
      list = list.filter((i) => Object.values(i).some((v) => typeof v === 'string' && v.toLowerCase().includes(q)));
    }
    res.json({ count: list.length, data: list });
  }));

  router.get('/:id', wrap((req, res) => {
    const item = find(req.params.id);
    if (!item) throw notFound(label, req.params.id);
    res.json(item);
  }));

  router.post('/', wrap((req, res) => {
    const clean = validate(req.body, { partial: false });
    const id = req.body.id ? String(req.body.id) : nextId(clean);
    if (find(id)) throw new HttpError(409, `${label} '${id}' already exists`);
    const item = { id, ...clean };
    items().push(item);
    store.save();
    res.status(201).location(`${req.baseUrl}/${id}`).json(item);
  }));

  router.put('/:id', wrap((req, res) => {
    const list = items();
    const idx = list.findIndex((i) => i.id.toLowerCase() === req.params.id.toLowerCase());
    if (idx === -1) throw notFound(label, req.params.id);
    const clean = validate(req.body, { partial: false });
    list[idx] = { id: list[idx].id, ...clean };
    store.save();
    res.json(list[idx]);
  }));

  router.patch('/:id', wrap((req, res) => {
    const item = find(req.params.id);
    if (!item) throw notFound(label, req.params.id);
    Object.assign(item, validate(req.body, { partial: true }));
    store.save();
    res.json(item);
  }));

  router.delete('/:id', wrap((req, res) => {
    const list = items();
    const idx = list.findIndex((i) => i.id.toLowerCase() === req.params.id.toLowerCase());
    if (idx === -1) throw notFound(label, req.params.id);
    list.splice(idx, 1);
    store.save();
    res.status(204).end();
  }));

  return router;
}

module.exports = { createCrudRouter };
