import { useEffect, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../api'
import Icon from '../Icon.jsx'
import { ErrorBanner, Skeleton, downloadCSV, downloadExcel, money } from '../ui.jsx'

export default function Reports() {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')

  const load = () => {
    setError('')
    api
      .reports()
      .then(setD)
      .catch((err) => setError(err.message))
  }
  useEffect(load, [])

  if (error) return <ErrorBanner message={error} onRetry={load} />
  if (!d) return <Skeleton rows={6} />

  const stockValue = (d.valuation || []).reduce((a, v) => a + Number(v.value || 0), 0)
  const revenue = (d.top || []).reduce((a, t) => a + Number(t.revenue || 0), 0)
  const valuationRows = (d.valuation || []).map((v) => ({ Category: v.category, 'Stock value (PKR)': v.value }))
  const topRows = (d.top || []).map((t) => ({ Product: t.name, 'Units sold': t.units, 'Revenue (PKR)': t.revenue }))

  return (
    <>
      <div className="toolbar no-print">
        <div className="spacer" />
        <button className="btn outline" onClick={() => downloadCSV('stock-valuation.csv', valuationRows)}>
          <Icon name="inbound" size={16} /> Valuation CSV
        </button>
        <button className="btn outline" onClick={() => downloadCSV('top-selling.csv', topRows)}>
          <Icon name="inbound" size={16} /> Top selling CSV
        </button>
        <button
          className="btn outline"
          onClick={() => downloadExcel('stock-valuation.xls', 'Stock Valuation', valuationRows)}
        >
          <Icon name="inbound" size={16} /> Excel (.xls)
        </button>
        <button className="btn" onClick={() => window.print()}>
          <Icon name="printer" size={16} /> Print / PDF
        </button>
      </div>

      <div className="stats">
        <div className="stat">
          <div className="chip green">
            <Icon name="money" size={20} />
          </div>
          <div>
            <span>Stock value at cost</span>
            <b>{money(stockValue)}</b>
          </div>
        </div>
        <div className="stat">
          <div className="chip blue">
            <Icon name="chart" size={20} />
          </div>
          <div>
            <span>Revenue from top {d.top.length} products</span>
            <b>{money(revenue)}</b>
          </div>
        </div>
      </div>

      <div className="grid-even" style={{ marginBottom: '1rem' }}>
        <section className="panel">
          <h2>Stock value by category</h2>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={d.valuation}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="category" tickLine={false} axisLine={false} />
              <YAxis tickFormatter={(v) => v / 1000 + 'k'} tickLine={false} axisLine={false} />
              <Tooltip formatter={(v) => money(v)} />
              <Bar dataKey="value" fill="#2563eb" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </section>

        <section className="panel">
          <h2>Top selling products (units)</h2>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={d.top} layout="vertical" margin={{ left: 30 }}>
              <CartesianGrid stroke="var(--line)" horizontal={false} />
              <XAxis type="number" tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey="name" width={115} tickLine={false} axisLine={false} />
              <Tooltip />
              <Bar dataKey="units" fill="#0ea5e9" radius={[0, 4, 4, 0]} barSize={20} />
            </BarChart>
          </ResponsiveContainer>
        </section>
      </div>

      <div className="grid-even" style={{ marginBottom: '1rem' }}>
        <section className="panel">
          <h2>Monthly sales trend</h2>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={d.sales}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="month" tickLine={false} axisLine={false} />
              <YAxis tickFormatter={(v) => v / 1000 + 'k'} tickLine={false} axisLine={false} />
              <Tooltip formatter={(v) => money(v)} />
              <Area dataKey="total" stroke="#15803d" strokeWidth={2.5} fill="#15803d" fillOpacity={0.14} />
            </AreaChart>
          </ResponsiveContainer>
        </section>

        <section className="panel flush">
          <div style={{ padding: '1.25rem 1.25rem 0' }}>
            <h2>Supplier performance</h2>
          </div>
          <table>
            <thead>
              <tr>
                <th>Supplier</th>
                <th className="num">Orders</th>
                <th className="num">Received</th>
                <th className="num">Spend</th>
              </tr>
            </thead>
            <tbody>
              {(d.suppliers || []).map((s) => (
                <tr key={s.name}>
                  <td>
                    <b>{s.name}</b>
                  </td>
                  <td className="num">{s.total_orders}</td>
                  <td className="num">{s.received_orders}</td>
                  <td className="num">{money(s.total_spend)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {!!d.analytics?.warehouse_ranks?.length && (
        <section className="panel flush">
          <div style={{ padding: '1.25rem 1.25rem 0' }}>
            <h2>Top products by warehouse (Window Rank)</h2>
          </div>
          <table>
            <thead>
              <tr>
                <th>Warehouse</th>
                <th>Rank</th>
                <th>Product</th>
                <th className="num">Qty</th>
                <th className="num">Value</th>
              </tr>
            </thead>
            <tbody>
              {d.analytics.warehouse_ranks.map((r, idx) => (
                <tr key={idx}>
                  <td>{r.warehouse_name}</td>
                  <td>#{r.value_rank}</td>
                  <td>
                    <b>{r.product_name}</b>
                  </td>
                  <td className="num">{r.quantity_on_hand}</td>
                  <td className="num">{money(r.stock_value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  )
}
