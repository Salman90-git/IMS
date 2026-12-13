import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../App.jsx'
import Icon from '../Icon.jsx'
import { getPasswordStrength } from './Register.jsx'

export default function Setup() {
  const { setUser } = useAuth()
  const navigate = useNavigate()
  const [checking, setChecking] = useState(true)
  const [form, setForm] = useState({
    full_name: '',
    username: '',
    email: '',
    password: '',
    confirm_password: '',
  })
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api
      .setupStatus()
      .then(() => setChecking(false))
      .catch(() => {
        navigate('/login', { replace: true })
      })
  }, [navigate])

  const strength = getPasswordStrength(form.password)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  const submit = async (e) => {
    e.preventDefault()
    setError('')

    if (!form.full_name.trim()) return setError('Full name is required.')
    if (!/^[A-Za-z0-9_.-]{3,40}$/.test(form.username.trim())) {
      return setError('Username must be 3-40 characters (letters, numbers, ., _, -).')
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) {
      return setError('Please enter a valid email address.')
    }
    if (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password)) {
      return setError('Password must be at least 8 characters and include a letter and a number.')
    }
    if (form.password !== form.confirm_password) {
      return setError('Passwords do not match.')
    }

    setBusy(true)
    try {
      const created = await api.setupFirstAdmin({
        full_name: form.full_name.trim(),
        username: form.username.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
      })
      setUser(created)
    } catch (err) {
      setError(err.message || 'Initial admin setup failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <section className="login-side">
        <div className="brand big">
          <span className="logo">S</span>StockRoom
        </div>
        <h2>First-time administrator setup.</h2>
        <p>
          Create the primary administrator account once. After the first admin exists, this setup page locks itself.
        </p>
        <ul className="features">
          <li>
            <span>
              <Icon name="shield" size={16} />
            </span>
            Enforced inside a locked MySQL transaction
          </li>
          <li>
            <span>
              <Icon name="users" size={16} />
            </span>
            Additional admins can only be created by an existing admin
          </li>
        </ul>
        <footer>© 2026 StockRoom · Inventory Management</footer>
      </section>

      <section className="login-main">
        {checking ? (
          <div className="login-card">
            <div className="empty">Checking setup status...</div>
          </div>
        ) : (
          <form onSubmit={submit} className="login-card">
            <div>
              <h1>Create the first admin</h1>
              <p className="muted">This form works only when no approved active admin exists.</p>
            </div>

            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}

            <label>
              Full name
              <input value={form.full_name} onChange={set('full_name')} autoFocus required />
            </label>

            <div className="two">
              <label>
                Username
                <input value={form.username} onChange={set('username')} placeholder="e.g. sysadmin" required />
              </label>
              <label>
                Email
                <input
                  type="email"
                  value={form.email}
                  onChange={set('email')}
                  placeholder="admin@company.pk"
                  required
                />
              </label>
            </div>

            <label>
              Password (min 8 chars, letter + number)
              <div className="pw">
                <input type={showPw ? 'text' : 'password'} value={form.password} onChange={set('password')} required />
                <button type="button" onClick={() => setShowPw(!showPw)}>
                  {showPw ? 'Hide' : 'Show'}
                </button>
              </div>
              {form.password && (
                <div className="pw-meter" aria-live="polite">
                  <div className="pw-bars">
                    {[1, 2, 3, 4].map((n) => (
                      <span key={n} className={strength.score >= n ? `on ${strength.tone}` : ''} />
                    ))}
                  </div>
                  <small className={`pw-label ${strength.tone}`}>{strength.label}</small>
                </div>
              )}
            </label>

            <label>
              Confirm password
              <input
                type={showPw ? 'text' : 'password'}
                value={form.confirm_password}
                onChange={set('confirm_password')}
                required
              />
            </label>

            <button className="btn wide" disabled={busy}>
              {busy ? 'Creating admin...' : 'Create first admin'}
            </button>

            <div className="login-links">
              <Link to="/login" className="link">
                Back to sign in
              </Link>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}
