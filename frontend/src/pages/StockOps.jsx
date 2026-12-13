import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../App.jsx'
import { ErrorBanner, Skeleton, useToast } from '../ui.jsx'

const REASONS = ['Damaged', 'Lost or stolen', 'Count correction', 'Found extra stock', 'Expired']

export default function StockOps({ mode }) {
  const isT = mode === 'transfer'
  const { user } = useAuth()
  const isStaff = user.role === 'warehouse_staff'
  const [products, setProducts] = useState([])
  const [whs, setWhs] = useState([])
  const [recent, setRecent] = useState([])
  const [f, setF] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [toast, say] = useToast()

  const loadRecent = () =>
    api
      .movements()
      .then((m) =>
        setRecent(
          (Array.isArray(m) ? m : m.items || [])
            .filter((x) => (isT ? x.type.startsWith('Transfer') : x.type === 'Adjustment'))
            .slice(0, 6),
        ),
      )
      .catch(() => {})

  const load = () => {
    setF(null)
    setError('')
    setLoadError('')
    Promise.all([api.products(), api.warehouseNames()])
      .then(([p, w]) => {
        setProducts(p)
        setWhs(w)
        if (!p.length || !w.length) {
          setLoadError('Need at least one active product and warehouse before performing stock operations.')
          return
        }
        const defaultFrom = isStaff && user.warehouse ? user.warehouse : w[0]
        const defaultTo = w.find((x) => x !== defaultFrom) || w[0]
        setF(
          isT
            ? { product_id: p[0].id, from: defaultFrom, to: defaultTo, qty: 1 }
            : { product_id: p[0].id, warehouse: defaultFrom, change: '', reason: REASONS[0] },
        )
      })
      .catch((err) => setLoadError(err.message))
    loadRecent()
  }

  useEffect(load, [mode])

  if (loadError) return <ErrorBanner message={loadError} onRetry={load} />
  if (!f) return <Skeleton rows={5} />

  const p = products.find((x) => x.id === +f.product_id)
  const have = p ? (p.stock?.[isT ? f.from : f.warehouse] ?? 0) : 0
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const sourceWhs = isStaff && user.warehouse ? [user.warehouse] : whs

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await (isT ? api.transfer(f) : api.adjust(f))
      say(isT ? 'Transfer completed.' : 'Adjustment saved.')
      api
        .products()
        .then(setProducts)
        .catch(() => {})
      loadRecent()
      setF({ ...f, qty: 1, change: '' })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid-main">
      <form className="panel form" onSubmit={submit}>
        <h2>{isT ? 'Move stock between warehouses' : 'Correct stock after damage, loss or a count'}</h2>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <label>
          Product
          <select value={f.product_id} onChange={set('product_id')}>
            {products.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({x.sku})
              </option>
            ))}
          </select>
        </label>
        {isT ? (
          <div className="two">
            <label>
              From
              <select value={f.from} disabled={isStaff} onChange={set('from')}>
                {sourceWhs.map((w) => (
                  <option key={w}>{w}</option>
                ))}
              </select>
            </label>
            <label>
              To
              <select value={f.to} onChange={set('to')}>
                {whs.map((w) => (
                  <option key={w}>{w}</option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <label>
            Warehouse
            <select value={f.warehouse} disabled={isStaff} onChange={set('warehouse')}>
              {sourceWhs.map((w) => (
                <option key={w}>{w}</option>
              ))}
            </select>
          </label>
        )}
        <div className="hint">
          Available at {isT ? f.from : f.warehouse}: <b>{have}</b> units
        </div>
        {isT ? (
          <label>
            Quantity
            <input type="number" min="1" value={f.qty} onChange={set('qty')} required />
          </label>
        ) : (
          <div className="two">
            <label>
              Change (use minus to remove)
              <input type="number" value={f.change} onChange={set('change')} placeholder="-5 or 12" required />
            </label>
            <label>
              Reason
              <select value={f.reason} onChange={set('reason')}>
                {REASONS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
          </div>
        )}
        <div className="modal-actions">
          <button className="btn" disabled={busy}>
            {busy ? 'Saving...' : isT ? 'Transfer stock' : 'Save adjustment'}
          </button>
        </div>
      </form>

      <section className="panel">
        <h2>{isT ? 'Recent transfers' : 'Recent adjustments'}</h2>
        {recent.map((m) => (
          <div key={m.id} className="row">
            <div>
              <b>{m.product}</b>
              <span>
                {m.type} at {m.where}, {m.when} by {m.by}
              </span>
            </div>
            <b className={m.qty > 0 ? 'plus' : 'minus'}>
              {m.qty > 0 ? '+' : ''}
              {m.qty}
            </b>
          </div>
        ))}
        {!recent.length && <div className="empty">Nothing yet.</div>}
      </section>
      {toast}
    </div>
  )
}
