import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../App.jsx'
import Icon from '../Icon.jsx'
import { ErrorBanner, Modal, Skeleton, money, useToast } from '../ui.jsx'

const blank = { name: '', contact_person: '', email: '', phone: '', address: '', active: true }

export default function Suppliers() {
  const { user } = useAuth()
  const canEdit = ['admin', 'manager'].includes(user.role)
  const [rows, setRows] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [q, setQ] = useState('')
  const [form, setForm] = useState(null)
  const [error, setError] = useState('')
  const [toast, say] = useToast()

  const load = () => {
    setLoadError('')
    api
      .suppliers()
      .then(setRows)
      .catch((err) => setLoadError(err.message))
  }
  useEffect(load, [])

  const shown = (rows || []).filter((r) =>
    (r.name + (r.contact_person || '') + (r.email || '')).toLowerCase().includes(q.toLowerCase()),
  )
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  const save = async (e) => {
    e.preventDefault()
    setError('')
    try {
      await api.saveSupplier(form)
      say(form.id ? 'Supplier updated.' : 'Supplier added.')
      setForm(null)
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <>
      <div className="toolbar">
        <input
          placeholder="Search suppliers"
          aria-label="Search suppliers"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {canEdit && (
          <button
            className="btn"
            onClick={() => {
              setError('')
              setForm(blank)
            }}
          >
            <Icon name="plus" size={16} /> Add supplier
          </button>
        )}
      </div>

      <ErrorBanner message={loadError} onRetry={load} />
      {!rows && !loadError ? (
        <Skeleton rows={4} />
      ) : (
        <div className="panel flush">
          <table>
            <thead>
              <tr>
                <th>Supplier</th>
                <th>Contact</th>
                <th>Phone</th>
                <th className="num">Orders</th>
                <th className="num">Total Spend</th>
                <th>Status</th>
                {canEdit && <th></th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => (
                <tr key={s.id}>
                  <td>
                    <b>{s.name}</b>
                    {s.address && <span className="sub">{s.address}</span>}
                  </td>
                  <td>
                    {s.contact_person || '—'}
                    <span className="sub">{s.email}</span>
                  </td>
                  <td>{s.phone || '—'}</td>
                  <td className="num">{s.total_orders || 0}</td>
                  <td className="num">{money(s.total_spend)}</td>
                  <td>
                    <span className={`badge ${s.active ? 'ok' : 'off'}`}>{s.active ? 'Active' : 'Inactive'}</span>
                  </td>
                  {canEdit && (
                    <td className="num">
                      <button
                        className="btn outline small"
                        onClick={() => {
                          setError('')
                          setForm({ ...s, active: !!s.active })
                        }}
                      >
                        Edit
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {rows && !shown.length && <div className="empty">No suppliers match.</div>}
        </div>
      )}

      {form && (
        <Modal title={form.id ? 'Edit supplier' : 'Add supplier'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="form">
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <label>
              Supplier name
              <input value={form.name} onChange={set('name')} required />
            </label>
            <div className="two">
              <label>
                Contact person
                <input value={form.contact_person || ''} onChange={set('contact_person')} />
              </label>
              <label>
                Phone
                <input value={form.phone || ''} onChange={set('phone')} />
              </label>
            </div>
            <label>
              Email
              <input type="email" value={form.email || ''} onChange={set('email')} />
            </label>
            <label>
              Address
              <input value={form.address || ''} onChange={set('address')} />
            </label>
            <div className="modal-actions">
              <button type="button" className="btn outline" onClick={() => setForm(null)}>
                Cancel
              </button>
              <button className="btn">{form.id ? 'Save changes' : 'Add supplier'}</button>
            </div>
          </form>
        </Modal>
      )}
      {toast}
    </>
  )
}
