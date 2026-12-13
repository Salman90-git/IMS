import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import Login from './pages/Login.jsx'
import Register from './pages/Register.jsx'
import Setup from './pages/Setup.jsx'
import Users from './pages/Users.jsx'
import Products from './pages/Products.jsx'
import ShopCart from './pages/shop/ShopCart.jsx'
import { AuthCtx, AuthenticatedRoutes } from './App.jsx'
import { CartProvider, useCart } from './shopCart.jsx'
import ShopLayout from './pages/shop/ShopLayout.jsx'
import { api } from './api'

describe('StockRoom Frontend Components', () => {
  const staffAuth = {
    user: { username: 'manager', full_name: 'Ayesha Khan', role: 'manager', warehouse: 'Karachi Main' },
    setUser: vi.fn(),
  }

  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('renders accessible 5-card role picker including Customer, remembers choice, and toggles password', () => {
    render(
      <AuthCtx.Provider value={staffAuth}>
        <MemoryRouter>
          <Login />
        </MemoryRouter>
      </AuthCtx.Provider>,
    )

    const group = screen.getByRole('radiogroup', { name: /Choose your role/i })
    expect(group).toBeInTheDocument()
    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(5)
    expect(screen.getByRole('radio', { name: /Admin/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Manager/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Warehouse staff/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Viewer/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Customer/i })).toBeInTheDocument()

    // Select Customer card
    fireEvent.click(screen.getByRole('radio', { name: /Customer/i }))
    expect(screen.getByRole('heading', { name: 'Sign in as Customer' })).toBeInTheDocument()
    expect(localStorage.getItem('stockroom_last_role')).toBe('customer')

    const pwInput = screen.getByLabelText(/Password/i)
    expect(pwInput).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(pwInput).toHaveAttribute('type', 'text')

    // Change role returns to 5 cards
    fireEvent.click(screen.getByRole('button', { name: 'Change role' }))
    expect(screen.getAllByRole('radio')).toHaveLength(5)
  })

  it('validates customer registration and excludes Admin/staff from customer signup', async () => {
    vi.spyOn(api, 'registerOptions').mockResolvedValue({ ok: true, warehouses: ['Karachi Main', 'Lahore'] })
    const custSpy = vi.spyOn(api, 'registerCustomer').mockResolvedValue({
      username: 'zainab',
      full_name: 'Zainab Raza',
      role: 'customer',
      customer_id: 9,
    })

    render(
      <AuthCtx.Provider value={staffAuth}>
        <MemoryRouter>
          <Register />
        </MemoryRouter>
      </AuthCtx.Provider>,
    )

    // Default mode is Customer account (instant): no role selector at all
    expect(screen.queryByLabelText(/Requested role/i)).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: 'Zainab Raza' } })
    fireEvent.change(screen.getByLabelText(/Username/i), { target: { value: 'zainab' } })
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: 'Zainab@StockRoom.PK' } })
    fireEvent.change(screen.getByLabelText(/^Password/i), { target: { value: 'weak' } })
    fireEvent.change(screen.getByLabelText(/Confirm password/i), { target: { value: 'weak' } })
    fireEvent.click(screen.getByRole('button', { name: /Create customer account/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 8 characters/i)

    // Valid password submits registerCustomer with lowercased email
    fireEvent.change(screen.getByLabelText(/^Password/i), { target: { value: 'StrongPass9' } })
    fireEvent.change(screen.getByLabelText(/Confirm password/i), { target: { value: 'StrongPass9' } })
    fireEvent.click(screen.getByRole('button', { name: /Create customer account/i }))

    await waitFor(() => expect(custSpy).toHaveBeenCalledTimes(1))
    expect(custSpy.mock.calls[0][0].email).toBe('zainab@stockroom.pk')

    // Switching to Staff access request still excludes Admin
    fireEvent.click(screen.getByRole('radio', { name: /Staff access request/i }))
    const roleSelect = screen.getByLabelText(/Requested role/i)
    expect(Array.from(roleSelect.options).map((o) => o.value)).toEqual(['manager', 'warehouse_staff', 'viewer'])
  })

  it('updates cart quantities, computes preview from catalog prices, and never sends prices', async () => {
    const custAuth = {
      user: { user_id: 2, username: 'customer', full_name: 'Imran Raza', role: 'customer', customer_id: 2 },
      setUser: vi.fn(),
    }
    localStorage.setItem(
      'stockroom_cart_2',
      JSON.stringify([
        { product_id: 1, qty: 2 },
        { product_id: 2, qty: 1 },
      ]),
    )
    vi.spyOn(api, 'shopProducts').mockResolvedValue({
      items: [
        {
          id: 1,
          sku: 'SKU-1001',
          name: 'Steel Bolt M8',
          selling_price: 45,
          availability: 'In stock',
          stock_display: '10+',
          in_stock: true,
        },
        {
          id: 2,
          sku: 'SKU-1002',
          name: 'Copper Wire 2mm',
          selling_price: 320,
          availability: 'Low stock',
          stock_display: '10+',
          in_stock: true,
        },
      ],
      total: 2,
      page: 1,
      per_page: 48,
    })
    const placeSpy = vi.spyOn(api, 'shopPlaceOrder').mockResolvedValue({
      id: 55,
      no: 'SO-2026-0055',
      status: 'Draft',
      total_amount: 500,
    })

    render(
      <AuthCtx.Provider value={custAuth}>
        <MemoryRouter>
          <CartProvider>
            <ShopCart />
          </CartProvider>
        </MemoryRouter>
      </AuthCtx.Provider>,
    )

    await waitFor(() => expect(screen.getByText('Steel Bolt M8')).toBeInTheDocument())
    // 2*45 + 1*320 = 410
    expect(screen.getByText('PKR 410')).toBeInTheDocument()

    // Change Steel Bolt qty from 2 -> 4 => 4*45 + 320 = 500
    fireEvent.change(screen.getByLabelText('Quantity for Steel Bolt M8'), { target: { value: '4' } })
    expect(screen.getByText('PKR 500')).toBeInTheDocument()

    // Confirm and place order: payload must contain ONLY product_id and qty (never price)
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }))
    fireEvent.click(await screen.findByRole('button', { name: /Confirm & place order/i }))

    await waitFor(() => expect(placeSpy).toHaveBeenCalledTimes(1))
    expect(placeSpy).toHaveBeenCalledWith([
      { product_id: 1, qty: 4 },
      { product_id: 2, qty: 1 },
    ])
    expect(await screen.findByText('SO-2026-0055')).toBeInTheDocument()
  })

  it('isolates cart in localStorage per user_id and clears it on logout', async () => {
    vi.spyOn(api, 'logout').mockResolvedValue({ ok: true })
    function CartProbe() {
      const { itemCount, addItem } = useCart()
      return (
        <div>
          <span data-testid="cart-count">{itemCount}</span>
          <button type="button" onClick={() => addItem(1, 2)}>
            Add sample
          </button>
        </div>
      )
    }

    const userA = { user_id: 10, username: 'custA', full_name: 'Customer A', role: 'customer', customer_id: 10 }
    const userB = { user_id: 20, username: 'custB', full_name: 'Customer B', role: 'customer', customer_id: 20 }

    const { rerender } = render(
      <AuthCtx.Provider value={{ user: userA, setUser: vi.fn() }}>
        <MemoryRouter>
          <CartProvider>
            <ShopLayout dark={false} setDark={vi.fn()}>
              <CartProbe />
            </ShopLayout>
          </CartProvider>
        </MemoryRouter>
      </AuthCtx.Provider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Add sample' }))
    expect(screen.getByTestId('cart-count')).toHaveTextContent('2')
    expect(localStorage.getItem('stockroom_cart_10')).toContain('"product_id":1')

    rerender(
      <AuthCtx.Provider value={{ user: userB, setUser: vi.fn() }}>
        <MemoryRouter>
          <CartProvider>
            <ShopLayout dark={false} setDark={vi.fn()}>
              <CartProbe />
            </ShopLayout>
          </CartProvider>
        </MemoryRouter>
      </AuthCtx.Provider>,
    )
    await waitFor(() => expect(screen.getByTestId('cart-count')).toHaveTextContent('0'))
    expect(localStorage.getItem('stockroom_cart_20')).toBeNull()

    rerender(
      <AuthCtx.Provider value={{ user: userA, setUser: vi.fn() }}>
        <MemoryRouter>
          <CartProvider>
            <ShopLayout dark={false} setDark={vi.fn()}>
              <CartProbe />
            </ShopLayout>
          </CartProvider>
        </MemoryRouter>
      </AuthCtx.Provider>,
    )
    await waitFor(() => expect(screen.getByTestId('cart-count')).toHaveTextContent('2'))

    fireEvent.click(screen.getByRole('button', { name: /Customer A/i }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Log out' }))
    await waitFor(() => expect(localStorage.getItem('stockroom_cart_10')).toBeNull())
  })

  it('enforces bidirectional route guards between customer /shop and staff routes', async () => {
    // 1. Customer hitting /users must be redirected to /shop
    const customerUser = { username: 'customer', full_name: 'Imran Raza', role: 'customer', customer_id: 2 }
    vi.spyOn(api, 'shopCategories').mockResolvedValue(['Hardware'])
    vi.spyOn(api, 'shopProducts').mockResolvedValue({ items: [], total: 0, page: 1, per_page: 12 })

    const { unmount } = render(
      <AuthCtx.Provider value={{ user: customerUser, setUser: vi.fn() }}>
        <MemoryRouter initialEntries={['/users']}>
          <AuthenticatedRoutes user={customerUser} dark={false} setDark={vi.fn()} />
        </MemoryRouter>
      </AuthCtx.Provider>,
    )
    expect(await screen.findByText('Product Catalog')).toBeInTheDocument()
    expect(screen.queryByText('What each role can do')).not.toBeInTheDocument()
    unmount()

    // 2. Staff hitting /shop must be redirected to / (Dashboard)
    const staffUser = { username: 'manager', full_name: 'Ayesha Khan', role: 'manager', warehouse: 'Karachi Main' }
    vi.spyOn(api, 'alerts').mockResolvedValue([])
    vi.spyOn(api, 'dashboard').mockResolvedValue({
      summary: { products: 8, stock_value: 1000, low_stock: 1, pending_orders: 2 },
      sales: [],
      warehouses: [],
      reorder: [],
      movements: [],
    })

    render(
      <AuthCtx.Provider value={{ user: staffUser, setUser: vi.fn() }}>
        <MemoryRouter initialEntries={['/shop']}>
          <AuthenticatedRoutes user={staffUser} dark={false} setDark={vi.fn()} />
        </MemoryRouter>
      </AuthCtx.Provider>,
    )
    expect(await screen.findByText(/Ayesha/)).toBeInTheDocument()
    expect(screen.queryByText('Product Catalog')).not.toBeInTheDocument()
  })

  it('loads products and filters by search query', async () => {
    vi.spyOn(api, 'products').mockResolvedValue([
      {
        id: 1,
        sku: 'SKU-1001',
        name: 'Steel Bolt M8',
        category: 'Hardware',
        qty: 120,
        stock: { 'Karachi Main': 70, Lahore: 30, Islamabad: 20 },
        reorder: 50,
        price: 45,
        cost: 30,
      },
      {
        id: 2,
        sku: 'SKU-1002',
        name: 'Copper Wire 2mm',
        category: 'Electrical',
        qty: 18,
        stock: { 'Karachi Main': 10, Lahore: 5, Islamabad: 3 },
        reorder: 40,
        price: 320,
        cost: 240,
      },
    ])

    render(
      <AuthCtx.Provider value={staffAuth}>
        <MemoryRouter>
          <Products />
        </MemoryRouter>
      </AuthCtx.Provider>,
    )

    await waitFor(() => expect(screen.getByText('Steel Bolt M8')).toBeInTheDocument())
    expect(screen.getByText('Copper Wire 2mm')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'Copper' } })
    expect(screen.queryByText('Steel Bolt M8')).not.toBeInTheDocument()
    expect(screen.getByText('Copper Wire 2mm')).toBeInTheDocument()
  })

  it('hides Create an account on the Admin role card and shows admin-creation note', async () => {
    vi.spyOn(api, 'registerOptions').mockResolvedValue({ ok: true, warehouses: ['Karachi Main'], setup_needed: false })
    render(
      <AuthCtx.Provider value={{ user: null, setUser: vi.fn() }}>
        <MemoryRouter>
          <Login />
        </MemoryRouter>
      </AuthCtx.Provider>,
    )

    fireEvent.click(screen.getByRole('radio', { name: /Admin/i }))
    expect(await screen.findByRole('heading', { name: 'Sign in as Admin' })).toBeInTheDocument()
    expect(screen.queryByText('Create an account')).not.toBeInTheDocument()
    expect(screen.getByText('Admin accounts are created by an existing admin.')).toBeInTheDocument()
  })

  it('handles /setup first-admin creation and redirects when setup is already complete', async () => {
    // When setupStatus fails (404), /setup redirects to /login
    vi.spyOn(api, 'setupStatus').mockRejectedValueOnce(new Error('Initial admin setup is already complete.'))
    const { unmount } = render(
      <AuthCtx.Provider value={{ user: null, setUser: vi.fn() }}>
        <MemoryRouter initialEntries={['/setup']}>
          <Routes>
            <Route path="/setup" element={<Setup />} />
            <Route path="/login" element={<div>Login Page</div>} />
          </Routes>
        </MemoryRouter>
      </AuthCtx.Provider>,
    )
    expect(await screen.findByText('Login Page')).toBeInTheDocument()
    unmount()

    // When setupStatus succeeds, renders Create the first admin and submits
    vi.spyOn(api, 'setupStatus').mockResolvedValueOnce({ setup_needed: true })
    const setupSpy = vi.spyOn(api, 'setupFirstAdmin').mockResolvedValueOnce({
      user_id: 1,
      username: 'firstadm',
      full_name: 'First Admin',
      role: 'admin',
    })
    const setUser = vi.fn()

    render(
      <AuthCtx.Provider value={{ user: null, setUser }}>
        <MemoryRouter initialEntries={['/setup']}>
          <Setup />
        </MemoryRouter>
      </AuthCtx.Provider>,
    )

    expect(await screen.findByRole('heading', { name: 'Create the first admin' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: 'First Admin' } })
    fireEvent.change(screen.getByLabelText(/^Username/i), { target: { value: 'firstadm' } })
    fireEvent.change(screen.getByLabelText(/^Email/i), { target: { value: 'first@stockroom.pk' } })
    fireEvent.change(screen.getByLabelText(/^Password/i), { target: { value: 'FirstAdm9' } })
    fireEvent.change(screen.getByLabelText(/Confirm password/i), { target: { value: 'FirstAdm9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create first admin' }))

    await waitFor(() => expect(setupSpy).toHaveBeenCalled())
    expect(setUser).toHaveBeenCalledWith(expect.objectContaining({ role: 'admin', username: 'firstadm' }))
  })

  it('requires re-entering admin password in Users modal when adding an admin', async () => {
    vi.spyOn(api, 'users').mockResolvedValue([])
    vi.spyOn(api, 'pendingUsers').mockResolvedValue([])
    vi.spyOn(api, 'warehouseNames').mockResolvedValue(['Karachi Main'])
    const saveSpy = vi.spyOn(api, 'saveUser').mockResolvedValue({ ok: true, id: 9 })

    render(
      <AuthCtx.Provider value={{ user: { username: 'admin', full_name: 'Admin', role: 'admin' }, setUser: vi.fn() }}>
        <MemoryRouter>
          <Users />
        </MemoryRouter>
      </AuthCtx.Provider>,
    )

    fireEvent.click(await screen.findByRole('button', { name: /Add user/i }))
    expect(screen.queryByLabelText(/Confirm your admin password/i)).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/^Role$/i), { target: { value: 'admin' } })
    expect(screen.getByLabelText(/Confirm your admin password/i)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: 'Co Admin' } })
    fireEvent.change(screen.getByLabelText(/^Username$/i), { target: { value: 'coadmin' } })
    fireEvent.change(screen.getByLabelText(/^Email$/i), { target: { value: 'co@stockroom.pk' } })
    fireEvent.change(screen.getByLabelText(/^Password$/i), { target: { value: 'CoAdmin99' } })
    fireEvent.change(screen.getByLabelText(/Confirm your admin password/i), { target: { value: 'Admin@123' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add user' }))

    await waitFor(() =>
      expect(saveSpy).toHaveBeenCalledWith(expect.objectContaining({ role: 'admin', admin_password: 'Admin@123' })),
    )
  })
})
