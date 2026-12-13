import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../App.jsx'
import Icon from '../Icon.jsx'

const DEMO = import.meta.env.VITE_DEMO === 'true'
const LAST_ROLE_KEY = 'stockroom_last_role'

export const ROLE_CARDS = [
  { id: 'admin', label: 'Admin', icon: 'shield', desc: 'Manages users and audit' },
  { id: 'manager', label: 'Manager', icon: 'briefcase', desc: 'Orders, products, reports' },
  { id: 'warehouse_staff', label: 'Warehouse staff', icon: 'box', desc: 'Stock work in their warehouse' },
  { id: 'viewer', label: 'Viewer', icon: 'eye', desc: 'Read-only' },
  { id: 'customer', label: 'Customer', icon: 'bag', desc: 'Browse catalog and track orders' },
]

const DEMO_CRED = {
  admin: 'admin',
  manager: 'manager',
  warehouse_staff: 'staff',
  viewer: 'viewer',
  customer: 'customer',
}

const FEATURES = [
  ['box', 'Live stock across every warehouse'],
  ['swap', 'Safe transfers and adjustments, fully logged'],
  ['shield', 'Separate access for admins, managers, staff and viewers'],
]

function getSavedRole() {
  try {
    const r = localStorage.getItem(LAST_ROLE_KEY)
    return ROLE_CARDS.some((c) => c.id === r) ? r : ''
  } catch {
    return ''
  }
}

export default function Login() {
  const { setUser } = useAuth()
  const [selectedRole, setSelectedRole] = useState(getSavedRole)
  const [form, setForm] = useState({ username: '', password: '' })
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [setupNeeded, setSetupNeeded] = useState(false)
  const cardRefs = useRef([])

  useEffect(() => {
    api
      .registerOptions()
      .then((res) => setSetupNeeded(Boolean(res?.setup_needed)))
      .catch(() => {})
  }, [])

  const roleMeta = ROLE_CARDS.find((c) => c.id === selectedRole) || null

  const chooseRole = (roleId) => {
    setSelectedRole(roleId)
    setError('')
    try {
      localStorage.setItem(LAST_ROLE_KEY, roleId)
    } catch {
      // Ignore storage errors in restricted environments
    }
  }

  const clearRole = () => {
    setSelectedRole('')
    setError('')
    try {
      localStorage.removeItem(LAST_ROLE_KEY)
    } catch {
      // Ignore storage errors
    }
  }

  const onRoleKeyDown = (idx, e) => {
    let next = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % ROLE_CARDS.length
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + ROLE_CARDS.length) % ROLE_CARDS.length
    else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      chooseRole(ROLE_CARDS[idx].id)
      return
    }
    if (next >= 0) {
      e.preventDefault()
      cardRefs.current[next]?.focus()
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!selectedRole) return
    setBusy(true)
    setError('')
    try {
      setUser(await api.login(form.username, form.password, selectedRole))
    } catch (err) {
      setError(err.message || 'Wrong username or password.')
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
        <h2>Every unit, every warehouse, one screen.</h2>
        <p>Track purchase orders, sales, transfers and low-stock alerts across Karachi, Lahore and Islamabad.</p>
        <ul className="features">
          {FEATURES.map(([i, t]) => (
            <li key={t}>
              <span>
                <Icon name={i} size={16} />
              </span>
              {t}
            </li>
          ))}
        </ul>
        <div className="floats">
          <div className="float-card">
            <small>Stock value</small>
            <b>PKR 1.28M</b>
            <em>+4.2% this month</em>
          </div>
          <div className="float-card warn">
            <small>Needs reorder</small>
            <b>2 items</b>
            <em>Karachi, Lahore</em>
          </div>
        </div>
        <footer>© 2026 StockRoom · Inventory Management</footer>
      </section>

      <section className="login-main">
        {!roleMeta ? (
          <div className="login-card login-card-wide">
            <div>
              <h1>Sign in to StockRoom</h1>
              <p className="muted">Choose your workspace role to continue.</p>
            </div>

            <div className="role-grid" role="radiogroup" aria-label="Choose your role">
              {ROLE_CARDS.map((card, idx) => (
                <button
                  key={card.id}
                  ref={(el) => (cardRefs.current[idx] = el)}
                  type="button"
                  role="radio"
                  aria-checked={selectedRole === card.id}
                  className="role-card"
                  onClick={() => chooseRole(card.id)}
                  onKeyDown={(e) => onRoleKeyDown(idx, e)}
                >
                  <span className="role-card-icon">
                    <Icon name={card.icon} size={20} />
                  </span>
                  <span className="role-card-body">
                    <b>{card.label}</b>
                    <span>{card.desc}</span>
                  </span>
                </button>
              ))}
            </div>

            <div className="login-links">
              <span className="muted">New here?</span>{' '}
              <Link to="/register" className="link">
                Create an account
              </Link>
              {setupNeeded && (
                <>
                  {' · '}
                  <Link to="/setup" className="link">
                    First-time admin setup
                  </Link>
                </>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="login-card">
            <div>
              <div className="role-pill-row">
                <span className={`badge role-${roleMeta.id}`}>
                  <Icon name={roleMeta.icon} size={14} /> {roleMeta.label}
                </span>
                <button type="button" className="link-btn" onClick={clearRole}>
                  Change role
                </button>
              </div>
              <h1>Sign in as {roleMeta.label}</h1>
              <p className="muted">{roleMeta.desc}</p>
            </div>

            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}

            <label>
              Username or email
              <input
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                autoFocus
                required
              />
            </label>

            <label>
              Password
              <div className="pw">
                <input
                  type={show ? 'text' : 'password'}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  required
                />
                <button type="button" onClick={() => setShow(!show)}>
                  {show ? 'Hide' : 'Show'}
                </button>
              </div>
            </label>

            <button className="btn wide" disabled={busy}>
              {busy ? 'Signing in...' : `Sign in as ${roleMeta.label}`}
            </button>

            {DEMO && (
              <div className="demo">
                <small>Demo mode shortcut</small>
                <div>
                  <button
                    type="button"
                    className="chipbtn"
                    onClick={() => setForm({ username: DEMO_CRED[roleMeta.id], password: 'demo' })}
                  >
                    Fill {roleMeta.label} demo
                  </button>
                </div>
              </div>
            )}

            <div className="login-links">
              {roleMeta.id === 'admin' ? (
                <span className="muted">Admin accounts are created by an existing admin.</span>
              ) : (
                <>
                  <span className="muted">New here?</span>{' '}
                  <Link to="/register" className="link">
                    Create an account
                  </Link>
                </>
              )}
            </div>
          </form>
        )}
      </section>
    </div>
  )
}
