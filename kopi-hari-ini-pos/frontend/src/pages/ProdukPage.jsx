import React, { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Search, Edit2, Power, Package, Upload, Truck } from 'lucide-react'
import api from '../lib/api'
import { fmt, fmtQty, pct, stockStatus } from '../lib/fmt'
import { useToast } from '../components/ui/Toast'
import Modal from '../components/ui/Modal'
import { CardSkeleton, TableSkeleton, EmptyState, ErrorState } from '../components/ui/States'

export default function ProdukPage() {
  const qc = useQueryClient()
  const toast = useToast()
  const navigate = useNavigate()

  const [search, setSearch] = useState('')
  const [catFilter, setCatFilter] = useState('')
  const [stockFilter, setStockFilter] = useState('')
  const [page, setPage] = useState(1)
  const [modalOpen, setModalOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [editProduct, setEditProduct] = useState(null)

  const { data: resData, isLoading, isError, refetch } = useQuery({
    queryKey: ['products', search, catFilter, stockFilter, page],
    queryFn: () => {
      const params = new URLSearchParams()
      if (search.trim()) params.set('search', search.trim())
      if (catFilter) params.set('category_id', catFilter)
      if (stockFilter) params.set('status', stockFilter)
      params.set('page', String(page))
      return api.get(`/products?${params.toString()}`).then((r) => r.data)
    },
  })

  const products = resData?.data ?? []
  const meta = resData?.meta ?? {}
  const counts = meta.counts ?? { total_sku: 0, aman: 0, menipis: 0, habis: 0 }

  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get('/categories').then((r) => r.data.data ?? []),
    staleTime: Infinity,
  })

  const toggleMutation = useMutation({
    mutationFn: ({ id, is_active }) => api.put(`/products/${id}`, { is_active }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] })
      toast('Status produk diperbarui', 'success')
    },
    onError: () => toast('Gagal memperbarui status produk', 'error'),
  })

  const openNew = () => {
    setEditProduct(null)
    setModalOpen(true)
  }
  const openEdit = (p) => {
    setEditProduct(p)
    setModalOpen(true)
  }

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      <div className="page-header mb-0">
        <div>
          <h1 className="page-title">Master Data Produk</h1>
          <p className="text-sm text-ink-70 mt-0.5">Kelola katalog menu, harga jual, dan stok persediaan</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setImportOpen(true)} className="btn btn-secondary gap-2">
            <Upload size={16} aria-hidden="true" /> Impor CSV
          </button>
          <button type="button" onClick={openNew} className="btn btn-primary gap-2">
            <Plus size={16} aria-hidden="true" /> Produk baru
          </button>
        </div>
      </div>

      {/* 4 Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {isLoading && !resData ? (
          Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} />)
        ) : (
          <>
            <div className="stat-card">
              <p className="stat-card-label">Total SKU</p>
              <p className="stat-card-value text-ink mt-1">{counts.total_sku}</p>
            </div>
            <div className="stat-card">
              <p className="stat-card-label">Stok Aman</p>
              <p className="stat-card-value text-laba mt-1">{counts.aman}</p>
            </div>
            <div className="stat-card">
              <p className="stat-card-label">Stok Menipis</p>
              <p className="stat-card-value text-perhatian mt-1">{counts.menipis}</p>
            </div>
            <div className="stat-card">
              <p className="stat-card-label">Stok Habis</p>
              <p className="stat-card-value text-kritis mt-1">{counts.habis}</p>
            </div>
          </>
        )}
      </div>

      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-45" aria-hidden="true" />
          <label htmlFor="product-search" className="sr-only">Cari nama atau SKU</label>
          <input
            id="product-search"
            type="search"
            className="form-input pl-9"
            placeholder="Cari nama produk atau SKU…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
        </div>
        <label htmlFor="product-category" className="sr-only">Filter kategori</label>
        <select
          id="product-category"
          className="form-select"
          value={catFilter}
          onChange={(e) => {
            setCatFilter(e.target.value)
            setPage(1)
          }}
          style={{ width: 190 }}
        >
          <option value="">Semua Kategori</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <label htmlFor="product-status" className="sr-only">Filter status stok</label>
        <select
          id="product-status"
          className="form-select"
          value={stockFilter}
          onChange={(e) => {
            setStockFilter(e.target.value)
            setPage(1)
          }}
          style={{ width: 170 }}
        >
          <option value="">Semua Status</option>
          <option value="aman">Stok aman</option>
          <option value="menipis">Stok menipis</option>
          <option value="habis">Stok habis</option>
        </select>
      </div>

      {/* Table */}
      <div className="table-wrapper bg-surface">
        {isError ? (
          <ErrorState message="Gagal memuat master data produk." onRetry={() => refetch()} />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Produk</th>
                <th>SKU</th>
                <th className="text-right">Stok</th>
                <th className="text-right">HPP</th>
                <th className="text-right">Harga Jual</th>
                <th className="text-right">Margin</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <TableSkeleton rows={8} cols={8} />
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <EmptyState
                      icon={Package}
                      title="Produk tidak ditemukan"
                      message="Coba ubah filter pencarian atau tambah produk baru."
                    />
                  </td>
                </tr>
              ) : (
                products.map((p) => {
                  const status = stockStatus(p)
                  const isOut = parseFloat(p.stock_qty) <= 0
                  return (
                    <tr key={p.id}>
                      <td>
                        <p className="font-medium text-ink">{p.name}</p>
                        <p className="text-xs text-ink-45">{p.category_name || '-'}</p>
                        {!p.is_active && <span className="badge badge-draft mt-1">Nonaktif</span>}
                      </td>
                      <td>
                        <span className="text-ink-70 text-xs font-mono">{p.sku}</span>
                      </td>
                      <td className="text-right tabular">{fmtQty(p.stock_qty, p.unit)}</td>
                      <td className="text-right tabular text-ink-45">{fmt(p.current_cost)}</td>
                      <td className="text-right tabular font-semibold text-ink">{fmt(p.selling_price)}</td>
                      <td className="text-right tabular text-laba font-semibold">{pct(p.margin_percent)}</td>
                      <td>
                        <span className={`badge ${status.cls}`}>{status.label}</span>
                      </td>
                      <td>
                        <div className="flex items-center gap-2">
                          {isOut ? (
                            <button
                              type="button"
                              onClick={() => navigate(`/stok/restock?product_id=${p.id}`)}
                              className="btn btn-primary btn-sm gap-1.5"
                            >
                              <Truck size={14} aria-hidden="true" /> Restock
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEdit(p)}
                              className="btn btn-secondary btn-sm gap-1.5"
                            >
                              <Edit2 size={14} aria-hidden="true" /> Edit
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleMutation.mutate({ id: p.id, is_active: !p.is_active })}
                            className={`btn btn-sm ${p.is_active ? 'btn-ghost text-ink-70' : 'btn-secondary text-laba'}`}
                            aria-label={p.is_active ? `Nonaktifkan ${p.name}` : `Aktifkan ${p.name}`}
                            title={p.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                          >
                            <Power size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      {meta.last_page > 1 && (
        <div className="flex items-center justify-between text-sm text-ink-70">
          <span>
            Halaman {meta.current_page} dari {meta.last_page} ({meta.total} produk)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="btn btn-secondary btn-sm"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= meta.last_page}
              onClick={() => setPage((p) => p + 1)}
              className="btn btn-secondary btn-sm"
            >
              Berikutnya
            </button>
          </div>
        </div>
      )}

      {/* Product Form Modal */}
      <ProductFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        product={editProduct}
        categories={categories}
        onSuccess={() => {
          setModalOpen(false)
          qc.invalidateQueries({ queryKey: ['products'] })
        }}
      />

      {/* CSV Import Modal */}
      <CsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onSuccess={() => {
          setImportOpen(false)
          qc.invalidateQueries({ queryKey: ['products'] })
        }}
      />
    </div>
  )
}

function ProductFormModal({ open, onClose, product, categories, onSuccess }) {
  const toast = useToast()
  const [errorMsg, setErrorMsg] = useState('')
  const [form, setForm] = useState({
    category_id: '',
    sku: '',
    name: '',
    unit: 'pcs',
    selling_price: '',
    initial_cost: '',
    initial_stock: '',
    low_stock_threshold: 10,
    is_active: true,
  })

  useEffect(() => {
    setErrorMsg('')
    setForm({
      category_id: product?.category_id ?? '',
      sku: product?.sku ?? '',
      name: product?.name ?? '',
      unit: product?.unit ?? 'pcs',
      selling_price: product?.selling_price ?? '',
      initial_cost: product?.current_cost ?? '',
      initial_stock: '',
      low_stock_threshold: product?.low_stock_threshold ?? 10,
      is_active: product?.is_active ?? true,
    })
  }, [product, open])

  const mutation = useMutation({
    mutationFn: (data) =>
      product ? api.put(`/products/${product.id}`, data) : api.post('/products', data),
    onSuccess: () => {
      toast(product ? 'Produk diperbarui' : 'Produk ditambahkan', 'success')
      onSuccess()
    },
    onError: (err) => {
      const msg = err?.response?.data?.message ?? 'Gagal menyimpan produk'
      setErrorMsg(msg)
      toast(msg, 'error')
    },
  })

  const handleSubmit = (e) => {
    e.preventDefault()
    setErrorMsg('')
    const payload = {
      category_id: parseInt(form.category_id, 10),
      sku: form.sku.trim().toUpperCase(),
      name: form.name.trim(),
      unit: form.unit,
      selling_price: parseInt(form.selling_price, 10),
      low_stock_threshold: parseFloat(form.low_stock_threshold || 10),
      is_active: form.is_active,
    }
    if (!product) {
      if (form.initial_cost !== '') payload.initial_cost = parseInt(form.initial_cost, 10)
      if (form.initial_stock !== '') payload.initial_stock = parseFloat(form.initial_stock)
    }
    mutation.mutate(payload)
  }

  return (
    <Modal open={open} onClose={onClose} title={product ? 'Edit Produk' : 'Produk Baru'}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prod-cat" className="form-label">Kategori *</label>
            <select
              id="prod-cat"
              className="form-select"
              value={form.category_id}
              onChange={(e) => setForm({ ...form, category_id: e.target.value })}
              required
            >
              <option value="">Pilih kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="prod-sku" className="form-label">SKU *</label>
            <input
              id="prod-sku"
              type="text"
              className="form-input uppercase"
              value={form.sku}
              onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
              required
              disabled={Boolean(product)}
              placeholder="KHI-0001"
            />
          </div>
        </div>

        <div>
          <label htmlFor="prod-name" className="form-label">Nama Produk *</label>
          <input
            id="prod-name"
            type="text"
            className="form-input"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
            placeholder="Kopi Susu Gula Aren"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prod-unit" className="form-label">Satuan *</label>
            <select
              id="prod-unit"
              className="form-select"
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })}
            >
              <option value="pcs">pcs</option>
              <option value="kg">kg</option>
              <option value="L">L</option>
              <option value="gram">gram</option>
            </select>
          </div>
          <div>
            <label htmlFor="prod-threshold" className="form-label">Ambang Stok Menipis</label>
            <input
              id="prod-threshold"
              type="number"
              className="form-input"
              value={form.low_stock_threshold}
              onChange={(e) => setForm({ ...form, low_stock_threshold: e.target.value })}
              min="0"
              step="0.001"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prod-price" className="form-label">Harga Jual (Rp) *</label>
            <input
              id="prod-price"
              type="number"
              className="form-input"
              value={form.selling_price}
              onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
              required
              min="1"
              placeholder="22000"
            />
            {product && (
              <p className="text-xs text-ink-45 mt-1">HPP saat ini: {fmt(product.current_cost)}</p>
            )}
          </div>
          {!product && (
            <div>
              <label htmlFor="prod-cost" className="form-label">HPP Awal (Rp)</label>
              <input
                id="prod-cost"
                type="number"
                className="form-input"
                value={form.initial_cost}
                onChange={(e) => setForm({ ...form, initial_cost: e.target.value })}
                min="0"
                placeholder="11000"
              />
            </div>
          )}
        </div>

        {!product && (
          <div>
            <label htmlFor="prod-stock" className="form-label">Stok Awal (opsional)</label>
            <input
              id="prod-stock"
              type="number"
              className="form-input"
              value={form.initial_stock}
              onChange={(e) => setForm({ ...form, initial_stock: e.target.value })}
              min="0"
              step="0.001"
              placeholder="0"
            />
          </div>
        )}

        <div className="flex items-center gap-3 p-3 bg-ground rounded-control">
          <input
            type="checkbox"
            id="prod-active"
            checked={form.is_active}
            onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
            className="w-4 h-4 accent-kopi"
          />
          <label htmlFor="prod-active" className="text-sm font-medium text-ink">
            Produk aktif (tampil di kasir)
          </label>
        </div>

        {errorMsg && (
          <div role="alert" className="bg-kritis-10 border border-kritis/30 rounded-control px-3 py-2 text-kritis text-sm">
            {errorMsg}
          </div>
        )}

        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className="btn btn-secondary flex-1">Batal</button>
          <button type="submit" disabled={mutation.isPending} className="btn btn-primary flex-1">
            {mutation.isPending ? 'Menyimpan…' : product ? 'Simpan Perubahan' : 'Tambah Produk'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function CsvImportModal({ open, onClose, onSuccess }) {
  const toast = useToast()
  const [file, setFile] = useState(null)

  const mutation = useMutation({
    mutationFn: async (selectedFile) => {
      const fd = new FormData()
      fd.append('file', selectedFile)
      const res = await api.post('/products/import', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      return res.data.data
    },
    onSuccess: (res) => {
      toast(`Impor selesai: ${res.imported} masuk, ${res.skipped} dilewati`, 'success')
      setFile(null)
      onSuccess()
    },
    onError: (err) => toast(err?.response?.data?.message ?? 'Gagal mengimpor CSV', 'error'),
  })

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!file) return
    mutation.mutate(file)
  }

  return (
    <Modal open={open} onClose={onClose} title="Impor Produk dari CSV" size="sm">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <p className="text-xs text-ink-70 leading-relaxed">
          Format kolom CSV berurutan: <code>sku, nama, kategori, satuan, harga_jual, stok_awal, harga_beli</code> (baris pertama header).
        </p>
        <div>
          <label htmlFor="csv-file" className="form-label">Pilih File CSV *</label>
          <input
            id="csv-file"
            type="file"
            accept=".csv,text/csv"
            className="form-input py-2"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            required
          />
        </div>
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className="btn btn-secondary flex-1">Batal</button>
          <button type="submit" disabled={!file || mutation.isPending} className="btn btn-primary flex-1">
            {mutation.isPending ? 'Mengimpor…' : 'Impor Sekarang'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
