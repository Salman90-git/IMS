import { Suspense, createContext, lazy, useContext, useEffect, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { api, setUnauthorizedHandler } from './api'
import Icon from './Icon.jsx'
import { CartProvider } from './shopCart.jsx'
import { Skeleton } from './ui.jsx'

const Login = lazy(() => import('./pages/Login.jsx'))
const Register = lazy(() => import('./pages/Register.jsx'))
const Setup = lazy(() => import('./pages/Setup.jsx'))
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'))
const Products = lazy(() => import('./pages/Products.jsx'))
const ProductDetail = lazy(() => import('./pages/ProductDetail.jsx'))
const Alerts = lazy(() => import('./pages/Alerts.jsx'))
const Users = lazy(() => import('./pages/Users.jsx'))
const Orders = lazy(() => import('./pages/Orders.jsx'))
const StockOps = lazy(() => import('./pages/StockOps.jsx'))
const Movements = lazy(() => import('./pages/Movements.jsx'))
const Reports = lazy(() => import('./pages/Reports.jsx'))
const AuditLog = lazy(() => import('./pages/AuditLog.jsx'))
const Suppliers = lazy(() => import('./pages/Suppliers.jsx'))
const Customers = lazy(() => import('./pages/Customers.jsx'))
const ChangePassword = lazy(() => import('./pages/ChangePassword.jsx'))

const ShopLayout = lazy(() => import('./pages/shop/ShopLayout.jsx'))
const ShopCatalog = lazy(() => import('./pages/shop/ShopCatalog.jsx'))
const ShopCart = lazy(() => import('./pages/shop/ShopCart.jsx'))
const ShopOrders = lazy(() => import('./pages/shop/ShopOrders.jsx'))
const ShopOrderDetail = lazy(() => import('./pages/shop/ShopOrderDetail.jsx'))
const ShopProfile = lazy(() => import('./pages/shop/ShopProfile.jsx'))

export const AuthCtx = createContext(null)
export const useAuth = () => useContext(AuthCtx)

const STAFF_ALL = ['admin', 'manager', 'warehouse_staff', 'viewer']
const NAV = [
  { to: '/', label: 'Dashboard', icon: 'grid', roles: STAFF_ALL, group: 'Overview' },
  { to: '/products', label: 'Products', icon: 'box', roles: STAFF_ALL, group: 'Inventory' },
  { to: '/movements', label: 'Stock movements', icon: 'list', roles: STAFF_ALL, group: 'Inventory' },
  {
    to: '/alerts',
    label: 'Low-stock alerts',
    icon: 'bell',
    roles: ['admin', 'manager', 'warehouse_staff'],
    group: 'Inventory',
  },
  {
    to: '/transfers',
    label: 'Stock transfers',
    icon: 'swap',
    roles: ['admin', 'manager', 'warehouse_staff'],
    group: 'Inventory',
  },
  {
    to: '/adjustments',
    label: 'Stock adjustments',
    icon: 'edit',
    roles: ['admin', 'manager', 'warehouse_staff'],
    group: 'Inventory',
  },
  {
    to: '/purchase-orders',
    label: 'Purchase orders',
    icon: 'inbound',
    roles: ['admin', 'manager', 'viewer'],
    group: 'Orders',
  },
  { to: '/sales-orders', label: 'Sales orders', icon: 'outbound', roles: STAFF_ALL, group: 'Orders' },
  { to: '/suppliers', label: 'Suppliers', icon: 'truck', roles: ['admin', 'manager', 'viewer'], group: 'Directory' },
  { to: '/customers', label: 'Customers', icon: 'building', roles: STAFF_ALL, group: 'Directory' },
  { to: '/reports', label: 'Reports', icon: 'chart', roles: ['admin', 'manager', 'viewer'], group: 'Insights' },
  { to: '/users', label: 'Users', icon: 'users', roles: ['admin'], group: 'Administration' },
  { to: '/audit-log', label: 'Audit log', icon: 'shield', roles: ['admin'], group: 'Administration' },
  { to: '/change-password', label: 'Change password', icon: 'key', roles: STAFF_ALL, group: 'Account' },
]

export const roleLabel = (r) =>
  ({
    admin: 'Admin',
    manager: 'Manager',
    warehouse_staff: 'Warehouse staff',
    viewer: 'Viewer',
    customer: 'Customer',
  })[r] || r

export const initials = (n = '') =>
  n
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

function Shell({ children, dark, setDark }) {
  const { user, setUser } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(0)
  const [pendingUsers, setPendingUsers] = useState(0)
  const canAlerts = ['admin', 'manager', 'warehouse_staff'].includes(user.role)
  const isAdmin = user.role === 'admin'

  useEffect(() => {
    if (canAlerts)
      api
        .alerts()
        .then((x) => setOpen(x.length))
        .catch(() => {})
  }, [pathname, canAlerts])

  useEffect(() => {
    if (!isAdmin) return
    const refreshPending = () =>
      api
        .pendingUsers()
        .then((x) => setPendingUsers(x.length))
        .catch(() => {})
    refreshPending()
    window.addEventListener('stockroom:pending-changed', refreshPending)
    return () => window.removeEventListener('stockroom:pending-changed', refreshPending)
  }, [pathname, isAdmin])

  const items = NAV.filter((n) => n.roles.includes(user.role))
  const match = NAV.find((n) => (n.to === '/' ? pathname === '/' : pathname.startsWith(n.to)))
  const title = pathname.startsWith('/products/') ? 'Product detail' : match?.label || 'StockRoom'
  const groups = [...new Set(items.map((i) => i.group))]

  const logout = async () => {
    try {
      await api.logout()
    } finally {
      setUser(null)
      navigate('/login')
    }
  }

  return (
    <div className="shell">
      <aside className="sidebar no-print">
        <div className="brand">
          <span className="logo">S</span>StockRoom
        </div>
        <nav aria-label="Primary navigation">
          {groups.map((g) => (
            <div key={g} className="navgroup">
              <small>{g}</small>
              {items
                .filter((i) => i.group === g)
                .map((n) => (
                  <NavLink key={n.to} to={n.to} end={n.to === '/'}>
                    <Icon name={n.icon} />
                    <span>{n.label}</span>
                    {n.to === '/users' && pendingUsers > 0 && <span className="nav-badge">{pendingUsers}</span>}
                  </NavLink>
                ))}
            </div>
          ))}
        </nav>
      </aside>
      <div className="content">
        <header className="topbar no-print">
          <div>
            <h1>{title}</h1>
            <span className="date">
              {new Date().toLocaleDateString('en-GB', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
              {user.warehouse ? ` · ${user.warehouse}` : ''}
            </span>
          </div>
          <div className="me">
            <button
              type="button"
              className="bell iconbtn"
              onClick={() => setDark(!dark)}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={dark ? 'Light mode' : 'Dark mode'}
            >
              <Icon name={dark ? 'sun' : 'moon'} />
            </button>
            {canAlerts && (
              <NavLink to="/alerts" className="bell" aria-label="Low-stock alerts">
                <Icon name="bell" />
                {open > 0 && <i>{open}</i>}
              </NavLink>
            )}
            <div className="avatar">{initials(user.full_name || user.username)}</div>
            <div className="me-text">
              <b>{user.full_name || user.username}</b>
              <span>{roleLabel(user.role)}</span>
            </div>
            <button className="btn outline small" onClick={logout}>
              Log out
            </button>
          </div>
        </header>
        <main>{children}</main>
      </div>
    </div>
  )
}

export function AuthenticatedRoutes({ user, dark, setDark }) {
  if (user.role === 'customer') {
    return (
      <CartProvider>
        <Suspense fallback={<Skeleton rows={6} />}>
          <ShopLayout dark={dark} setDark={setDark}>
            <Suspense fallback={<Skeleton rows={6} />}>
              <Routes>
                <Route path="/shop" element={<ShopCatalog />} />
                <Route path="/shop/cart" element={<ShopCart />} />
                <Route path="/shop/orders" element={<ShopOrders />} />
                <Route path="/shop/orders/:id" element={<ShopOrderDetail />} />
                <Route path="/shop/profile" element={<ShopProfile />} />
                <Route path="/shop/change-password" element={<ChangePassword />} />
                <Route path="*" element={<Navigate to="/shop" replace />} />
              </Routes>
            </Suspense>
          </ShopLayout>
        </Suspense>
      </CartProvider>
    )
  }

  const G = (path, el, roles) => {
    const allowed = roles || NAV.find((n) => n.to === path)?.roles || STAFF_ALL
    return <Route key={path} path={path} element={allowed.includes(user.role) ? el : <Navigate to="/" replace />} />
  }

  return (
    <Shell dark={dark} setDark={setDark}>
      <Suspense fallback={<Skeleton rows={6} />}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          {G('/products', <Products />)}
          {G('/products/:id', <ProductDetail />, STAFF_ALL)}
          {G('/movements', <Movements />)}
          {G('/alerts', <Alerts />)}
          {G('/transfers', <StockOps mode="transfer" />)}
          {G('/adjustments', <StockOps mode="adjust" />)}
          {G('/purchase-orders', <Orders kind="purchase" />)}
          {G('/sales-orders', <Orders kind="sales" />)}
          {G('/suppliers', <Suppliers />)}
          {G('/customers', <Customers />)}
          {G('/reports', <Reports />)}
          {G('/users', <Users />)}
          {G('/audit-log', <AuditLog />)}
          {G('/change-password', <ChangePassword />)}
          <Route path="/shop/*" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Shell>
  )
}

export default function App() {
  const [user, setUser] = useState(null)
  const [ready, setReady] = useState(false)
  const [dark, setDark] = useState(() => localStorage.getItem('stockroom_theme') === 'dark')
  const navigate = useNavigate()

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('stockroom_theme', dark ? 'dark' : 'light')
  }, [dark])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null)
      navigate('/login')
    })
    return () => setUnauthorizedHandler(null)
  }, [navigate])

  useEffect(() => {
    api
      .me()
      .then(setUser)
      .catch(() => {})
      .finally(() => setReady(true))
  }, [])

  if (!ready) return <div className="empty big">Starting StockRoom...</div>

  const homePath = user?.role === 'customer' ? '/shop' : '/'

  return (
    <AuthCtx.Provider value={{ user, setUser }}>
      <Suspense fallback={<Skeleton rows={6} />}>
        <Routes>
          <Route path="/login" element={user ? <Navigate to={homePath} replace /> : <Login />} />
          <Route path="/register" element={user ? <Navigate to={homePath} replace /> : <Register />} />
          <Route path="/setup" element={user ? <Navigate to={homePath} replace /> : <Setup />} />
          {user ? (
            <Route path="*" element={<AuthenticatedRoutes user={user} dark={dark} setDark={setDark} />} />
          ) : (
            <Route path="*" element={<Navigate to="/login" replace />} />
          )}
        </Routes>
      </Suspense>
    </AuthCtx.Provider>
  )
}
