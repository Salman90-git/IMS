import { useEffect, useState } from 'react'
import { api } from '../../api'
import { useAuth } from '../../App.jsx'
import { ErrorBanner, Skeleton, useToast } from '../../ui.jsx'

export default function ShopProfile() {
  const { user, setUser } = useAuth()
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [toast, say] = useToast()

  const load = () => {
    setLoadError('')
    api
      .shopProfile()
      .then(setForm)
      .catch((err) => setLoadError(err.message))
  }
  useEffect(load, [])

  if (loadError) return <ErrorBanner message={loadError} onRetry={load} />
  if (!form) return <Skeleton rows={4} />

  const save = async (e) => {
    e.preventDefault()
    setError('')
    if (!form.full_name.trim()) return setError('Full name is required.')
    setBusy(true)
    try {
      const updated = await api.shopSaveProfile({
        full_name: form.full_name.trim(),
        phone: form.phone.trim(),
        address: form.address.trim(),
      })
      setUser({ ...user, full_name: updated.full_name })
      say('Profile updated.')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ maxWidth: 520 }}>
      <form className="panel form" onSubmit={save}>
        <h2>My Profile</h2>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <div className="two">
          <label>
            Username
            <input value={form.username} disabled />
          </label>
          <label>
            Email
            <input value={form.email} disabled />
          </label>
        </div>
        <label>
          Full name
          <input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required />
        </label>
        <label>
          Phone
          <input
            value={form.phone || ''}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            placeholder="+92-300-1234567"
          />
        </label>
        <label>
          Delivery address
          <input
            value={form.address || ''}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            placeholder="Street, Area, City"
          />
        </label>
        <div className="modal-actions">
          <button className="btn" disabled={busy}>
            {busy ? 'Saving...' : 'Save profile'}
          </button>
        </div>
      </form>
      {toast}
    </div>
  )
}
