import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../App.jsx'
import Icon from '../Icon.jsx'
import { ErrorBanner, Modal, Skeleton, useToast } from '../ui.jsx'

const blank = { name: '', contact_person: '', email: '', phone: '', address: '', active: true }

export default function Customers() {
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
      .customers()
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
      await api.saveCustomer(form)
      say(form.id ? 'Customer updated.' : 'Customer added.')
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
          placeholder="Search customers"
          aria-label="Search customers"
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
            <Icon name="plus" size={16} /> Add customer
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
                <th>Customer</th>
                <th>Contact</th>
                <th>Phone</th>
                <th className="num">Orders</th>
                <th>Status</th>
                {canEdit && <th></th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id}>
                  <td>
                    <b>{c.name}</b>
                    {c.address && <span className="sub">{c.address}</span>}
                  </td>
                  <td>
                    {c.contact_person || '—'}
                    <span className="sub">{c.email}</span>
                  </td>
                  <td>{c.phone || '—'}</td>
                  <td className="num">{c.total_orders || 0}</td>
                  <td>
                    <span className={`badge ${c.active ? 'ok' : 'off'}`}>{c.active ? 'Active' : 'Inactive'}</span>
                  </td>
                  {canEdit && (
                    <td className="num">
                      <button
                        className="btn outline small"
                        onClick={() => {
                          setError('')
                          setForm({ ...c, active: !!c.active })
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
          {rows && !shown.length && <div className="empty">No customers match.</div>}
        </div>
      )}

      {form && (
        <Modal title={form.id ? 'Edit customer' : 'Add customer'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="form">
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <label>
              Customer name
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
              <button className="btn">{form.id ? 'Save changes' : 'Add customer'}</button>
            </div>
          </form>
        </Modal>
      )}
      {toast}
    </>
  )
}
