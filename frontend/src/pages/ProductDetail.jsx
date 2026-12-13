import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { ErrorBanner, Skeleton, money } from '../ui.jsx'

export default function ProductDetail() {
  const { id } = useParams()
  const [p, setP] = useState(null)
  const [error, setError] = useState('')

  const load = () => {
    setError('')
    api
      .product(id)
      .then(setP)
      .catch((err) => setError(err.message))
  }
  useEffect(load, [id])

  if (error) return <ErrorBanner message={error} onRetry={load} />
  if (!p) return <Skeleton rows={5} />

  const margin = p.price > 0 ? Math.round(((p.price - p.cost) / p.price) * 100) : 0

  return (
    <>
      <div className="toolbar">
        <Link to="/products" className="btn outline small">
          ← Back to products
        </Link>
      </div>
      <div className="stats">
        <div className="stat">
          <div>
            <span>SKU</span>
            <b>{p.sku}</b>
          </div>
        </div>
        <div className="stat">
          <div>
            <span>Total on hand</span>
            <b>{p.qty}</b>
          </div>
        </div>
        <div className="stat">
          <div>
            <span>Cost / Selling</span>
            <b>
              {money(p.cost)} / {money(p.price)}
            </b>
          </div>
        </div>
        <div className="stat">
          <div>
            <span>Gross margin / Reorder</span>
            <b>
              {margin}% · min {p.reorder}
            </b>
          </div>
        </div>
      </div>

      <div className="grid-even">
        <section className="panel">
          <h2>Stock by warehouse</h2>
          {Object.entries(p.stock || {}).map(([wh, qty]) => (
            <div key={wh} className="row">
              <div>
                <b>{wh}</b>
                <span>Reorder level: {p.reorder}</span>
              </div>
              <span className={`badge ${qty <= p.reorder ? 'bad' : 'ok'}`}>{qty} units</span>
            </div>
          ))}
        </section>

        <section className="panel">
          <h2>Recent movements</h2>
          {(p.movements || []).map((m) => (
            <div key={m.id} className="row">
              <div>
                <b>{m.type}</b>
                <span>
                  {m.where} · {m.when} by {m.by}
                </span>
              </div>
              <b className={m.qty > 0 ? 'plus' : 'minus'}>
                {m.qty > 0 ? '+' : ''}
                {m.qty}
              </b>
            </div>
          ))}
          {(!p.movements || !p.movements.length) && <div className="empty">No movements recorded yet.</div>}
        </section>
      </div>
    </>
  )
}
