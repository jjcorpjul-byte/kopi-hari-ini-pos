import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Search, Plus, Minus, Trash2, ShoppingCart, Wifi, WifiOff,
  RefreshCw, Clock, AlertCircle
} from 'lucide-react'
import api from '../lib/api'
import { fmt, fmtDateTime, stockStatus } from '../lib/fmt'
import { useAuthStore } from '../store/auth'
import { useNetworkStore } from '../store/network'
import { useCartStore } from '../store/cart'
import { useToast } from '../components/ui/Toast'
import {
  cacheProducts,
  getCachedProducts,
  cacheSettings,
  getCachedSetting,
  getPendingTransactions,
} from '../lib/db'
import Modal from '../components/ui/Modal'
import { ErrorState } from '../components/ui/States'

export default function KasirPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const { user } = useAuthStore()
  const { isOnline, pendingCount, offlineSince, isSyncing, syncQueue } = useNetworkStore()
  const {
    items: cart,
    tableLabel,
    taxPercent,
    setTableLabel,
    setTaxPercent,
    addItem,
    updateQty,
    removeItem,
    clearCart,
  } = useCartStore()

  const [rawSearch, setRawSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [activeCategory, setCategory] = useState('all')
  const [queueModalOpen, setQueueModalOpen] = useState(false)
  const [queueItems, setQueueItems] = useState([])
  const [shiftClock, setShiftClock] = useState(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  )

  // Barcode scanner detection (< 30ms between consecutive keystrokes ending with Enter)
  const scanBufferRef = useRef({ chars: '', lastTime: 0 })

  // Update shift clock every 30s
  useEffect(() => {
    const timer = setInterval(() => {
      setShiftClock(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }))
    }, 30000)
    return () => clearInterval(timer)
  }, [])

  // Local search debounce (150ms)
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(rawSearch.trim().toLowerCase()), 150)
    return () => clearTimeout(t)
  }, [rawSearch])

  // Load settings for tax_percent (cached in IndexedDB for offline)
  useEffect(() => {
    let active = true
    if (isOnline) {
      api.get('/settings')
        .then(async (res) => {
          const settings = res.data.data ?? {}
          await cacheSettings(settings)
          if (active && settings.tax_percent !== undefined) {
            setTaxPercent(Number(settings.tax_percent))
          }
        })
        .catch(async () => {
          const cached = await getCachedSetting('tax_percent', 10)
          if (active) setTaxPercent(Number(cached))
        })
    } else {
      getCachedSetting('tax_percent', 10).then((val) => {
        if (active) setTaxPercent(Number(val))
      })
    }
    return () => { active = false }
  }, [isOnline, setTaxPercent])

  // Fetch POS products (refresh every 5 minutes when online; fallback to IndexedDB when offline)
  const {
    data: products = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['pos-products', isOnline],
    queryFn: async () => {
      if (!isOnline) {
        return getCachedProducts()
      }
      try {
        const res = await api.get('/products/pos')
        const prods = res.data.data ?? []
        await cacheProducts(prods)
        return prods
      } catch (err) {
        const cached = await getCachedProducts()
        if (cached.length > 0) return cached
        throw err
      }
    },
    staleTime: 1000 * 60 * 5,
    refetchInterval: isOnline ? 1000 * 60 * 5 : false,
  })

  // Fetch categories
  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: async () => {
      try {
        const res = await api.get('/categories')
        return res.data.data ?? []
      } catch {
        // Fallback categories derived from cached products
        const map = new Map()
        products.forEach((p) => {
          if (p.category_id && p.category_name) {
            map.set(p.category_id, { id: p.category_id, name: p.category_name })
          }
        })
        return Array.from(map.values())
      }
    },
    staleTime: Infinity,
  })

  const handleAddProduct = useCallback((product) => {
    const res = addItem(product)
    if (!res.ok && res.reason) {
      toast(res.reason, 'warning')
    }
  }, [addItem, toast])

  // Barcode scanner listener: rapid typing (< 30ms/char) followed by Enter
  const handleSearchKeyDown = (e) => {
    const now = performance.now()
    const buf = scanBufferRef.current

    if (e.key === 'Enter') {
      const candidate = (rawSearch || buf.chars).trim().toUpperCase()
      if (candidate) {
        const match = products.find((p) => p.sku.toUpperCase() === candidate)
        if (match) {
          e.preventDefault()
          handleAddProduct(match)
          setRawSearch('')
          setDebouncedSearch('')
          toast(`${match.name} ditambahkan lewat pemindai`, 'success')
        }
      }
      scanBufferRef.current = { chars: '', lastTime: 0 }
      return
    }

    if (e.key.length === 1) {
      if (now - buf.lastTime < 30) {
        buf.chars += e.key
      } else {
        buf.chars = e.key
      }
      buf.lastTime = now
    }
  }

  // Local filtering (< 1ms)
  const filtered = useMemo(() => {
    return products.filter((p) => {
      const matchCat = activeCategory === 'all' || Number(p.category_id) === Number(activeCategory)
      const matchSearch =
        !debouncedSearch ||
        p.name.toLowerCase().includes(debouncedSearch) ||
        p.sku.toLowerCase().includes(debouncedSearch)
      return matchCat && matchSearch && Boolean(p.is_active)
    })
  }, [products, activeCategory, debouncedSearch])

  const subtotal = cart.reduce((s, i) => s + i.product.selling_price * i.qty, 0)
  const taxAmount = Math.round((subtotal * taxPercent) / 100)
  const total = subtotal + taxAmount
  const totalItemsCount = cart.reduce((s, i) => s + i.qty, 0)

  const openQueueModal = async () => {
    const list = await getPendingTransactions()
    setQueueItems(list)
    setQueueModalOpen(true)
  }

  const handleManualSync = async () => {
    try {
      const { accepted, failed } = await syncQueue()
      const updated = await getPendingTransactions()
      setQueueItems(updated)
      qc.invalidateQueries({ queryKey: ['pos-products'] })
      if (accepted > 0) {
        toast(`${accepted} transaksi berhasil tersinkron`, 'success')
      }
      if (failed > 0) {
        toast(`${failed} transaksi gagal disinkron. Periksa alasan di daftar antrean.`, 'error')
      }
    } catch {
      toast('Gagal menyinkronkan transaksi offline', 'error')
    }
  }

  return (
    <div className="flex flex-col gap-4 pb-24 md:pb-0">
      {/* Top POS bar */}
      <div className="card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <h1 className="font-display font-bold text-ink" style={{ fontSize: 22 }}>
              Layar Kasir
            </h1>
          </div>
          <div className="text-xs text-ink-70 flex items-center gap-3 border-l border-line pl-4">
            <span>Kasir: <strong className="text-ink">{user?.name}</strong></span>
            <span className="flex items-center gap-1 tabular">
              <Clock size={13} aria-hidden="true" />
              Shift {shiftClock} WIB
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isOnline ? (
            <span className="conn-online bg-laba-10 px-3 py-1.5 rounded-pill">
              <Wifi size={14} aria-hidden="true" />
              Online · tersinkron
            </span>
          ) : (
            <span className="conn-offline bg-offline-10 px-3 py-1.5 rounded-pill">
              <WifiOff size={14} aria-hidden="true" />
              Offline · {pendingCount} transaksi tertahan
            </span>
          )}

          {(pendingCount > 0 || !isOnline) && (
            <button
              type="button"
              onClick={openQueueModal}
              className="btn btn-secondary btn-sm gap-1.5"
            >
              <RefreshCw size={14} className={isSyncing ? 'animate-spin' : ''} aria-hidden="true" />
              Antrean ({pendingCount})
            </button>
          )}
        </div>
      </div>

      {/* Main split POS area */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* LEFT: Search, Categories, Product Grid */}
        <div className="flex-1 w-full flex flex-col gap-4">
          <div>
            <label htmlFor="pos-search" className="sr-only">Cari nama produk atau pindai barcode</label>
            <div className="relative">
              <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-45" aria-hidden="true" />
              <input
                id="pos-search"
                type="search"
                className="form-input pl-10 h-12 text-base"
                placeholder="Cari nama produk atau pindai barcode..."
                value={rawSearch}
                onChange={(e) => setRawSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                autoFocus
              />
            </div>
          </div>

          {/* Category chips */}
          <div className="flex gap-2 flex-wrap" role="tablist" aria-label="Kategori produk">
            <button
              type="button"
              role="tab"
              aria-selected={activeCategory === 'all'}
              className={`chip ${activeCategory === 'all' ? 'active' : ''}`}
              onClick={() => setCategory('all')}
            >
              Semua
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={Number(activeCategory) === Number(c.id)}
                className={`chip ${Number(activeCategory) === Number(c.id) ? 'active' : ''}`}
                onClick={() => setCategory(c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>

          {/* Product grid: 2 columns on mobile, 3 on tablet, 4 on desktop */}
          {isError ? (
            <div className="card p-6">
              <ErrorState
                message="Gagal memuat daftar produk kasir. Periksa koneksi server."
                onRetry={() => refetch()}
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
              {isLoading ? (
                Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="card p-4 flex flex-col gap-2">
                    <div className="skeleton h-4 w-3/4 rounded" />
                    <div className="skeleton h-5 w-1/2 rounded" />
                  </div>
                ))
              ) : filtered.length === 0 ? (
                <div className="col-span-full card py-12 text-center text-ink-70">
                  <ShoppingCart size={32} className="mx-auto mb-2 text-line" aria-hidden="true" />
                  <p className="text-sm font-medium">Produk tidak ditemukan</p>
                  <p className="text-xs text-ink-45 mt-1">Ubah kata kunci pencarian atau pilih kategori lain.</p>
                </div>
              ) : (
                filtered.map((p) => {
                  const isOut = parseFloat(p.stock_qty) <= 0
                  const inCart = cart.find((i) => i.product.id === p.id)
                  const status = stockStatus(p)

                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleAddProduct(p)}
                      disabled={isOut}
                      className={`card p-4 text-left flex flex-col justify-between gap-2 min-h-[104px] transition-all
                        ${isOut ? 'opacity-50 cursor-not-allowed bg-surface-2' : 'hover:shadow-card-hover hover:border-kopi/50 active:scale-[0.98]'}
                        ${inCart ? 'ring-2 ring-kopi' : ''}
                      `}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-ink leading-snug text-sm line-clamp-2">{p.name}</p>
                        {inCart && (
                          <span className="badge badge-locked flex-shrink-0">×{inCart.qty}</span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-auto">
                        <p className="font-display font-bold text-kopi tabular" style={{ fontSize: 15 }}>
                          {fmt(p.selling_price)}
                        </p>
                        {isOut && <span className={`badge ${status.cls}`}>{status.label}</span>}
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          )}
        </div>

        {/* RIGHT: Desktop/Tablet Order Panel */}
        <aside className="hidden md:flex w-full lg:w-96 flex-col flex-shrink-0">
          <div className="card flex flex-col" style={{ minHeight: 520 }}>
            <div className="px-5 py-4 border-b border-line flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <ShoppingCart size={18} className="text-kopi" aria-hidden="true" />
                  <h2 className="font-display font-semibold text-ink text-base">Pesanan</h2>
                  {cart.length > 0 && (
                    <span className="badge badge-locked">{totalItemsCount} item</span>
                  )}
                </div>
                <p className="text-ink-45 text-xs mt-0.5">
                  {tableLabel ? tableLabel : 'Tanpa nomor meja'} · Draft kasir
                </p>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={clearCart}
                  className="w-11 h-11 flex items-center justify-center rounded-control text-ink-70 hover:text-kritis hover:bg-kritis-10 transition-colors"
                  aria-label="Kosongkan keranjang"
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Cart item list */}
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-2 max-h-[340px]">
              {cart.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center py-10 gap-2">
                  <ShoppingCart size={32} className="text-line" aria-hidden="true" />
                  <p className="text-ink-70 text-sm">Keranjang masih kosong</p>
                  <p className="text-ink-45 text-xs">Ketuk kartu produk di kiri untuk menambahkan.</p>
                </div>
              ) : (
                cart.map((item) => (
                  <div key={item.product.id} className="flex items-center gap-2 py-2 border-b border-line/60">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-ink text-sm truncate">{item.product.name}</p>
                      <p className="text-ink-45 text-xs tabular">
                        {fmt(item.product.selling_price)} × {item.qty}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateQty(item.product.id, -1)}
                        className="w-11 h-11 rounded-control bg-ground flex items-center justify-center text-ink-70 hover:bg-line transition-colors"
                        aria-label={`Kurangi jumlah ${item.product.name}`}
                      >
                        <Minus size={14} aria-hidden="true" />
                      </button>
                      <span className="w-7 text-center font-semibold text-sm tabular">{item.qty}</span>
                      <button
                        type="button"
                        onClick={() => {
                          const res = updateQty(item.product.id, 1)
                          if (!res.ok && res.reason) toast(res.reason, 'warning')
                        }}
                        className="w-11 h-11 rounded-control bg-ground flex items-center justify-center text-ink-70 hover:bg-line transition-colors"
                        aria-label={`Tambah jumlah ${item.product.name}`}
                      >
                        <Plus size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeItem(item.product.id)}
                        className="w-11 h-11 flex items-center justify-center rounded-control text-ink-45 hover:text-kritis hover:bg-kritis-10 transition-colors"
                        aria-label={`Hapus ${item.product.name}`}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Order summary & proceed */}
            <div className="p-4 border-t border-line flex flex-col gap-3">
              <div>
                <label htmlFor="table-label" className="form-label">Label Meja</label>
                <input
                  id="table-label"
                  type="text"
                  className="form-input"
                  placeholder="Contoh: Meja 3"
                  value={tableLabel}
                  onChange={(e) => setTableLabel(e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1 text-sm">
                <div className="flex justify-between text-ink-70">
                  <span>Subtotal</span>
                  <span className="tabular">{fmt(subtotal)}</span>
                </div>
                <div className="flex justify-between text-ink-70">
                  <span>Pajak ({taxPercent}%)</span>
                  <span className="tabular">{fmt(taxAmount)}</span>
                </div>
                <div className="flex justify-between font-bold text-ink text-base border-t border-line pt-2 mt-1">
                  <span>Total</span>
                  <span className="tabular font-display">{fmt(total)}</span>
                </div>
              </div>

              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => navigate('/kasir/bayar')}
                className="btn btn-primary btn-lg w-full"
              >
                Lanjut Bayar →
              </button>
              <p className="text-center text-ink-45 text-xs">
                Stok terpotong otomatis setelah pembayaran berhasil
              </p>
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile sticky bottom order bar */}
      {cart.length > 0 && (
        <div className="md:hidden fixed bottom-0 inset-x-0 bg-surface border-t border-line px-4 py-3 z-20 flex items-center justify-between gap-3 shadow-modal">
          <div>
            <p className="text-xs text-ink-70 font-semibold">{totalItemsCount} item di pesanan</p>
            <p className="font-display font-bold text-ink text-lg tabular">{fmt(total)}</p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/kasir/bayar')}
            className="btn btn-primary px-6"
          >
            Bayar {fmt(total)}
          </button>
        </div>
      )}

      {/* Offline Queue Modal */}
      <Modal
        open={queueModalOpen}
        onClose={() => setQueueModalOpen(false)}
        title="Antrean Transaksi Offline"
        size="lg"
      >
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="card p-4 bg-offline-10 border-offline/20">
              <p className="stat-card-label text-offline">Menunggu Sinkron</p>
              <p className="stat-card-value text-offline mt-1">{queueItems.length}</p>
            </div>
            <div className="card p-4">
              <p className="stat-card-label">Nilai Tertahan</p>
              <p className="stat-card-value text-ink mt-1">
                {fmt(queueItems.reduce((sum, tx) => sum + (tx.estimated_total || 0), 0))}
              </p>
            </div>
            <div className="card p-4">
              <p className="stat-card-label">Mulai Offline</p>
              <p className="font-display font-bold text-ink mt-1 text-base">
                {offlineSince ? fmtDateTime(offlineSince) : '-'}
              </p>
            </div>
          </div>

          <div className="table-wrapper">
            <table className="table">
              <thead>
                <tr>
                  <th>ID Sementara</th>
                  <th>Waktu</th>
                  <th className="text-right">Total</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {queueItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-center text-ink-45 py-8">
                      Tidak ada transaksi tertahan di perangkat ini.
                    </td>
                  </tr>
                ) : (
                  queueItems.map((tx) => (
                    <tr key={tx.id}>
                      <td className="font-mono text-xs text-ink">{tx.temp_invoice_no}</td>
                      <td className="text-sm text-ink-70">{fmtDateTime(tx.occurred_at)}</td>
                      <td className="text-right tabular font-semibold">{fmt(tx.estimated_total)}</td>
                      <td>
                        {tx.status === 'failed' ? (
                          <div className="flex flex-col gap-1">
                            <span className="badge badge-habis">
                              <AlertCircle size={12} aria-hidden="true" /> Gagal
                            </span>
                            {tx.error_reason && (
                              <span className="text-xs text-kritis">{tx.error_reason}</span>
                            )}
                          </div>
                        ) : (
                          <span className="badge badge-offline">Menunggu sinkron</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setQueueModalOpen(false)} className="btn btn-secondary">
              Tutup
            </button>
            <button
              type="button"
              onClick={handleManualSync}
              disabled={!isOnline || queueItems.length === 0 || isSyncing}
              className="btn btn-primary gap-2"
            >
              <RefreshCw size={15} className={isSyncing ? 'animate-spin' : ''} aria-hidden="true" />
              {isSyncing ? 'Menyinkronkan…' : 'Sinkronkan Sekarang'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
