import { Fragment, useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { ErrorBanner, Pagination, Skeleton } from '../ui.jsx'

const tone = { INSERT: 'ok', UPDATE: 'mid', DELETE: 'bad' }
const PER_PAGE = 20

export default function AuditLog() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [table, setTable] = useState('')
  const [action, setAction] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState(null)

  const load = useCallback(() => {
    setError('')
    api
      .auditLog({ table, action, from, to, page, per_page: PER_PAGE })
      .then(setData)
      .catch((err) => setError(err.message))
  }, [table, action, from, to, page])

  useEffect(load, [load])

  const rows = data?.items || []
  const tables = [
    ...new Set(['Products', 'Inventory', 'PurchaseOrders', 'SalesOrders', 'Users', ...rows.map((r) => r.table)]),
  ]

  return (
    <>
      <div className="toolbar">
        <select
          aria-label="Filter by table"
          value={table}
          onChange={(e) => {
            setTable(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All tables</option>
          {tables.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select
          aria-label="Filter by action"
          value={action}
          onChange={(e) => {
            setAction(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All actions</option>
          <option>INSERT</option>
          <option>UPDATE</option>
          <option>DELETE</option>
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
                <th>User</th>
                <th>Action</th>
                <th>Table</th>
                <th>Record</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.id}>
                  <tr>
                    <td>{r.when}</td>
                    <td>{r.user}</td>
                    <td>
                      <span className={`badge ${tone[r.action]}`}>{r.action}</span>
                    </td>
                    <td>{r.table}</td>
                    <td>
                      <b>{r.record}</b>
                    </td>
                    <td className="num">
                      <button className="btn outline small" onClick={() => setOpen(open === r.id ? null : r.id)}>
                        {open === r.id ? 'Hide' : 'Details'}
                      </button>
                    </td>
                  </tr>
                  {open === r.id && (
                    <tr>
                      <td colSpan={6}>
                        <div className="diff">
                          <div>
                            <small>Before</small>
                            <pre>{JSON.stringify(r.before, null, 2) || 'null'}</pre>
                          </div>
                          <div>
                            <small>After</small>
                            <pre>{JSON.stringify(r.after, null, 2) || 'null'}</pre>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          {data && !rows.length && <div className="empty">No audit entries match.</div>}
          {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={setPage} />}
        </div>
      )}
    </>
  )
}
