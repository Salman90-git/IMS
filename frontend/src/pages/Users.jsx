import { useEffect, useState } from 'react'
import { api } from '../api'
import { initials, roleLabel, useAuth } from '../App.jsx'
import Icon from '../Icon.jsx'
import { ErrorBanner, Modal, Skeleton, useToast } from '../ui.jsx'

const STAFF_ROLES = ['admin', 'manager', 'warehouse_staff', 'viewer']
const FILTER_ROLES = ['admin', 'manager', 'warehouse_staff', 'viewer', 'customer']
const ACCESS = {
  admin: 'Everything, including users and the audit log',
  manager: 'Orders, transfers, adjustments and reports',
  warehouse_staff: 'Stock work in their own warehouse only',
  viewer: 'Read-only access to stock, orders and reports',
  customer: 'Online storefront catalog, cart, and own orders',
}
const blank = {
  full_name: '',
  username: '',
  email: '',
  role: 'warehouse_staff',
  warehouse: '',
  password: '',
  admin_password: '',
  originalRole: '',
  active: true,
}

export default function Users() {
  const { user: me } = useAuth()
  const [tab, setTab] = useState('users')
  const [rows, setRows] = useState(null)
  const [pending, setPending] = useState([])
  const [loadError, setLoadError] = useState('')
  const [whs, setWhs] = useState([])
  const [q, setQ] = useState('')
  const [role, setRole] = useState('')
  const [form, setForm] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [approveReq, setApproveReq] = useState(null)
  const [rejectReq, setRejectReq] = useState(null)
  const [error, setError] = useState('')
  const [toast, say] = useToast()

  const load = () => {
    setLoadError('')
    Promise.all([api.users(), api.pendingUsers()])
      .then(([uList, pList]) => {
        setRows(uList)
        setPending(pList)
      })
      .catch((err) => setLoadError(err.message))
  }

  useEffect(() => {
    load()
    api
      .warehouseNames()
      .then(setWhs)
      .catch(() => {})
  }, [])

  const notifyPendingChanged = () => {
    window.dispatchEvent(new Event('stockroom:pending-changed'))
  }

  const shown = (rows || []).filter(
    (u) => (!role || u.role === role) && (u.full_name + u.username + u.email).toLowerCase().includes(q.toLowerCase()),
  )

  const needsAdminPassword = Boolean(
    form &&
    ((!form.id && form.role === 'admin') || (form.id && form.originalRole !== 'admin' && form.role === 'admin')),
  )

  const save = async (e) => {
    e.preventDefault()
    setError('')
    if (!form.id && form.role === 'admin') {
      if (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password)) {
        return setError('Admin password must be at least 8 characters and include a letter and a number.')
      }
    } else if (!form.id && form.password.length < 6) {
      return setError('Use a password of at least 6 characters.')
    }
    if (form.role === 'warehouse_staff' && !form.warehouse) return setError('Assign a warehouse for warehouse staff.')
    if (needsAdminPassword && !form.admin_password) {
      return setError('Enter your current admin password to create or promote an admin.')
    }
    try {
      await api.saveUser(form)
      say(form.id ? 'User updated.' : 'User added.')
      setForm(null)
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  const toggle = async (u) => {
    setError('')
    try {
      await api.saveUser({ ...u, active: !u.active })
      setConfirm(null)
      say(u.active ? 'User deactivated.' : 'User activated.')
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  const submitApprove = async (e) => {
    e.preventDefault()
    setError('')
    if (approveReq.role === 'warehouse_staff' && !approveReq.warehouse) {
      return setError('Assign a warehouse for warehouse staff.')
    }
    if (approveReq.role === 'admin' && !approveReq.admin_password) {
      return setError('Enter your current admin password to approve as Admin.')
    }
    try {
      await api.approveUser(approveReq.id, {
        role: approveReq.role,
        warehouse: approveReq.warehouse,
        admin_password: approveReq.admin_password || undefined,
      })
      say(`${approveReq.full_name} approved as ${roleLabel(approveReq.role)}.`)
      setApproveReq(null)
      load()
      notifyPendingChanged()
    } catch (err) {
      setError(err.message)
    }
  }

  const submitReject = async (e) => {
    e.preventDefault()
    setError('')
    try {
      await api.rejectUser(rejectReq.id, { reason: rejectReq.reason })
      say(`Request from ${rejectReq.full_name} rejected.`)
      setRejectReq(null)
      load()
      notifyPendingChanged()
    } catch (err) {
      setError(err.message)
    }
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  return (
    <>
      <div className="tabs" role="tablist" aria-label="User management views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'users'}
          className={`tab ${tab === 'users' ? 'active' : ''}`}
          onClick={() => setTab('users')}
        >
          Active &amp; existing users
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'pending'}
          className={`tab ${tab === 'pending' ? 'active' : ''}`}
          onClick={() => setTab('pending')}
        >
          Pending requests
          {pending.length > 0 && <span className="tab-badge">{pending.length}</span>}
        </button>
      </div>

      <ErrorBanner message={loadError} onRetry={load} />

      {tab === 'users' ? (
        <>
          <div className="toolbar">
            <input
              placeholder="Search by name, username or email"
              aria-label="Search users"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select aria-label="Filter by role" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="">All roles</option>
              {FILTER_ROLES.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r)}
                </option>
              ))}
            </select>
            <button
              className="btn"
              onClick={() => {
                setError('')
                setForm(blank)
              }}
            >
              <Icon name="plus" size={16} /> Add user
            </button>
          </div>

          <div className="grid-users">
            {!rows && !loadError ? (
              <Skeleton rows={5} />
            ) : (
              <div className="panel flush">
                <table>
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Role</th>
                      <th>Warehouse</th>
                      <th>Status</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <div className="usercell">
                            <div className="avatar sm">{initials(u.full_name)}</div>
                            <div>
                              <b>{u.full_name}</b>
                              <span>
                                {u.username} · {u.email}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className={`badge role-${u.role}`}>{roleLabel(u.role)}</span>
                        </td>
                        <td>{u.warehouse || 'All warehouses'}</td>
                        <td>
                          <span className={`badge ${u.active ? 'ok' : 'off'}`}>
                            {u.approval_status === 'rejected' ? 'Rejected' : u.active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="num actions">
                          <button
                            className="btn outline small"
                            onClick={() => {
                              setError('')
                              setForm({ ...u, originalRole: u.role, password: '', admin_password: '' })
                            }}
                          >
                            Edit
                          </button>
                          {u.username !== me.username && (
                            <button
                              className="btn outline small"
                              onClick={() => {
                                setError('')
                                setConfirm(u)
                              }}
                            >
                              {u.active ? 'Deactivate' : 'Activate'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows && !shown.length && (
                  <div className="empty">No users match. Clear the search or pick another role.</div>
                )}
              </div>
            )}
            <aside className="panel">
              <h2>What each role can do</h2>
              {FILTER_ROLES.map((r) => (
                <div key={r} className="access">
                  <span className={`badge role-${r}`}>{roleLabel(r)}</span>
                  <p>{ACCESS[r]}</p>
                </div>
              ))}
            </aside>
          </div>
        </>
      ) : (
        <div className="panel flush">
          <table>
            <thead>
              <tr>
                <th>Applicant</th>
                <th>Requested role</th>
                <th>Warehouse</th>
                <th>Requested at</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {pending.map((req) => (
                <tr key={req.id}>
                  <td>
                    <div className="usercell">
                      <div className="avatar sm">{initials(req.full_name)}</div>
                      <div>
                        <b>{req.full_name}</b>
                        <span>
                          {req.username} · {req.email}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className={`badge role-${req.requested_role}`}>{roleLabel(req.requested_role)}</span>
                  </td>
                  <td>{req.warehouse || 'Any / None'}</td>
                  <td>{req.created_at}</td>
                  <td className="num actions">
                    <button
                      className="btn small"
                      onClick={() => {
                        setError('')
                        setApproveReq({ ...req, role: req.requested_role, warehouse: req.warehouse || '' })
                      }}
                    >
                      Approve
                    </button>
                    <button
                      className="btn outline small"
                      onClick={() => {
                        setError('')
                        setRejectReq({ ...req, reason: '' })
                      }}
                    >
                      Reject
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!pending.length && <div className="empty">No pending account requests right now.</div>}
        </div>
      )}

      {form && (
        <Modal title={form.id ? 'Edit user' : 'Add user'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="form">
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <label>
              Full name
              <input value={form.full_name} onChange={set('full_name')} required />
            </label>
            <div className="two">
              <label>
                Username
                <input value={form.username} disabled={!!form.id} onChange={set('username')} required />
              </label>
              <label>
                Email
                <input type="email" value={form.email} onChange={set('email')} required />
              </label>
            </div>
            <div className="two">
              <label>
                Role
                <select value={form.role} disabled={form.role === 'customer'} onChange={set('role')}>
                  {(form.role === 'customer' ? FILTER_ROLES : STAFF_ROLES).map((r) => (
                    <option key={r} value={r}>
                      {roleLabel(r)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Warehouse
                <select value={form.warehouse} disabled={form.role === 'customer'} onChange={set('warehouse')}>
                  <option value="">All warehouses</option>
                  {whs.map((w) => (
                    <option key={w}>{w}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              {form.id ? 'New password (leave blank to keep current)' : 'Password'}
              <input type="password" value={form.password} onChange={set('password')} />
            </label>
            {needsAdminPassword && (
              <label>
                Confirm your admin password
                <input
                  type="password"
                  value={form.admin_password || ''}
                  onChange={set('admin_password')}
                  placeholder="Re-enter your own password to grant admin access"
                  required
                />
              </label>
            )}
            <div className="modal-actions">
              <button type="button" className="btn outline" onClick={() => setForm(null)}>
                Cancel
              </button>
              <button className="btn">{form.id ? 'Save changes' : 'Add user'}</button>
            </div>
          </form>
        </Modal>
      )}

      {confirm && (
        <Modal title={confirm.active ? 'Deactivate user?' : 'Activate user?'} onClose={() => setConfirm(null)}>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          <p>
            {confirm.active
              ? `${confirm.full_name} will no longer be able to sign in. Their past activity stays in the audit log.`
              : `${confirm.full_name} will be able to sign in again.`}
          </p>
          <div className="modal-actions">
            <button className="btn outline" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button className="btn" onClick={() => toggle(confirm)}>
              {confirm.active ? 'Deactivate' : 'Activate'}
            </button>
          </div>
        </Modal>
      )}

      {approveReq && (
        <Modal title={`Approve ${approveReq.full_name}?`} onClose={() => setApproveReq(null)}>
          <form onSubmit={submitApprove} className="form">
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <p>
              Requested role: <b>{roleLabel(approveReq.requested_role)}</b>
              {approveReq.warehouse ? ` (${approveReq.warehouse})` : ''}. You may adjust their final role or warehouse
              before approving.
            </p>
            <div className="two">
              <label>
                Final role
                <select
                  value={approveReq.role}
                  onChange={(e) => setApproveReq({ ...approveReq, role: e.target.value })}
                >
                  {STAFF_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {roleLabel(r)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Warehouse
                <select
                  value={approveReq.warehouse}
                  onChange={(e) => setApproveReq({ ...approveReq, warehouse: e.target.value })}
                >
                  <option value="">All warehouses</option>
                  {whs.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {approveReq.role === 'admin' && (
              <label>
                Confirm your admin password
                <input
                  type="password"
                  value={approveReq.admin_password || ''}
                  onChange={(e) => setApproveReq({ ...approveReq, admin_password: e.target.value })}
                  placeholder="Re-enter your own password to approve as Admin"
                  required
                />
              </label>
            )}
            <div className="modal-actions">
              <button type="button" className="btn outline" onClick={() => setApproveReq(null)}>
                Cancel
              </button>
              <button className="btn">Approve &amp; activate</button>
            </div>
          </form>
        </Modal>
      )}

      {rejectReq && (
        <Modal title={`Reject ${rejectReq.full_name}?`} onClose={() => setRejectReq(null)}>
          <form onSubmit={submitReject} className="form">
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <p>This account will remain disabled and unable to sign in.</p>
            <label>
              Reason (optional, shown to applicant if they try to sign in)
              <input
                value={rejectReq.reason}
                onChange={(e) => setRejectReq({ ...rejectReq, reason: e.target.value })}
                placeholder="e.g. Unrecognized email domain"
              />
            </label>
            <div className="modal-actions">
              <button type="button" className="btn outline" onClick={() => setRejectReq(null)}>
                Cancel
              </button>
              <button className="btn">Reject request</button>
            </div>
          </form>
        </Modal>
      )}

      {toast}
    </>
  )
}
