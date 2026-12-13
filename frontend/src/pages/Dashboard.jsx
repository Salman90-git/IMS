import { useEffect, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../App.jsx'
import Icon from '../Icon.jsx'
import { ErrorBanner, Skeleton } from '../ui.jsx'

const OPS = ['admin', 'manager', 'warehouse_staff']
const QUICK = [
  ['/purchase-orders', 'New purchase order', 'inbound', ['admin', 'manager']],
  ['/sales-orders', 'Record a sale', 'outbound', OPS],
  ['/transfers', 'Transfer stock', 'swap', OPS],
  ['/adjustments', 'Adjust stock', 'edit', OPS],
  ['/sales-orders', 'View sales orders', 'outbound', ['viewer']],
  ['/reports', 'View reports', 'chart', ['viewer']],
  ['/products', 'Browse products', 'box', ['viewer']],
]
const fmt = (n) => Number(n || 0).toLocaleString('en-PK')

export default function Dashboard() {
  const { user } = useAuth()
  const [d, setD] = useState(null)
  const [error, setError] = useState('')

  const load = () => {
    setError('')
    api
      .dashboard()
      .then(setD)
      .catch((err) => setError(err.message))
  }
  useEffect(load, [])

  if (error) return <ErrorBanner message={error} onRetry={load} />
  if (!d) return <Skeleton rows={6} />

  const s = d.summary
  const cards = [
    { label: 'Products', value: fmt(s.products), icon: 'box', tone: 'blue' },
    { label: 'Stock value (PKR)', value: fmt(s.stock_value), icon: 'money', tone: 'green' },
    { label: 'Below reorder level', value: s.low_stock, icon: 'bell', tone: 'amber' },
    { label: 'Open orders', value: s.pending_orders, icon: 'inbound', tone: 'violet' },
  ]
  const h = new Date().getHours()
  const greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
  const quick = QUICK.filter((q) => q[3].includes(user.role))

  return (
    <>
      <div className="greet">
        <div>
          <h2>
            {greet}, {(user.full_name || user.username).split(' ')[0]}
          </h2>
          <p>{s.low_stock ? `${s.low_stock} stock alerts need attention.` : 'All stock levels look healthy.'}</p>
        </div>
        <div className="quick">
          {quick.map(([to, label, icon]) => (
            <Link key={label} to={to} className="btn outline">
              <Icon name={icon} size={16} />
              {label}
            </Link>
          ))}
        </div>
      </div>

      <div className="stats">
        {cards.map((c) => (
          <div key={c.label} className="stat">
            <div className={`chip ${c.tone}`}>
              <Icon name={c.icon} size={20} />
            </div>
            <div>
              <span>{c.label}</span>
              <b>{c.value}</b>
            </div>
          </div>
        ))}
      </div>

      <div className="grid-main">
        <section className="panel">
          <h2>Sales by month</h2>
          <ResponsiveContainer width="100%" height={280}>
            <AreaChart data={d.sales}>
              <defs>
                <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563eb" stopOpacity={0.25} />
                  <stop offset="100%" stopColor="#2563eb" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="month" tickLine={false} axisLine={false} />
              <YAxis tickFormatter={(v) => v / 1000 + 'k'} tickLine={false} axisLine={false} />
              <Tooltip formatter={(v) => 'PKR ' + fmt(v)} />
              <Area dataKey="total" stroke="#2563eb" strokeWidth={2.5} fill="url(#g)" />
            </AreaChart>
          </ResponsiveContainer>
        </section>

        <section className="panel">
          <h2>Needs reordering</h2>
          {d.reorder.map((r) => (
            <div key={r.id} className="row">
              <div>
                <b>{r.product}</b>
                <span>{r.warehouse}</span>
              </div>
              <span className="badge bad">
                {r.qty} / {r.reorder}
              </span>
            </div>
          ))}
          {!d.reorder.length && <div className="empty">Nothing to reorder.</div>}
        </section>
      </div>

      <div className="grid-even">
        <section className="panel">
          <h2>Units per warehouse</h2>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={d.warehouses} layout="vertical" margin={{ left: 20 }}>
              <CartesianGrid stroke="var(--line)" horizontal={false} />
              <XAxis type="number" tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={95} />
              <Tooltip />
              <Bar dataKey="units" fill="#2563eb" radius={[0, 4, 4, 0]} barSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </section>

        <section className="panel">
          <h2>Recent stock movements</h2>
          {d.movements.map((m) => (
            <div key={m.id} className="row">
              <div>
                <b>{m.product}</b>
                <span>
                  {m.type} at {m.where}, {m.when}
                </span>
              </div>
              <b className={m.qty > 0 ? 'plus' : 'minus'}>
                {m.qty > 0 ? '+' : ''}
                {m.qty}
              </b>
            </div>
          ))}
          {!d.movements.length && <div className="empty">No recent movements.</div>}
        </section>
      </div>
    </>
  )
}
