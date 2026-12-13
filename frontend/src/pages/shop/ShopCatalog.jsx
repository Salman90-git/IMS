import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../api'
import Icon from '../../Icon.jsx'
import { useCart } from '../../shopCart.jsx'
import { ErrorBanner, Pagination, Skeleton, money, useToast } from '../../ui.jsx'

const BADGE_TONE = {
  'In stock': 'ok',
  'Low stock': 'mid',
  'Out of stock': 'bad',
}
const PER_PAGE = 12

export default function ShopCatalog() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { addItem } = useCart()
  const [data, setData] = useState(null)
  const [categories, setCategories] = useState([])
  const [q, setQ] = useState(() => searchParams.get('q') || '')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(1)
  const [qtys, setQtys] = useState({})
  const [error, setError] = useState('')
  const [toast, say] = useToast()

  useEffect(() => {
    const urlQ = searchParams.get('q') || ''
    setQ(urlQ)
    setPage(1)
  }, [searchParams])

  useEffect(() => {
    api
      .shopCategories()
      .then(setCategories)
      .catch(() => {})
  }, [])

  const load = useCallback(() => {
    setError('')
    api
      .shopProducts({ q, category, page, per_page: PER_PAGE })
      .then(setData)
      .catch((err) => setError(err.message))
  }, [q, category, page])

  useEffect(load, [load])

  const getQty = (id) => qtys[id] ?? 1
  const setQty = (id, val) => setQtys((prev) => ({ ...prev, [id]: Math.max(1, Math.min(100, +val || 1)) }))

  const onAdd = (p) => {
    const qVal = getQty(p.id)
    addItem(p.id, qVal)
    say(`Added ${qVal} × ${p.name} to cart.`)
  }

  const items = data?.items || []

  return (
    <>
      <div className="greet">
        <div>
          <h2>Product Catalog</h2>
          <p>Browse live stock availability and place orders for fulfillment.</p>
        </div>
      </div>

      <div className="toolbar">
        <input
          placeholder="Search products by name or SKU"
          aria-label="Filter catalog products"
          value={q}
          onChange={(e) => {
            const val = e.target.value
            setQ(val)
            setPage(1)
            if (searchParams.has('q')) setSearchParams(val ? { q: val } : {})
          }}
        />
        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <ErrorBanner message={error} onRetry={load} />
      {!data && !error ? (
        <Skeleton rows={6} />
      ) : (
        <>
          {items.length ? (
            <div className="shop-grid">
              {items.map((p) => (
                <article key={p.id} className="panel product-card">
                  <div className="product-card-top">
                    <span className="badge">{p.category}</span>
                    <span className={`badge ${BADGE_TONE[p.availability] || 'off'}`}>
                      {p.availability} ({p.stock_display})
                    </span>
                  </div>
                  <h3>{p.name}</h3>
                  <div className="muted" style={{ fontSize: '0.82rem' }}>
                    {p.sku}
                  </div>
                  <div className="product-price">{money(p.selling_price)}</div>
                  <div className="product-actions">
                    <div className="stepper" aria-label={`Quantity for ${p.name}`}>
                      <button
                        type="button"
                        className="btn outline small"
                        disabled={!p.in_stock || getQty(p.id) <= 1}
                        onClick={() => setQty(p.id, getQty(p.id) - 1)}
                        aria-label={`Decrease ${p.name} quantity`}
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        disabled={!p.in_stock}
                        value={getQty(p.id)}
                        onChange={(e) => setQty(p.id, e.target.value)}
                        aria-label={`${p.name} quantity`}
                      />
                      <button
                        type="button"
                        className="btn outline small"
                        disabled={!p.in_stock || getQty(p.id) >= 100}
                        onClick={() => setQty(p.id, getQty(p.id) + 1)}
                        aria-label={`Increase ${p.name} quantity`}
                      >
                        +
                      </button>
                    </div>
                    <button type="button" className="btn small" disabled={!p.in_stock} onClick={() => onAdd(p)}>
                      <Icon name="plus" size={14} /> {p.in_stock ? 'Add to cart' : 'Unavailable'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="panel empty">No products match your search or category filter.</div>
          )}
          {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={setPage} />}
        </>
      )}
      {toast}
    </>
  )
}
