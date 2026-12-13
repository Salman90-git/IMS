// Every backend call lives here. VITE_DEMO=true uses in-memory sample data; VITE_DEMO=false talks to Flask (/api).
const DEMO = import.meta.env.VITE_DEMO === 'true'
const clone = (v) => JSON.parse(JSON.stringify(v))
const wait = (v) => new Promise((r) => setTimeout(() => r(clone(v)), 180))
const fail = (m) => new Promise((_, rej) => setTimeout(() => rej(new Error(m)), 180))

let onUnauthorized = null
let csrfTokenMemory = ''

export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn
}

function getCsrfToken() {
  if (csrfTokenMemory) return csrfTokenMemory
  const m = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/)
  return m ? decodeURIComponent(m[1]) : ''
}

function toQuery(params = {}) {
  const qs = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v))
  })
  const s = qs.toString()
  return s ? `?${s}` : ''
}

async function request(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase()
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const token = getCsrfToken()
    if (token) headers['X-CSRF-Token'] = token
  }

  const res = await fetch('/api' + path, {
    credentials: 'include',
    ...options,
    method,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (data && data.csrf_token) csrfTokenMemory = data.csrf_token

  if (res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/me')) {
    if (onUnauthorized) onUnauthorized()
  }
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.')
  return data
}

// ---- Demo In-Memory Data ----
const WH = ['Karachi Main', 'Lahore', 'Islamabad']
const mk = (sku, name, category, s, reorder, price, cost, supplier = 'Al-Noor Traders') => ({
  sku,
  name,
  category,
  supplier,
  stock: { 'Karachi Main': s[0], Lahore: s[1], Islamabad: s[2] },
  reorder,
  price,
  cost,
})
const products = [
  mk('SKU-1001', 'Steel Bolt M8', 'Hardware', [70, 30, 20], 50, 45, 30, 'Al-Noor Traders'),
  mk('SKU-1002', 'Copper Wire 2mm', 'Electrical', [10, 5, 3], 40, 320, 240, 'Lahore Wire Works'),
  mk('SKU-1003', 'LED Panel 40W', 'Electrical', [40, 25, 10], 30, 1450, 1100, 'Metro Supplies'),
  mk('SKU-1004', 'PVC Pipe 1in', 'Plumbing', [4, 3, 1], 25, 210, 150, 'Al-Noor Traders'),
  mk('SKU-1005', 'Safety Gloves', 'Safety', [100, 60, 40], 60, 180, 120, 'Indus Safety Corp'),
  mk('SKU-1006', 'Drill Bit Set', 'Tools', [14, 12, 8], 20, 950, 700, 'Metro Supplies'),
].map((p, i) => ({ id: i + 1, ...p }))
const total = (p) => Object.values(p.stock).reduce((a, b) => a + b, 0)
const view = (p) => ({ ...p, qty: total(p) })

let seq = 100
let who = 'admin'
const movements = [
  {
    id: 1,
    product: 'Steel Bolt M8',
    type: 'PO receipt',
    qty: 50,
    where: 'Karachi Main',
    when: '2026-12-11 09:00',
    by: 'Bilal Ahmed',
  },
  {
    id: 2,
    product: 'LED Panel 40W',
    type: 'Sale',
    qty: -12,
    where: 'Lahore',
    when: '2026-12-11 06:30',
    by: 'Ayesha Khan',
  },
  {
    id: 3,
    product: 'Copper Wire 2mm',
    type: 'Transfer out',
    qty: -20,
    where: 'Karachi Main',
    when: '2026-12-10 16:00',
    by: 'Bilal Ahmed',
  },
  {
    id: 4,
    product: 'Safety Gloves',
    type: 'Adjustment',
    qty: -3,
    where: 'Islamabad',
    when: '2026-12-10 11:20',
    by: 'Bilal Ahmed',
  },
]
const audit = [
  {
    id: 1,
    when: '2026-12-11 09:12:00',
    user: 'manager',
    action: 'UPDATE',
    table: 'Products',
    record: 'SKU-1003',
    before: { selling_price: 1400 },
    after: { selling_price: 1450 },
  },
]
const log = (action, table, record, before, after) =>
  audit.unshift({ id: ++seq, when: 'Just now', user: who, action, table, record, before, after })
const move = (p, type, qty, where) =>
  movements.unshift({
    id: ++seq,
    product: p.name,
    type,
    qty,
    where,
    when: new Date().toISOString().slice(0, 16).replace('T', ' '),
    by: who,
  })

const orders = {
  purchase: [
    {
      id: 1,
      no: 'PO-2026-0001',
      party: 'Al-Noor Traders',
      warehouse: 'Karachi Main',
      date: '2026-12-02',
      status: 'Pending',
      items: [{ product_id: 2, name: 'Copper Wire 2mm', qty: 100, price: 240 }],
    },
    {
      id: 2,
      no: 'PO-2026-0002',
      party: 'Metro Supplies',
      warehouse: 'Lahore',
      date: '2026-11-28',
      status: 'Received',
      items: [{ product_id: 5, name: 'Safety Gloves', qty: 200, price: 120 }],
    },
  ],
  sales: [
    {
      id: 1,
      no: 'SO-2026-0001',
      party: 'Metro Builders',
      warehouse: 'Lahore',
      date: '2026-12-09',
      status: 'Draft',
      items: [{ product_id: 3, name: 'LED Panel 40W', qty: 10, price: 1450 }],
    },
    {
      id: 2,
      no: 'SO-2026-0002',
      party: 'Karachi Hardware Mart',
      warehouse: 'Karachi Main',
      date: '2026-12-05',
      status: 'Confirmed',
      items: [{ product_id: 6, name: 'Drill Bit Set', qty: 4, price: 950 }],
    },
    {
      id: 3,
      no: 'SO-2026-0003',
      party: 'Zeeshan Traders',
      warehouse: 'Islamabad',
      date: '2026-12-10',
      status: 'Draft',
      items: [{ product_id: 1, name: 'Steel Bolt M8', qty: 500, price: 45 }],
    },
  ],
}
let demoSuppliers = [
  {
    id: 1,
    name: 'Al-Noor Traders',
    contact_person: 'Tariq Mahmood',
    email: 'sales@alnoortraders.pk',
    phone: '+92-21-32561001',
    address: 'Jodia Bazaar, Karachi',
    active: true,
    total_orders: 1,
    total_spend: 24000,
  },
  {
    id: 2,
    name: 'Metro Supplies',
    contact_person: 'Faisal Iqbal',
    email: 'orders@metrosupplies.pk',
    phone: '+92-42-35884412',
    address: 'Brandreth Road, Lahore',
    active: true,
    total_orders: 1,
    total_spend: 24000,
  },
  {
    id: 3,
    name: 'Lahore Wire Works',
    contact_person: 'Kamran Siddiqui',
    email: 'kamran@lahorewire.pk',
    phone: '+92-42-37509188',
    address: 'Kot Lakhpat, Lahore',
    active: true,
    total_orders: 0,
    total_spend: 0,
  },
]
let demoCustomers = [
  {
    id: 1,
    name: 'Metro Builders',
    contact_person: 'Hamza Qureshi',
    email: 'procurement@metrobuilders.pk',
    phone: '+92-42-36369900',
    address: 'Gulberg III, Lahore',
    active: true,
    total_orders: 1,
  },
  {
    id: 2,
    name: 'Karachi Hardware Mart',
    contact_person: 'Imran Raza',
    email: 'imran@khm.pk',
    phone: '+92-21-32418822',
    address: 'Bohrapir, Karachi',
    active: true,
    total_orders: 1,
  },
  {
    id: 3,
    name: 'Zeeshan Traders',
    contact_person: 'Zeeshan Ali',
    email: 'zeeshan@zeeshantraders.pk',
    phone: '+92-51-4432110',
    address: 'Blue Area, Islamabad',
    active: true,
    total_orders: 1,
  },
]

const resolved = new Set()
const openAlerts = () =>
  products
    .filter((p) => total(p) <= p.reorder && !resolved.has(p.id))
    .map((p) => ({
      id: p.id,
      product: p.name,
      warehouse: 'All warehouses',
      qty: total(p),
      reorder: p.reorder,
      status: 'OPEN',
    }))
const salesByMonth = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((month, i) => ({
  month,
  total: [310, 420, 380, 510, 470, 560][i] * 1000,
}))
const demoRoles = {
  admin: ['Salman Hassan', 'admin', '', null],
  manager: ['Ayesha Khan', 'manager', 'Karachi Main', null],
  staff: ['Bilal Ahmed', 'warehouse_staff', 'Lahore', null],
  viewer: ['Sara Malik', 'viewer', '', null],
  customer: ['Imran Raza', 'customer', '', 2],
}
let demoUsers = [
  {
    id: 1,
    full_name: 'Salman Hassan',
    username: 'admin',
    email: 'salman@stockroom.pk',
    role: 'admin',
    warehouse: '',
    active: true,
  },
  {
    id: 2,
    full_name: 'Ayesha Khan',
    username: 'manager',
    email: 'ayesha@stockroom.pk',
    role: 'manager',
    warehouse: 'Karachi Main',
    active: true,
  },
  {
    id: 3,
    full_name: 'Bilal Ahmed',
    username: 'staff',
    email: 'bilal@stockroom.pk',
    role: 'warehouse_staff',
    warehouse: 'Lahore',
    active: true,
  },
  {
    id: 4,
    full_name: 'Sara Malik',
    username: 'viewer',
    email: 'sara@stockroom.pk',
    role: 'viewer',
    warehouse: '',
    active: true,
  },
  {
    id: 5,
    full_name: 'Imran Raza',
    username: 'customer',
    email: 'imran@khm.pk',
    role: 'customer',
    warehouse: '',
    active: true,
  },
]
let demoPendingUsers = [
  {
    id: 101,
    full_name: 'Zainab Raza',
    username: 'zainab',
    email: 'zainab@stockroom.pk',
    requested_role: 'warehouse_staff',
    role: 'warehouse_staff',
    warehouse: 'Islamabad',
    approval_status: 'pending',
    created_at: '2026-12-13 10:15:00',
  },
]
const T = { purchase: 'PurchaseOrders', sales: 'SalesOrders' }
const find = (id) => products.find((p) => p.id === +id)

function paginateDemo(list, params = {}) {
  if (!params.page) return list
  const page = +params.page || 1
  const perPage = +params.per_page || 20
  const start = (page - 1) * perPage
  return { items: list.slice(start, start + perPage), total: list.length, page, per_page: perPage }
}

export const api = {
  registerOptions: () => (DEMO ? wait({ ok: true, warehouses: WH, setup_needed: false }) : request('/auth/csrf')),
  setupStatus: () => (DEMO ? fail('Initial admin setup is already complete.') : request('/setup')),
  setupFirstAdmin: (payload) =>
    DEMO ? fail('Initial admin setup is already complete.') : request('/setup', { method: 'POST', body: payload }),
  login: (username, password, role) => {
    if (!DEMO) return request('/auth/login', { method: 'POST', body: { username, password, role } })
    const [full_name, realRole, warehouse, customer_id] = demoRoles[username.toLowerCase()] || demoRoles.admin
    if (role && realRole !== role) {
      const lbl =
        {
          admin: 'Admin',
          manager: 'Manager',
          warehouse_staff: 'Warehouse staff',
          viewer: 'Viewer',
          customer: 'Customer',
        }[role] || role
      return fail(`This account is not a ${lbl} account. Pick your correct role.`)
    }
    who = username.toLowerCase()
    return wait({ username, full_name, role: realRole, warehouse, customer_id })
  },
  registerCustomer: (payload) => {
    if (!DEMO) return request('/auth/register-customer', { method: 'POST', body: payload })
    const cid = ++seq
    demoCustomers = [
      ...demoCustomers,
      {
        id: cid,
        name: payload.full_name,
        contact_person: payload.full_name,
        email: payload.email.toLowerCase(),
        phone: payload.phone || '',
        address: payload.address || '',
        active: true,
        total_orders: 0,
      },
    ]
    return wait({
      username: payload.username,
      full_name: payload.full_name,
      role: 'customer',
      warehouse: '',
      customer_id: cid,
    })
  },
  register: (payload) => {
    if (!DEMO) return request('/auth/register', { method: 'POST', body: payload })
    if (payload.requested_role === 'admin') return fail('Self-registration is not allowed for Admin.')
    if (
      demoUsers.some((x) => x.username === payload.username) ||
      demoPendingUsers.some((x) => x.username === payload.username)
    ) {
      return fail('That username is already taken.')
    }
    demoPendingUsers.push({
      id: ++seq,
      full_name: payload.full_name,
      username: payload.username,
      email: payload.email,
      requested_role: payload.requested_role,
      role: payload.requested_role,
      warehouse: payload.warehouse || '',
      approval_status: 'pending',
      created_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
    })
    return wait({ ok: true, message: 'Request sent. An admin will review it before you can sign in.' })
  },
  logout: () => (DEMO ? wait({}) : request('/auth/logout', { method: 'POST' })),
  me: () => (DEMO ? Promise.reject() : request('/auth/me')),
  changePassword: (body) => (DEMO ? wait({ ok: true }) : request('/auth/change-password', { method: 'POST', body })),

  dashboard: () =>
    DEMO
      ? wait({
          summary: {
            products: products.length,
            stock_value: products.reduce((a, p) => a + total(p) * p.cost, 0),
            low_stock: openAlerts().length,
            pending_orders:
              orders.purchase.filter((o) => o.status === 'Pending').length +
              orders.sales.filter((o) => o.status === 'Draft').length,
          },
          sales: salesByMonth,
          warehouses: WH.map((name) => ({ name, units: products.reduce((a, p) => a + p.stock[name], 0) })),
          reorder: openAlerts(),
          movements: movements.slice(0, 5),
        })
      : request('/dashboard'),

  products: () => (DEMO ? wait(products.map(view)) : request('/products')),
  product: (id) => {
    if (!DEMO) return request(`/products/${id}`)
    const p = find(id)
    if (!p) return fail('Product not found.')
    return wait({ ...view(p), movements: movements.filter((m) => m.product === p.name) })
  },
  saveProduct: (p) => {
    if (!DEMO) return request(p.id ? `/products/${p.id}` : '/products', { method: p.id ? 'PUT' : 'POST', body: p })
    if (products.some((x) => x.sku === p.sku && x.id !== p.id)) return fail('That SKU already exists.')
    const next = { sku: p.sku, name: p.name, category: p.category, reorder: +p.reorder, price: +p.price, cost: +p.cost }
    if (p.id) {
      const x = find(p.id)
      const before = { name: x.name, selling_price: x.price, reorder_level: x.reorder }
      Object.assign(x, next)
      log('UPDATE', 'Products', x.sku, before, { name: x.name, selling_price: x.price, reorder_level: x.reorder })
    } else {
      products.push({ id: ++seq, ...next, stock: { 'Karachi Main': 0, Lahore: 0, Islamabad: 0 } })
      log('INSERT', 'Products', next.sku, null, next)
    }
    return wait({})
  },

  alerts: () => (DEMO ? wait(openAlerts()) : request('/alerts')),
  resolveAlert: (id) => (DEMO ? (resolved.add(id), wait({})) : request(`/alerts/${id}/resolve`, { method: 'POST' })),

  movements: (params = {}) => {
    if (!DEMO) return request('/movements' + toQuery(params))
    const filtered = movements.filter((m) => {
      if (params.type && m.type !== params.type) return false
      if (params.q && !(m.product + m.where).toLowerCase().includes(params.q.toLowerCase())) return false
      return true
    })
    return wait(paginateDemo(filtered, params))
  },

  warehouseNames: () => (DEMO ? wait(WH) : request('/warehouses')),
  parties: (kind) => {
    if (!DEMO) return request(`/parties/${kind}`)
    if (kind === 'purchase') return wait(demoSuppliers.map((x) => x.name))
    return wait(demoCustomers.map((c) => ({ id: c.id, name: c.name, email: c.email, label: `${c.name} (${c.email})` })))
  },

  suppliers: () => (DEMO ? wait(demoSuppliers) : request('/suppliers')),
  saveSupplier: (s) => {
    if (!DEMO) return request(s.id ? `/suppliers/${s.id}` : '/suppliers', { method: s.id ? 'PUT' : 'POST', body: s })
    if (s.id) demoSuppliers = demoSuppliers.map((x) => (x.id === s.id ? { ...x, ...s } : x))
    else demoSuppliers = [...demoSuppliers, { ...s, id: ++seq, total_orders: 0, total_spend: 0 }]
    return wait(s)
  },

  customers: () => (DEMO ? wait(demoCustomers) : request('/customers')),
  saveCustomer: (c) => {
    if (!DEMO) return request(c.id ? `/customers/${c.id}` : '/customers', { method: c.id ? 'PUT' : 'POST', body: c })
    if (c.id) demoCustomers = demoCustomers.map((x) => (x.id === c.id ? { ...x, ...c } : x))
    else demoCustomers = [...demoCustomers, { ...c, id: ++seq, total_orders: 0 }]
    return wait(c)
  },

  orders: (kind, params = {}) => {
    if (!DEMO) return request(`/orders/${kind}` + toQuery(params))
    const filtered = orders[kind].filter(
      (o) => (!params.status || o.status === params.status) && (!params.channel || o.channel === params.channel),
    )
    return wait(paginateDemo(filtered, params))
  },
  createOrder: (kind, o) => {
    if (!DEMO) return request(`/orders/${kind}`, { method: 'POST', body: o })
    const items = o.items.map((i) => {
      const p = find(i.product_id)
      return { product_id: p.id, name: p.name, qty: +i.qty, price: kind === 'purchase' ? p.cost : p.price }
    })
    const partyLabel =
      kind === 'sales' ? demoCustomers.find((c) => c.id === +o.customer_id)?.name || 'Customer' : o.party
    const rec = {
      id: ++seq,
      no: `${kind === 'purchase' ? 'PO' : 'SO'}-2026-${String(orders[kind].length + 1).padStart(4, '0')}`,
      party: partyLabel,
      warehouse: o.warehouse,
      date: new Date().toISOString().slice(0, 10),
      status: kind === 'purchase' ? 'Pending' : 'Draft',
      channel: 'staff',
      items,
    }
    orders[kind].unshift(rec)
    log('INSERT', T[kind], rec.no, null, { status: rec.status, items: items.length })
    return wait(rec)
  },
  orderAction: (kind, id, action) => {
    if (!DEMO) return request(`/orders/${kind}/${id}/${action}`, { method: 'POST' })
    const o = orders[kind].find((x) => x.id === id)
    const before = { status: o.status }
    if (kind === 'purchase' && action === 'receive') {
      o.items.forEach((i) => {
        const p = find(i.product_id)
        p.stock[o.warehouse] += i.qty
        move(p, 'PO receipt', i.qty, o.warehouse)
      })
      o.status = 'Received'
    } else if (kind === 'sales' && action === 'confirm') {
      for (const i of o.items) {
        const p = find(i.product_id)
        const have = p.stock[o.warehouse]
        if (have < i.qty)
          return fail(`Insufficient stock for ${p.name} at ${o.warehouse}: ${have} available, ${i.qty} requested.`)
      }
      o.items.forEach((i) => {
        const p = find(i.product_id)
        p.stock[o.warehouse] -= i.qty
        move(p, 'Sale', -i.qty, o.warehouse)
        resolved.delete(p.id)
      })
      o.status = 'Confirmed'
    } else if (action === 'cancel') {
      if (kind === 'sales' && o.status === 'Confirmed') {
        o.items.forEach((i) => {
          const p = find(i.product_id)
          p.stock[o.warehouse] += i.qty
          move(p, 'Sale cancelled', i.qty, o.warehouse)
        })
      }
      o.status = 'Cancelled'
    }
    log('UPDATE', T[kind], o.no, before, { status: o.status })
    return wait(o)
  },

  transfer: (t) => {
    if (!DEMO) return request('/stock/transfer', { method: 'POST', body: t })
    const p = find(t.product_id)
    const q = +t.qty
    if (t.from === t.to) return fail('Source and destination warehouse must be different.')
    if (!(q > 0)) return fail('Quantity must be at least 1.')
    if (p.stock[t.from] < q)
      return fail(`Insufficient stock for ${p.name} at ${t.from}: ${p.stock[t.from]} available, ${q} requested.`)
    const before = { [t.from]: p.stock[t.from], [t.to]: p.stock[t.to] }
    p.stock[t.from] -= q
    p.stock[t.to] += q
    move(p, 'Transfer out', -q, t.from)
    move(p, 'Transfer in', q, t.to)
    log('UPDATE', 'Inventory', p.sku, before, { [t.from]: p.stock[t.from], [t.to]: p.stock[t.to] })
    return wait({})
  },
  adjust: (a) => {
    if (!DEMO) return request('/stock/adjust', { method: 'POST', body: a })
    const p = find(a.product_id)
    const c = +a.change
    if (!c) return fail('Enter a change other than 0 (use a minus sign to remove stock).')
    if (p.stock[a.warehouse] + c < 0)
      return fail(`Stock cannot go below zero. Only ${p.stock[a.warehouse]} on hand at ${a.warehouse}.`)
    const before = { [a.warehouse]: p.stock[a.warehouse] }
    p.stock[a.warehouse] += c
    move(p, 'Adjustment', c, a.warehouse)
    log('UPDATE', 'Inventory', p.sku, { ...before, reason: a.reason }, { [a.warehouse]: p.stock[a.warehouse] })
    return wait({})
  },

  reports: () => {
    if (!DEMO) return request('/reports')
    const cats = {}
    products.forEach((p) => {
      cats[p.category] = (cats[p.category] || 0) + total(p) * p.cost
    })
    return wait({
      sales: salesByMonth,
      valuation: Object.entries(cats).map(([category, value]) => ({ category, value })),
      top: [
        ['Safety Gloves', 420, 75600],
        ['Steel Bolt M8', 380, 17100],
        ['LED Panel 40W', 96, 139200],
        ['Drill Bit Set', 41, 38950],
        ['Copper Wire 2mm', 33, 10560],
      ].map(([name, units, revenue]) => ({ name, units, revenue })),
      suppliers: demoSuppliers.map((s) => ({
        name: s.name,
        total_orders: s.total_orders,
        received_orders: s.total_orders,
        pending_orders: 0,
        total_spend: s.total_spend,
      })),
      analytics: { warehouse_ranks: [], sales_rollup: [] },
    })
  },
  auditLog: (params = {}) => {
    if (!DEMO) return request('/audit-log' + toQuery(params))
    const filtered = audit.filter(
      (r) => (!params.table || r.table === params.table) && (!params.action || r.action === params.action),
    )
    return wait(paginateDemo(filtered, params))
  },

  users: (status = '') => {
    if (!DEMO) return request('/users' + toQuery({ status }))
    return wait(status === 'pending' ? demoPendingUsers : demoUsers)
  },
  pendingUsers: () => api.users('pending'),
  approveUser: (id, body) => {
    if (!DEMO) return request(`/users/${id}/approve`, { method: 'POST', body })
    const req = demoPendingUsers.find((x) => x.id === id)
    if (!req) return fail('User request not found.')
    demoPendingUsers = demoPendingUsers.filter((x) => x.id !== id)
    demoUsers = [
      ...demoUsers,
      { ...req, role: body.role || req.requested_role, warehouse: body.warehouse ?? req.warehouse, active: true },
    ]
    return wait({ ok: true })
  },
  rejectUser: (id, body) => {
    if (!DEMO) return request(`/users/${id}/reject`, { method: 'POST', body })
    demoPendingUsers = demoPendingUsers.filter((x) => x.id !== id)
    return wait({ ok: true })
  },
  saveUser: (u) => {
    if (!DEMO) return request(u.id ? `/users/${u.id}` : '/users', { method: u.id ? 'PUT' : 'POST', body: u })
    if (demoUsers.some((x) => x.username === u.username && x.id !== u.id))
      return fail('That username is already taken.')
    if (u.id) demoUsers = demoUsers.map((x) => (x.id === u.id ? { ...x, ...u } : x))
    else demoUsers = [...demoUsers, { ...u, id: ++seq }]
    log(u.id ? 'UPDATE' : 'INSERT', 'Users', u.username, null, { role: u.role, active: u.active })
    return wait(u)
  },

  // ---- Customer Lite Storefront ----
  shopProducts: (params = {}) => {
    if (!DEMO) return request('/shop/products' + toQuery(params))
    const list = products
      .map((p) => {
        const tot = total(p)
        return {
          id: p.id,
          sku: p.sku,
          name: p.name,
          category: p.category,
          selling_price: p.price,
          availability: tot <= 0 ? 'Out of stock' : tot <= p.reorder ? 'Low stock' : 'In stock',
          stock_display: tot <= 10 ? String(tot) : '10+',
          in_stock: tot > 0,
        }
      })
      .filter(
        (p) =>
          (!params.category || p.category === params.category) &&
          (!params.q || (p.name + p.sku).toLowerCase().includes(params.q.toLowerCase())),
      )
    return wait(paginateDemo(list, { page: params.page || 1, per_page: params.per_page || 12 }))
  },
  shopCategories: () => (DEMO ? wait([...new Set(products.map((p) => p.category))]) : request('/shop/categories')),
  shopPlaceOrder: (items) =>
    DEMO
      ? wait({ id: ++seq, no: 'SO-2026-0099', status: 'Draft', total_amount: 0, items })
      : request('/shop/orders', { method: 'POST', body: { items } }),
  shopOrders: () => (DEMO ? wait(orders.sales) : request('/shop/orders')),
  shopOrder: (id) => (DEMO ? wait(orders.sales[0]) : request(`/shop/orders/${id}`)),
  shopCancelOrder: (id) => (DEMO ? wait({ ok: true }) : request(`/shop/orders/${id}/cancel`, { method: 'POST' })),
  shopProfile: () =>
    DEMO
      ? wait({
          full_name: 'Imran Raza',
          username: 'customer',
          email: 'imran@khm.pk',
          phone: '+92-21-32418822',
          address: 'Bohrapir, Karachi',
        })
      : request('/shop/profile'),
  shopSaveProfile: (body) => (DEMO ? wait({ ok: true, ...body }) : request('/shop/profile', { method: 'PUT', body })),
}
