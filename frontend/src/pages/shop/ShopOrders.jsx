import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../../api'
import { useCart } from '../../shopCart.jsx'
import { ErrorBanner, Skeleton, money, useToast } from '../../ui.jsx'

export const CUSTOMER_STATUS = {
  Draft: { label: 'Awaiting confirmation', tone: 'mid' },
  Confirmed: { label: 'Confirmed', tone: 'ok' },
  Cancelled: { label: 'Cancelled', tone: 'off' },
}

export default function ShopOrders() {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const { addItem } = useCart()
  const navigate = useNavigate()
  const [toast, say] = useToast()

  const load = () => {
    setError('')
    api
      .shopOrders()
      .then(setRows)
      .catch((err) => setError(err.message))
  }
  useEffect(load, [])

  const orderAgain = (o) => {
    ;(o.items || []).forEach((it) => addItem(it.product_id, it.qty))
    say(`Added ${o.no} items to cart.`)
    navigate('/shop/cart')
  }

  return (
    <>
      <div className="greet">
        <div>
          <h2>My Orders</h2>
          <p>Track order status, print invoices, or cancel orders awaiting confirmation.</p>
        </div>
        <Link to="/shop" className="btn outline">
          Browse catalog
        </Link>
      </div>

      <ErrorBanner message={error} onRetry={load} />
      {!rows && !error ? (
        <Skeleton rows={5} />
      ) : (
        <div className="panel flush">
          <table>
            <thead>
              <tr>
                <th>Order</th>
                <th>Date</th>
                <th className="num">Units</th>
                <th className="num">Total</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {(rows || []).map((o) => {
                const st = CUSTOMER_STATUS[o.status] || { label: o.status, tone: 'off' }
                return (
                  <tr key={o.id}>
                    <td>
                      <Link to={`/shop/orders/${o.id}`} className="link">
                        <b>{o.no}</b>
                      </Link>
                      <span className="sub">{(o.items || []).map((i) => `${i.name} x${i.qty}`).join(', ')}</span>
                    </td>
                    <td>{o.order_date}</td>
                    <td className="num">{o.total_units}</td>
                    <td className="num">{money(o.total_amount)}</td>
                    <td>
                      <span className={`badge ${st.tone}`}>{st.label}</span>
                    </td>
                    <td className="num actions">
                      <Link to={`/shop/orders/${o.id}`} className="btn outline small">
                        Details
                      </Link>
                      {!!o.items?.length && (
                        <button type="button" className="btn outline small" onClick={() => orderAgain(o)}>
                          Order again
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {rows && !rows.length && (
            <div className="empty">
              You have not placed any orders yet.{' '}
              <Link to="/shop" className="link">
                Start shopping
              </Link>
              .
            </div>
          )}
        </div>
      )}
      {toast}
    </>
  )
}
