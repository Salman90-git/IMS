import { useEffect, useState } from 'react'
import { api } from '../api'
import { ErrorBanner, Skeleton, useToast } from '../ui.jsx'

export default function Alerts() {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [toast, say] = useToast()

  const load = () => {
    setError('')
    api
      .alerts()
      .then(setRows)
      .catch((err) => setError(err.message))
  }
  useEffect(load, [])

  const resolve = async (id) => {
    setError('')
    try {
      await api.resolveAlert(id)
      setRows((prev) => prev.filter((r) => r.id !== id))
      say('Alert marked resolved.')
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div>
      <ErrorBanner message={error} onRetry={load} />
      {!rows && !error ? (
        <Skeleton rows={4} />
      ) : (
        <div className="panel flush">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Warehouse</th>
                <th className="num">On hand</th>
                <th className="num">Reorder level</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {(rows || []).map((r) => (
                <tr key={r.id}>
                  <td>
                    <b>{r.product}</b>
                  </td>
                  <td>{r.warehouse}</td>
                  <td className="num">{r.qty}</td>
                  <td className="num">{r.reorder}</td>
                  <td className="num">
                    <button className="btn small" onClick={() => resolve(r.id)}>
                      Mark resolved
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows && !rows.length && <div className="empty">All stock is above reorder levels.</div>}
        </div>
      )}
      {toast}
    </div>
  )
}
