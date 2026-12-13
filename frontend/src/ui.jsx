import { useEffect, useState } from 'react'

export function Modal({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div
        className={`modal ${wide ? 'wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  )
}

export function useToast() {
  const [t, setT] = useState('')
  const say = (m) => {
    setT(m)
    setTimeout(() => setT(''), 2800)
  }
  return [
    t ? (
      <div className="toast" role="status">
        {t}
      </div>
    ) : null,
    say,
  ]
}

export function ErrorBanner({ message, onRetry }) {
  if (!message) return null
  return (
    <div className="error banner" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="btn outline small" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  )
}

export function Skeleton({ rows = 5 }) {
  return (
    <div className="panel" aria-busy="true" aria-label="Loading content">
      <div className="skeleton-list">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="skeleton-line" style={{ width: `${92 - (i % 3) * 12}%` }} />
        ))}
      </div>
    </div>
  )
}

export function Pagination({ page, perPage, total, onPage }) {
  const totalPages = Math.max(1, Math.ceil((total || 0) / perPage))
  if (total <= perPage) return null
  return (
    <div className="pagination">
      <span className="muted">
        Page {page} of {totalPages} ({total} records)
      </span>
      <div className="actions">
        <button type="button" className="btn outline small" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <button
          type="button"
          className="btn outline small"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  )
}

export const money = (n) => 'PKR ' + Number(n || 0).toLocaleString('en-PK')

export function downloadCSV(name, rows) {
  if (!rows || !rows.length) return
  const cols = Object.keys(rows[0])
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
  a.download = name
  a.click()
}

export function downloadExcel(name, sheetName, rows) {
  if (!rows || !rows.length) return
  const cols = Object.keys(rows[0])
  const esc = (v) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
  const header = `<tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>`
  const body = rows.map((r) => `<tr>${cols.map((c) => `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('')
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(sheetName)}</title></head><body><table>${header}${body}</table></body></html>`
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([html], { type: 'application/vnd.ms-excel' }))
  a.download = name.endsWith('.xls') ? name : `${name}.xls`
  a.click()
}
