import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../api'
import Icon from '../../Icon.jsx'
import { useCart } from '../../shopCart.jsx'
import { ErrorBanner, Modal, Skeleton, money } from '../../ui.jsx'

export default function ShopCart() {
  const { items, updateQty, removeItem, clearCart } = useCart()
  const [catalog, setCatalog] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [placed, setPlaced] = useState(null)

  const loadCatalog = () => {
    setLoadError('')
    api
      .shopProducts({ page: 1, per_page: 48 })
      .then((res) => setCatalog(res.items || []))
      .catch((err) => setLoadError(err.message))
  }
  useEffect(loadCatalog, [])

  if (placed) {
    return (
      <div className="panel" style={{ maxWidth: 560, margin: '2rem auto' }}>
        <div className="chip green" style={{ marginBottom: '1rem' }}>
          <Icon name="check" size={22} />
        </div>
        <h2>Order placed!</h2>
        <p className="muted">
          Order <b>{placed.no}</b> is now <b>Awaiting confirmation</b>. Our warehouse team will review and confirm it
          shortly.
        </p>
        <div className="total" style={{ margin: '1rem 0' }}>
          <span>Confirmed server total</span>
          <b>{money(placed.total_amount)}</b>
        </div>
        <div className="modal-actions" style={{ justifyContent: 'flex-start' }}>
          <Link to={`/shop/orders/${placed.id}`} className="btn">
            View order details
          </Link>
          <Link to="/shop" className="btn outline">
            Continue shopping
          </Link>
        </div>
      </div>
    )
  }

  if (loadError) return <ErrorBanner message={loadError} onRetry={loadCatalog} />
  if (!catalog) return <Skeleton rows={4} />

  const byId = Object.fromEntries(catalog.map((p) => [p.id, p]))
  const lines = items.map((it) => ({ ...it, product: byId[it.product_id] })).filter((l) => l.product)

  const estimatedTotal = lines.reduce((a, l) => a + l.qty * Number(l.product.selling_price || 0), 0)

  const placeOrder = async () => {
    setError('')
    setBusy(true)
    try {
      // Never send prices from client; server computes unit_price and totals in MySQL
      const payload = lines.map((l) => ({ product_id: l.product_id, qty: l.qty }))
      const order = await api.shopPlaceOrder(payload)
      clearCart()
      setConfirmOpen(false)
      setPlaced(order)
    } catch (err) {
      setError(err.message)
      setConfirmOpen(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="greet">
        <div>
          <h2>Shopping Cart</h2>
          <p>Prices are fetched fresh from the catalog; final order totals are calculated on the server.</p>
        </div>
        <Link to="/shop" className="btn outline">
          Continue shopping
        </Link>
      </div>

      {error && (
        <div className="error banner" role="alert">
          {error}
        </div>
      )}

      {!lines.length ? (
        <div className="panel empty big">
          Your cart is empty.{' '}
          <Link to="/shop" className="link">
            Browse the catalog
          </Link>{' '}
          to add items.
        </div>
      ) : (
        <div className="grid-main">
          <div className="panel flush">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num">Unit Price</th>
                  <th>Qty</th>
                  <th className="num">Subtotal</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.product_id}>
                    <td>
                      <b>{l.product.name}</b>
                      <span className="sub">
                        {l.product.sku} · {l.product.availability} ({l.product.stock_display})
                      </span>
                    </td>
                    <td className="num">{money(l.product.selling_price)}</td>
                    <td style={{ width: 110 }}>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        value={l.qty}
                        aria-label={`Quantity for ${l.product.name}`}
                        onChange={(e) => updateQty(l.product_id, e.target.value)}
                      />
                    </td>
                    <td className="num">{money(l.qty * l.product.selling_price)}</td>
                    <td className="num">
                      <button type="button" className="btn outline small" onClick={() => removeItem(l.product_id)}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <aside className="panel">
            <h2>Order Summary</h2>
            <div className="row">
              <span>Items</span>
              <b>{lines.reduce((a, l) => a + l.qty, 0)} units</b>
            </div>
            <div className="row">
              <span>Estimated total</span>
              <b>{money(estimatedTotal)}</b>
            </div>
            <p className="muted" style={{ fontSize: '0.84rem', marginTop: '0.75rem' }}>
              Stock is checked when you place your order and deducted once warehouse staff confirm it.
            </p>
            <button
              type="button"
              className="btn wide"
              style={{ marginTop: '0.75rem' }}
              onClick={() => setConfirmOpen(true)}
            >
              Place order
            </button>
          </aside>
        </div>
      )}

      {confirmOpen && (
        <Modal title="Confirm your order?" onClose={() => setConfirmOpen(false)}>
          <p>
            You are about to submit {lines.length} product line{lines.length > 1 ? 's' : ''} (estimated{' '}
            <b>{money(estimatedTotal)}</b>). Your order will be placed as <b>Awaiting confirmation</b>.
          </p>
          <div className="modal-actions">
            <button type="button" className="btn outline" onClick={() => setConfirmOpen(false)} disabled={busy}>
              Back to cart
            </button>
            <button type="button" className="btn" onClick={placeOrder} disabled={busy}>
              {busy ? 'Placing order...' : 'Confirm & place order'}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
