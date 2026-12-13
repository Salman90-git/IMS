import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import Icon from '../Icon.jsx'
import { useAuth } from '../App.jsx'
import { ErrorBanner, Modal, Pagination, Skeleton, money, useToast } from '../ui.jsx'

const CFG = {
  purchase: {
    party: 'Supplier',
    add: 'New purchase order',
    statuses: ['Pending', 'Received', 'Cancelled'],
    actions: {
      Pending: [
        ['receive', 'Receive stock'],
        ['cancel', 'Cancel'],
      ],
    },
    price: 'cost',
  },
  sales: {
    party: 'Customer',
    add: 'New sales order',
    statuses: ['Draft', 'Confirmed', 'Cancelled'],
    actions: {
      Draft: [
        ['confirm', 'Confirm'],
        ['cancel', 'Cancel'],
      ],
      Confirmed: [['cancel', 'Cancel']],
    },
    price: 'price',
  },
}
const tone = { Pending: 'mid', Draft: 'mid', Received: 'ok', Confirmed: 'ok', Cancelled: 'off' }
const sum = (o) => (o.items || []).reduce((a, i) => a + i.qty * i.price, 0)
const PER_PAGE = 15

export default function Orders({ kind }) {
  const c = CFG[kind]
  const { user } = useAuth()
  const isStaff = user.role === 'warehouse_staff'
  const canEdit = user.role !== 'viewer'
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [products, setProducts] = useState([])
  const [parties, setParties] = useState([])
  const [whs, setWhs] = useState([])
  const [status, setStatus] = useState('')
  const [channel, setChannel] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [form, setForm] = useState(null)
  const [act, setAct] = useState(null)
  const [invoice, setInvoice] = useState(null)
  const [error, setError] = useState('')
  const [toast, say] = useToast()

  const load = useCallback(() => {
    setLoadError('')
    api
      .orders(kind, { status, channel: kind === 'sales' ? channel : '', from, to, page, per_page: PER_PAGE })
      .then(setData)
      .catch((err) => setLoadError(err.message))
  }, [kind, status, channel, from, to, page])

  useEffect(() => {
    setData(null)
    setStatus('')
    setChannel('')
    setFrom('')
    setTo('')
    setPage(1)
  }, [kind])

  useEffect(load, [load])

  useEffect(() => {
    api
      .products()
      .then(setProducts)
      .catch(() => {})
    api
      .parties(kind)
      .then(setParties)
      .catch(() => {})
    api
      .warehouseNames()
      .then(setWhs)
      .catch(() => {})
  }, [kind])

  const staffWh = isStaff && user.warehouse ? [user.warehouse] : whs
  const open = () => {
    setError('')
    setForm(
      kind === 'sales'
        ? {
            customer_id: parties[0]?.id || '',
            warehouse: staffWh[0] || '',
            items: [{ product_id: products[0]?.id || '', qty: 1 }],
          }
        : {
            party: parties[0] || '',
            warehouse: staffWh[0] || '',
            items: [{ product_id: products[0]?.id || '', qty: 1 }],
          },
    )
  }
  const setItem = (idx, patch) =>
    setForm({ ...form, items: form.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) })
  const price = (id) => {
    const p = products.find((x) => x.id === +id)
    return p ? p[c.price] : 0
  }
  const formTotal = form ? form.items.reduce((a, i) => a + price(i.product_id) * (+i.qty || 0), 0) : 0

  const save = async (e) => {
    e.preventDefault()
    setError('')
    if (kind === 'sales' && !form.customer_id) return setError('Please pick a customer.')
    if (kind === 'purchase' && !form.party) return setError('Please pick a supplier.')
    if (!form.warehouse) return setError('Please pick a warehouse.')
    if (form.items.some((i) => !i.product_id || !(+i.qty >= 1)))
      return setError('Every item needs a product and quantity >= 1.')
    try {
      const payload = {
        ...(kind === 'sales' ? { customer_id: +form.customer_id } : { party: form.party }),
        warehouse: form.warehouse,
        items: form.items.map((i) => ({ product_id: +i.product_id, qty: +i.qty })),
      }
      await api.createOrder(kind, payload)
      setForm(null)
      say('Order created.')
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  const run = async () => {
    setError('')
    try {
      await api.orderAction(kind, act.o.id, act.action)
      setAct(null)
      say(`${act.o.no} updated.`)
      load()
      api
        .products()
        .then(setProducts)
        .catch(() => {})
    } catch (err) {
      setError(err.message)
    }
  }

  const rows = data?.items || []

  return (
    <>
      <div className="toolbar no-print">
        <select
          aria-label="Filter status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All statuses</option>
          {c.statuses.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        {kind === 'sales' && (
          <select
            aria-label="Filter channel"
            value={channel}
            onChange={(e) => {
              setChannel(e.target.value)
              setPage(1)
            }}
          >
            <option value="">All channels</option>
            <option value="online">Online only</option>
            <option value="staff">Staff orders</option>
          </select>
        )}
        <input
          type="date"
          aria-label="From date"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value)
            setPage(1)
          }}
          className="date-input"
        />
        <input
          type="date"
          aria-label="To date"
          value={to}
          onChange={(e) => {
            setTo(e.target.value)
            setPage(1)
          }}
          className="date-input"
        />
        <div className="spacer" />
        {canEdit && (
          <button className="btn" onClick={open} disabled={!products.length || !parties.length}>
            <Icon name="plus" size={16} /> {c.add}
          </button>
        )}
      </div>

      <ErrorBanner message={loadError} onRetry={load} />
      {!data && !loadError ? (
        <Skeleton rows={6} />
      ) : (
        <div className="panel flush no-print">
          <table>
            <thead>
              <tr>
                <th>Order</th>
                <th>{c.party}</th>
                <th>Warehouse</th>
                <th>Date</th>
                <th className="num">Total</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id}>
                  <td>
                    <b>{o.no}</b> {o.channel === 'online' && <span className="badge online">Online</span>}
                    <span className="sub">{(o.items || []).map((i) => `${i.name} x${i.qty}`).join(', ')}</span>
                  </td>
                  <td>
                    {o.party}
                    {o.party_email && <span className="sub">{o.party_email}</span>}
                  </td>
                  <td>{o.warehouse}</td>
                  <td>{o.date}</td>
                  <td className="num">{money(sum(o))}</td>
                  <td>
                    <span className={`badge ${tone[o.status]}`}>{o.status}</span>
                  </td>
                  <td className="num actions">
                    <button className="btn outline small" onClick={() => setInvoice(o)} title="View / Print Invoice">
                      <Icon name="printer" size={14} /> Invoice
                    </button>
                    {canEdit &&
                      (c.actions[o.status] || []).map(([a, label]) => (
                        <button
                          key={a}
                          className={`btn small ${a === 'cancel' ? 'outline' : ''}`}
                          onClick={() => {
                            setError('')
                            setAct({ o, action: a, label })
                          }}
                        >
                          {label}
                        </button>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && !rows.length && <div className="empty">No orders match the current filters.</div>}
          {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={setPage} />}
        </div>
      )}

      {form && (
        <Modal title={c.add} onClose={() => setForm(null)}>
          <form onSubmit={save} className="form">
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <div className="two">
              <label>
                {c.party}
                {kind === 'sales' ? (
                  <select value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: +e.target.value })}>
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select value={form.party} onChange={(e) => setForm({ ...form, party: e.target.value })}>
                    {parties.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                )}
              </label>
              <label>
                Warehouse
                <select
                  value={form.warehouse}
                  disabled={isStaff}
                  onChange={(e) => setForm({ ...form, warehouse: e.target.value })}
                >
                  {staffWh.map((w) => (
                    <option key={w}>{w}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="items">
              {form.items.map((it, idx) => (
                <div key={idx} className="item-row">
                  <select value={it.product_id} onChange={(e) => setItem(idx, { product_id: +e.target.value })}>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="1"
                    value={it.qty}
                    onChange={(e) => setItem(idx, { qty: e.target.value })}
                    aria-label="Quantity"
                  />
                  <span className="muted">{money(price(it.product_id))}</span>
                  <button
                    type="button"
                    className="btn outline small"
                    disabled={form.items.length === 1}
                    onClick={() => setForm({ ...form, items: form.items.filter((_, i) => i !== idx) })}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="btn outline small"
                onClick={() => setForm({ ...form, items: [...form.items, { product_id: products[0]?.id, qty: 1 }] })}
              >
                <Icon name="plus" size={14} /> Add item
              </button>
            </div>
            <div className="total">
              Order total <b>{money(formTotal)}</b>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn outline" onClick={() => setForm(null)}>
                Cancel
              </button>
              <button className="btn">Create order</button>
            </div>
          </form>
        </Modal>
      )}

      {act && (
        <Modal title={`${act.label}: ${act.o.no}?`} onClose={() => setAct(null)}>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          <p>
            {act.action === 'receive' && 'Stock will be added to the warehouse and a movement is logged.'}
            {act.action === 'confirm' &&
              'Stock will be deducted. If any item is short, the database rejects the order and nothing changes.'}
            {act.action === 'cancel' &&
              (act.o.status === 'Confirmed'
                ? 'The order is cancelled and its stock goes back to the warehouse.'
                : 'This order will be cancelled. No stock changes.')}
          </p>
          <div className="modal-actions">
            <button className="btn outline" onClick={() => setAct(null)}>
              Close
            </button>
            <button className="btn" onClick={run}>
              {act.label}
            </button>
          </div>
        </Modal>
      )}

      {invoice && (
        <Modal
          title={`${kind === 'purchase' ? 'Purchase' : 'Sales'} Invoice — ${invoice.no}`}
          onClose={() => setInvoice(null)}
          wide
        >
          <div className="invoice">
            <div className="invoice-head">
              <div>
                <strong>StockRoom Warehouse Systems</strong>
                <div className="muted">{invoice.warehouse} Warehouse</div>
              </div>
              <div className="num">
                <div>
                  <b>{invoice.no}</b>
                </div>
                <div className="muted">Date: {invoice.date}</div>
                <div>
                  Status: <span className={`badge ${tone[invoice.status]}`}>{invoice.status}</span>
                </div>
              </div>
            </div>
            <div className="invoice-party">
              <small>{c.party}</small>
              <div>
                <b>{invoice.party}</b>
              </div>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Qty</th>
                  <th className="num">Unit Price</th>
                  <th className="num">Line Total</th>
                </tr>
              </thead>
              <tbody>
                {(invoice.items || []).map((i, idx) => (
                  <tr key={idx}>
                    <td>{i.name}</td>
                    <td className="num">{i.qty}</td>
                    <td className="num">{money(i.price)}</td>
                    <td className="num">{money(i.qty * i.price)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={3} className="num">
                    Grand Total
                  </th>
                  <th className="num">{money(sum(invoice))}</th>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="modal-actions no-print">
            <button className="btn outline" onClick={() => setInvoice(null)}>
              Close
            </button>
            <button className="btn" onClick={() => window.print()}>
              <Icon name="printer" size={16} /> Print / Save PDF
            </button>
          </div>
        </Modal>
      )}
      {toast}
    </>
  )
}
