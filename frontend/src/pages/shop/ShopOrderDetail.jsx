import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../api'
import Icon from '../../Icon.jsx'
import { useCart } from '../../shopCart.jsx'
import { ErrorBanner, Modal, Skeleton, money, useToast } from '../../ui.jsx'
import { CUSTOMER_STATUS } from './ShopOrders.jsx'

export default function ShopOrderDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { addItem } = useCart()
  const [order, setOrder] = useState(null)
  const [error, setError] = useState('')
  const [cancelOpen, setCancelOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [toast, say] = useToast()

  const load = () => {
    setError('')
    api
      .shopOrder(id)
      .then(setOrder)
      .catch((err) => setError(err.message))
  }
  useEffect(load, [id])

  const cancel = async () => {
    setBusy(true)
    setError('')
    try {
      await api.shopCancelOrder(order.id)
      setCancelOpen(false)
      say(`Order ${order.no} cancelled.`)
      load()
    } catch (err) {
      setError(err.message)
      setCancelOpen(false)
    } finally {
      setBusy(false)
    }
  }

  const orderAgain = () => {
    ;(order.items || []).forEach((it) => addItem(it.product_id, it.qty))
    navigate('/shop/cart')
  }

  if (error && !order) return <ErrorBanner message={error} onRetry={load} />
  if (!order) return <Skeleton rows={5} />

  const st = CUSTOMER_STATUS[order.status] || { label: order.status, tone: 'off' }
  const isDraft = order.status === 'Draft'
  const isConfirmed = order.status === 'Confirmed'
  const isCancelled = order.status === 'Cancelled'

  return (
    <>
      <div className="toolbar no-print">
        <Link to="/shop/orders" className="btn outline small">
          ← Back to my orders
        </Link>
        <div className="spacer" />
        {!!order.items?.length && (
          <button type="button" className="btn outline small" onClick={orderAgain}>
            Order again
          </button>
        )}
        <button type="button" className="btn outline small" onClick={() => window.print()}>
          <Icon name="printer" size={14} /> Print / PDF Invoice
        </button>
        {isDraft && (
          <button type="button" className="btn small" onClick={() => setCancelOpen(true)}>
            Cancel order
          </button>
        )}
      </div>

      {error && (
        <div className="error banner" role="alert">
          {error}
        </div>
      )}

      <div className="panel no-print" style={{ marginBottom: '1rem' }}>
        <h2>Order Status</h2>
        <div className="tracker" aria-label="Order progress">
          <div className="step done">
            <span className="dot">
              <Icon name="check" size={14} />
            </span>
            <div>
              <b>Placed</b>
              <small>{order.order_date}</small>
            </div>
          </div>
          <div className={`step ${isDraft ? 'current' : 'done'}`}>
            <span className="dot">{isDraft ? '2' : <Icon name="check" size={14} />}</span>
            <div>
              <b>Awaiting confirmation</b>
              <small>Warehouse review</small>
            </div>
          </div>
          <div className={`step ${isConfirmed ? 'done' : isCancelled ? 'cancelled' : ''}`}>
            <span className="dot">{isConfirmed ? <Icon name="check" size={14} /> : isCancelled ? '✕' : '3'}</span>
            <div>
              <b>{isCancelled ? 'Cancelled' : 'Confirmed'}</b>
              <small>
                {isConfirmed ? order.confirmed_at || 'Stock allocated' : isCancelled ? 'Order closed' : 'Pending'}
              </small>
            </div>
          </div>
        </div>
      </div>

      <div className="panel invoice">
        <div className="invoice-head">
          <div>
            <strong>StockRoom Customer Invoice</strong>
            <div className="muted">Order #{order.no}</div>
          </div>
          <div className="num">
            <div>Date: {order.order_date}</div>
            <div>
              Status: <span className={`badge ${st.tone}`}>{st.label}</span>
            </div>
          </div>
        </div>

        {order.customer && (
          <div className="invoice-party">
            <small>Billed / Delivered To</small>
            <div>
              <b>{order.customer.full_name}</b>
            </div>
            <div className="muted">
              {[order.customer.email, order.customer.phone, order.customer.address].filter(Boolean).join(' · ')}
            </div>
          </div>
        )}

        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th>SKU</th>
              <th className="num">Qty</th>
              <th className="num">Unit Price</th>
              <th className="num">Line Total</th>
            </tr>
          </thead>
          <tbody>
            {(order.items || []).map((it) => (
              <tr key={it.product_id}>
                <td>
                  <b>{it.name}</b>
                </td>
                <td>{it.sku}</td>
                <td className="num">{it.qty}</td>
                <td className="num">{money(it.price)}</td>
                <td className="num">{money(it.line_total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={4} className="num">
                Grand Total
              </th>
              <th className="num">{money(order.total_amount)}</th>
            </tr>
          </tfoot>
        </table>
      </div>

      {cancelOpen && (
        <Modal title={`Cancel order ${order.no}?`} onClose={() => setCancelOpen(false)}>
          <p>This order is still awaiting confirmation and has not been fulfilled. Cancelling it cannot be undone.</p>
          <div className="modal-actions">
            <button type="button" className="btn outline" onClick={() => setCancelOpen(false)} disabled={busy}>
              Keep order
            </button>
            <button type="button" className="btn" onClick={cancel} disabled={busy}>
              {busy ? 'Cancelling...' : 'Cancel order'}
            </button>
          </div>
        </Modal>
      )}
      {toast}
    </>
  )
}
