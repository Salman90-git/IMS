import { useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { api } from '../../api'
import { initials, useAuth } from '../../App.jsx'
import Icon from '../../Icon.jsx'
import { useCart } from '../../shopCart.jsx'

export default function ShopLayout({ children, dark, setDark }) {
  const { user, setUser } = useAuth()
  const { itemCount, clearCart } = useCart()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)

  const onSearch = (e) => {
    e.preventDefault()
    const q = search.trim()
    navigate(q ? `/shop?q=${encodeURIComponent(q)}` : '/shop')
  }

  const logout = async () => {
    clearCart()
    try {
      await api.logout()
    } finally {
      setUser(null)
      navigate('/login')
    }
  }

  return (
    <div className="shop-shell">
      <header className="shop-topbar no-print">
        <div className="shop-bar-left">
          <Link to="/shop" className="brand shop-brand">
            <span className="logo">S</span>
            <span>StockRoom</span>
          </Link>
          <form onSubmit={onSearch} className="shop-search" role="search">
            <input
              type="search"
              placeholder="Search catalog by name or SKU..."
              aria-label="Search shop catalog"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </form>
        </div>

        <nav className="shop-nav" aria-label="Customer navigation">
          <NavLink to="/shop" end className={({ isActive }) => `shop-nav-link ${isActive ? 'active' : ''}`}>
            Catalog
          </NavLink>
          <NavLink to="/shop/orders" className={({ isActive }) => `shop-nav-link ${isActive ? 'active' : ''}`}>
            My orders
          </NavLink>
          <NavLink to="/shop/cart" className="shop-cart-btn" aria-label={`Shopping cart (${itemCount} items)`}>
            <Icon name="cart" size={18} />
            <span>Cart</span>
            {itemCount > 0 && <i>{itemCount}</i>}
          </NavLink>
          <button
            type="button"
            className="bell iconbtn"
            onClick={() => setDark(!dark)}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={dark ? 'Light mode' : 'Dark mode'}
          >
            <Icon name={dark ? 'sun' : 'moon'} />
          </button>

          <div className="account-menu">
            <button
              type="button"
              className="account-trigger"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => setMenuOpen((v) => !v)}
            >
              <span className="avatar sm">{initials(user.full_name || user.username)}</span>
              <span className="account-name">{user.full_name || user.username}</span>
            </button>
            {menuOpen && (
              <div className="account-dropdown" role="menu" onMouseLeave={() => setMenuOpen(false)}>
                <Link to="/shop/profile" role="menuitem" onClick={() => setMenuOpen(false)}>
                  <Icon name="user" size={15} /> Profile
                </Link>
                <Link to="/shop/change-password" role="menuitem" onClick={() => setMenuOpen(false)}>
                  <Icon name="key" size={15} /> Change password
                </Link>
                <button type="button" role="menuitem" onClick={logout}>
                  Log out
                </button>
              </div>
            )}
          </div>
        </nav>
      </header>
      <main className="shop-main">{children}</main>
    </div>
  )
}
