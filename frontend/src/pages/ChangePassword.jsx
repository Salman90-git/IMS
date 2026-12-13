import { useState } from 'react'
import { api } from '../api'
import { useToast } from '../ui.jsx'

export default function ChangePassword() {
  const [form, setForm] = useState({ current_password: '', new_password: '', confirm: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [toast, say] = useToast()

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (form.new_password.length < 6) return setError('New password must be at least 6 characters.')
    if (form.new_password !== form.confirm) return setError('New passwords do not match.')
    setBusy(true)
    try {
      await api.changePassword({ current_password: form.current_password, new_password: form.new_password })
      setForm({ current_password: '', new_password: '', confirm: '' })
      say('Password updated successfully.')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ maxWidth: 480 }}>
      <form className="panel form" onSubmit={submit}>
        <h2>Update your account password</h2>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <label>
          Current password
          <input
            type="password"
            value={form.current_password}
            onChange={(e) => setForm({ ...form, current_password: e.target.value })}
            required
          />
        </label>
        <label>
          New password
          <input
            type="password"
            value={form.new_password}
            onChange={(e) => setForm({ ...form, new_password: e.target.value })}
            required
          />
        </label>
        <label>
          Confirm new password
          <input
            type="password"
            value={form.confirm}
            onChange={(e) => setForm({ ...form, confirm: e.target.value })}
            required
          />
        </label>
        <div className="modal-actions">
          <button className="btn" disabled={busy}>
            {busy ? 'Updating...' : 'Change password'}
          </button>
        </div>
      </form>
      {toast}
    </div>
  )
}
