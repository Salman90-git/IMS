import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../App.jsx'
import Icon from '../Icon.jsx'
import { ErrorBanner, Modal, Skeleton, useToast } from '../ui.jsx'

function Badge({ qty, reorder }) {
  const kind = qty <= reorder * 0.5 ? 'bad' : qty <= reorder ? 'mid' : 'ok'
  return <span className={`badge ${kind}`}>{{ bad: 'Critical', mid: 'Low', ok: 'In stock' }[kind]}</span>
}
const blank = { sku: '', name: '', category: '', cost: '', price: '', reorder: 20 }

export default function Products() {
  const { user } = useAuth()
  const canEdit = ['admin', 'manager'].includes(user.role)
  const [rows, setRows] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [form, setForm] = useState(null)
  const [error, setError] = useState('')
  const [toast, say] = useToast()

  const load = () => {
    setLoadError('')
    api
      .products()
      .then(setRows)
      .catch((err) => setLoadError(err.message))
  }
  useEffect(load, [])

  const cats = useMemo(() => [...new Set((rows || []).map((r) => r.category))], [rows])
  const shown = (rows || []).filter(
    (r) => (!cat || r.category === cat) && (r.name + r.sku).toLowerCase().includes(q.toLowerCase()),
  )
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  const save = async (e) => {
    e.preventDefault()
    setError('')
    if (+form.price < +form.cost) return setError('Selling price is below cost. Check the numbers.')
    try {
      await api.saveProduct(form)
      say(form.id ? 'Product updated.' : 'Product added.')
      setForm(null)
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <>
      <div className="toolbar">
        <input
          placeholder="Search by name or SKU"
          aria-label="Search products"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select aria-label="Filter by category" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>
          {cats.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        {canEdit && (
          <button
            className="btn"
            onClick={() => {
              setError('')
              setForm(blank)
            }}
          >
            <Icon name="plus" size={16} /> Add product
          </button>
        )}
      </div>

      <ErrorBanner message={loadError} onRetry={load} />
      {!rows && !loadError ? (
        <Skeleton rows={6} />
      ) : (
        <div className="panel flush">
          <table>
            <thead>
              <tr>
                <th>SKU</th>
                <th>Product</th>
                <th>Category</th>
                <th className="num">On hand</th>
                <th className="num">Price (PKR)</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td>{r.sku}</td>
                  <td>
                    <Link to={`/products/${r.id}`} className="link">
                      <b>{r.name}</b>
                    </Link>
                  </td>
                  <td>{r.category}</td>
                  <td className="num">
                    <b>{r.qty}</b>
                    <span className="sub">
                      {Object.entries(r.stock || {})
                        .map(([w, n]) => `${w[0]} ${n}`)
                        .join(' · ')}
                    </span>
                  </td>
                  <td className="num">{Number(r.price || 0).toLocaleString('en-PK')}</td>
                  <td>
                    <Badge qty={r.qty} reorder={r.reorder} />
                  </td>
                  <td className="num actions">
                    <Link to={`/products/${r.id}`} className="btn outline small">
                      Details
                    </Link>
                    {canEdit && (
                      <button
                        className="btn outline small"
                        onClick={() => {
                          setError('')
                          setForm(r)
                        }}
                      >
                        Edit
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows && !shown.length && (
            <div className="empty">No products match. Clear the search or pick another category.</div>
          )}
        </div>
      )}

      {form && (
        <Modal title={form.id ? 'Edit product' : 'Add product'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="form">
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <div className="two">
              <label>
                SKU
                <input value={form.sku} onChange={set('sku')} required />
              </label>
              <label>
                Category
                <input list="category-options" value={form.category} onChange={set('category')} required />
                <datalist id="category-options">
                  {cats.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>
            </div>
            <label>
              Product name
              <input value={form.name} onChange={set('name')} required />
            </label>
            <div className="two">
              <label>
                Cost price (PKR)
                <input type="number" min="0" value={form.cost} onChange={set('cost')} required />
              </label>
              <label>
                Selling price (PKR)
                <input type="number" min="0" value={form.price} onChange={set('price')} required />
              </label>
            </div>
            <label>
              Reorder level
              <input type="number" min="0" value={form.reorder} onChange={set('reorder')} required />
            </label>
            <div className="modal-actions">
              <button type="button" className="btn outline" onClick={() => setForm(null)}>
                Cancel
              </button>
              <button className="btn">{form.id ? 'Save changes' : 'Add product'}</button>
            </div>
          </form>
        </Modal>
      )}
      {toast}
    </>
  )
}
