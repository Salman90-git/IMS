import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { ErrorBanner, Pagination, Skeleton } from '../ui.jsx'

const TYPES = ['PO receipt', 'Sale', 'Sale cancelled', 'Transfer out', 'Transfer in', 'Adjustment']
const PER_PAGE = 15

export default function Movements() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [type, setType] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)

  const load = useCallback(() => {
    setError('')
    api
      .movements({ q, type, from, to, page, per_page: PER_PAGE })
      .then(setData)
      .catch((err) => setError(err.message))
  }, [q, type, from, to, page])

  useEffect(load, [load])

  const rows = data?.items || []

  return (
    <>
      <div className="toolbar">
        <input
          placeholder="Search by product, SKU or warehouse"
          aria-label="Search movements"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setPage(1)
          }}
        />
        <select
          aria-label="Filter movement type"
          value={type}
          onChange={(e) => {
            setType(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All movement types</option>
          {TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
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
      </div>

      <ErrorBanner message={error} onRetry={load} />
      {!data && !error ? (
        <Skeleton rows={6} />
      ) : (
        <div className="panel flush">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Product</th>
                <th>Type</th>
                <th>Warehouse</th>
                <th className="num">Change</th>
                <th>By</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.when}</td>
                  <td>
                    <b>{r.product}</b>
                    {r.reason && <span className="sub">{r.reason}</span>}
                  </td>
                  <td>
                    <span className="badge">{r.type}</span>
                  </td>
                  <td>{r.where}</td>
                  <td className={`num ${r.qty > 0 ? 'plus' : 'minus'}`}>
                    <b>
                      {r.qty > 0 ? '+' : ''}
                      {r.qty}
                    </b>
                  </td>
                  <td>{r.by}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && !rows.length && <div className="empty">No movements match.</div>}
          {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={setPage} />}
        </div>
      )}
    </>
  )
}
