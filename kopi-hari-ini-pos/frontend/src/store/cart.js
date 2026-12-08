import { create } from 'zustand'

export const useCartStore = create((set, get) => ({
  items: [],
  tableLabel: '',
  taxPercent: 10,

  setTaxPercent: (taxPercent) => set({ taxPercent: Number(taxPercent) || 0 }),

  setTableLabel: (tableLabel) => set({ tableLabel }),

  addItem: (product) => {
    const stock = parseFloat(product.stock_qty ?? 0)
    if (stock <= 0) return { ok: false, reason: 'Stok produk ini habis' }

    const existing = get().items.find((i) => i.product.id === product.id)
    if (existing) {
      const nextQty = existing.qty + 1
      if (nextQty > stock) {
        return { ok: false, reason: `Stok ${product.name} tidak mencukupi (tersisa ${stock})` }
      }
      set({
        items: get().items.map((i) =>
          i.product.id === product.id ? { ...i, qty: nextQty } : i
        ),
      })
      return { ok: true }
    }

    set({ items: [...get().items, { product, qty: 1 }] })
    return { ok: true }
  },

  updateQty: (productId, delta) => {
    const target = get().items.find((i) => i.product.id === productId)
    if (!target) return { ok: true }

    const nextQty = target.qty + delta
    const stock = parseFloat(target.product.stock_qty ?? 0)
    if (delta > 0 && nextQty > stock) {
      return { ok: false, reason: `Stok ${target.product.name} tidak mencukupi (tersisa ${stock})` }
    }

    set({
      items: get().items
        .map((i) => (i.product.id === productId ? { ...i, qty: nextQty } : i))
        .filter((i) => i.qty > 0),
    })
    return { ok: true }
  },

  removeItem: (productId) => {
    set({ items: get().items.filter((i) => i.product.id !== productId) })
  },

  clearCart: () => set({ items: [], tableLabel: '' }),
}))
