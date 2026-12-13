import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../App.jsx'
import Icon from '../Icon.jsx'

const REQUEST_ROLES = [
  { id: 'manager', label: 'Manager' },
  { id: 'warehouse_staff', label: 'Warehouse staff' },
  { id: 'viewer', label: 'Viewer' },
]

export function getPasswordStrength(pw) {
  if (!pw) return { score: 0, label: '', tone: '' }
  let score = 0
  if (pw.length >= 8) score += 1
  if (/[A-Za-z]/.test(pw)) score += 1
  if (/[0-9]/.test(pw)) score += 1
  if (pw.length >= 12 || /[^A-Za-z0-9]/.test(pw)) score += 1
  const labels = ['', 'Weak', 'Fair', 'Good', 'Strong']
  const tones = ['', 'bad', 'mid', 'ok', 'ok']
  return { score, label: labels[score], tone: tones[score] }
}

export default function Register() {
  const { setUser } = useAuth()
  const navigate = useNavigate()
  const [accountType, setAccountType] = useState('customer')
  const [warehouses, setWarehouses] = useState([])
  const [form, setForm] = useState({
    full_name: '',
    username: '',
    email: '',
    phone: '',
    address: '',
    password: '',
    confirm_password: '',
    requested_role: 'warehouse_staff',
    warehouse: '',
  })
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [doneMessage, setDoneMessage] = useState('')

  useEffect(() => {
    api
      .registerOptions()
      .then((res) => {
        const list = res?.warehouses || []
        setWarehouses(list)
        if (list.length) setForm((prev) => ({ ...prev, warehouse: prev.warehouse || list[0] }))
      })
      .catch(() => {})
  }, [])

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

    if (accountType === 'staff' && form.requested_role === 'warehouse_staff' && !form.warehouse) {
      return setError('Please select a warehouse for Warehouse staff.')
    }

    setBusy(true)
    try {
      if (accountType === 'customer') {
        const u = await api.registerCustomer({
          full_name: form.full_name.trim(),
          username: form.username.trim(),
          email: form.email.trim().toLowerCase(),
          phone: form.phone.trim(),
          address: form.address.trim(),
          password: form.password,
        })
        setUser(u)
        navigate('/shop')
        return
      }

      const res = await api.register({
        full_name: form.full_name.trim(),
        username: form.username.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        requested_role: form.requested_role,
        warehouse: form.requested_role === 'warehouse_staff' ? form.warehouse : '',
      })
      setDoneMessage(res.message || 'Request sent. An admin will review it before you can sign in.')
    } catch (err) {
      setError(err.message || 'Could not complete registration.')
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
        <h2>{accountType === 'customer' ? 'Shop StockRoom online.' : 'Request workspace access.'}</h2>
        <p>
          {accountType === 'customer'
            ? 'Create a customer account in seconds to browse live stock availability, place orders, and print invoices.'
            : 'New staff accounts are reviewed by an administrator before sign-in is enabled, protecting stock and audit data.'}
        </p>
        <ul className="features">
          <li>
            <span>
              <Icon name="bag" size={16} />
            </span>
            Customer accounts activate immediately
          </li>
          <li>
            <span>
              <Icon name="shield" size={16} />
            </span>
            Staff requests require admin approval
          </li>
          <li>
            <span>
              <Icon name="key" size={16} />
            </span>
            PBKDF2-HMAC-SHA256 encrypted credentials
          </li>
        </ul>
        <footer>© 2026 StockRoom · Inventory Management</footer>
      </section>

      <section className="login-main">
        {doneMessage ? (
          <div className="login-card">
            <div className="chip green" aria-hidden="true">
              <Icon name="shield" size={22} />
            </div>
            <h1>Request sent</h1>
            <p>{doneMessage}</p>
            <Link to="/login" className="btn wide">
              Back to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="login-card login-card-wide" noValidate>
            <div>
              <h1>Create my account</h1>
              <p className="muted">Choose whether you are shopping or requesting staff access.</p>
            </div>

            <div className="tabs" role="radiogroup" aria-label="Account type">
              <button
                type="button"
                role="radio"
                aria-checked={accountType === 'customer'}
                className={`tab ${accountType === 'customer' ? 'active' : ''}`}
                onClick={() => {
                  setAccountType('customer')
                  setError('')
                }}
              >
                Customer account (instant)
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={accountType === 'staff'}
                className={`tab ${accountType === 'staff' ? 'active' : ''}`}
                onClick={() => {
                  setAccountType('staff')
                  setError('')
                }}
              >
                Staff access request
              </button>
            </div>

            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}

            <label>
              Full name
              <input value={form.full_name} onChange={set('full_name')} placeholder="e.g. Ayesha Siddiqui" required />
            </label>

            <div className="two">
              <label>
                Username
                <input value={form.username} onChange={set('username')} placeholder="e.g. ayesha.s" required />
              </label>
              <label>
                Email
                <input
                  type="email"
                  value={form.email}
                  onChange={set('email')}
                  placeholder="ayesha@company.pk"
                  required
                />
              </label>
            </div>

            {accountType === 'customer' ? (
              <div className="two">
                <label>
                  Phone
                  <input value={form.phone} onChange={set('phone')} placeholder="+92-300-1234567" />
                </label>
                <label>
                  Delivery address
                  <input value={form.address} onChange={set('address')} placeholder="Street, City" />
                </label>
              </div>
            ) : (
              <div className="two">
                <label>
                  Requested role
                  <select value={form.requested_role} onChange={set('requested_role')}>
                    {REQUEST_ROLES.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </label>

                {form.requested_role === 'warehouse_staff' && (
                  <label>
                    Warehouse
                    <select value={form.warehouse} onChange={set('warehouse')} required>
                      <option value="">Select warehouse...</option>
                      {warehouses.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}

            <label>
              Password
              <div className="pw">
                <input
                  type={showPw ? 'text' : 'password'}
                  value={form.password}
                  onChange={set('password')}
                  placeholder="Min 8 chars, letter & number"
                  required
                />
                <button type="button" onClick={() => setShowPw(!showPw)}>
                  {showPw ? 'Hide' : 'Show'}
                </button>
              </div>
              {form.password && (
                <div className="strength-wrap" aria-live="polite">
                  <div className="strength-track">
                    <div
                      className={`strength-fill ${strength.tone}`}
                      style={{ width: `${(strength.score / 4) * 100}%` }}
                    />
                  </div>
                  <small className="muted">Strength: {strength.label} (8+ chars, letter &amp; number)</small>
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
              {busy
                ? accountType === 'customer'
                  ? 'Creating account...'
                  : 'Submitting request...'
                : accountType === 'customer'
                  ? 'Create customer account'
                  : 'Request staff access'}
            </button>

            <div className="login-links">
              <span className="muted">Already have an account?</span>{' '}
              <Link to="/login" className="link">
                Sign in
              </Link>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}
