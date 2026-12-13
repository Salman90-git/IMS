import { createContext, useContext, useEffect, useState } from 'react'
import { useAuth } from './App.jsx'

const CartCtx = createContext(null)

export function cartStorageKey(user) {
  const id = user?.user_id || user?.username || 'anon'
  return `stockroom_cart_${id}`
}

function readStoredCart(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .filter((i) => i && Number.isInteger(+i.product_id) && +i.qty >= 1)
      .map((i) => ({ product_id: +i.product_id, qty: Math.min(100, +i.qty) }))
  } catch {
    return []
  }
}

export function CartProvider({ children }) {
  const { user } = useAuth()
  const key = cartStorageKey(user)
  // Cart stores ONLY { product_id, qty } keyed per user_id — prices are always re-fetched from server.
  const [items, setItems] = useState(() => readStoredCart(key))

  useEffect(() => {
    setItems(readStoredCart(key))
  }, [key])

  useEffect(() => {
    try {
      if (items.length) localStorage.setItem(key, JSON.stringify(items))
      else localStorage.removeItem(key)
    } catch {
      // Ignore storage errors
    }
  }, [items, key])

  const addItem = (productId, qty = 1) => {
    const q = Math.max(1, Math.min(100, +qty || 1))
    setItems((prev) => {
      const existing = prev.find((i) => i.product_id === +productId)
      if (existing) {
        return prev.map((i) => (i.product_id === +productId ? { ...i, qty: Math.min(100, i.qty + q) } : i))
      }
      if (prev.length >= 20) return prev
      return [...prev, { product_id: +productId, qty: q }]
    })
  }

  const updateQty = (productId, qty) => {
    const q = Math.max(1, Math.min(100, +qty || 1))
    setItems((prev) => prev.map((i) => (i.product_id === +productId ? { ...i, qty: q } : i)))
  }

  const removeItem = (productId) => {
    setItems((prev) => prev.filter((i) => i.product_id !== +productId))
  }

  const clearCart = () => {
    setItems([])
    try {
      localStorage.removeItem(key)
    } catch {
      // Ignore storage errors
    }
  }

  const itemCount = items.reduce((a, i) => a + i.qty, 0)

  return (
    <CartCtx.Provider value={{ items, itemCount, addItem, updateQty, removeItem, clearCart }}>
      {children}
    </CartCtx.Provider>
  )
}

export const useCart = () => useContext(CartCtx)
