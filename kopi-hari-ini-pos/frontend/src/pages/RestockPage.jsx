import React, { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Truck, Info } from 'lucide-react'
import api from '../lib/api'
import { fmt, fmtQty, fmtDate } from '../lib/fmt'
import { useToast } from '../components/ui/Toast'
import { TableSkeleton, EmptyState, ErrorState } from '../components/ui/States'

export default function RestockPage() {
  const qc = useQueryClient()
  const toast = useToast()
  const [searchParams] = useSearchParams()

  const [form, setForm] = useState({
    product_id: searchParams.get('product_id') || '',
    qty: '',
    unit_cost: '',
    supplier: '',
    note: '',
  })
  const [preview, setPreview] = useState(null)
  const [previewLoading, setPreviewLoading] = useState(false)

  const { data: products = [] } = useQuery({
    queryKey: ['products-all'],
    queryFn: () => api.get('/products?per_page=all').then((r) => r.data.data ?? []),
  })

  const { data: restocks = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['restocks'],
    queryFn: () => api.get('/restocks').then((r) => r.data.data ?? []),
  })

  const selectedProduct = products.find((p) => String(p.id) === String(form.product_id))

  // Auto-preview HPP whenever product, qty, and unit_cost are filled
  useEffect(() => {
    const qtyNum = parseFloat(form.qty)
    const costNum = parseInt(form.unit_cost, 10)
    if (!form.product_id || !qtyNum || qtyNum <= 0 || !costNum || costNum <= 0) {
      setPreview(null)
      return
    }

    const timer = setTimeout(async () => {
      setPreviewLoading(true)
      try {
        const res = await api.post('/restocks/preview', {
          product_id: parseInt(form.product_id, 10),
          qty: qtyNum,
          unit_cost: costNum,
        })
        setPreview(res.data.data)
      } catch {
        setPreview(null)
      } finally {
        setPreviewLoading(false)
      }
    }, 250)

    return () => clearTimeout(timer)
  }, [form.product_id, form.qty, form.unit_cost])

  const mutation = useMutation({
    mutationFn: (payload) => api.post('/restocks', payload),
    onSuccess: (res) => {
      const r = res.data.data
      toast(
        `Restock berhasil. HPP diperbarui dari ${fmt(r.cost_before)} menjadi ${fmt(r.cost_after)}`,
        'success'
      )
      setForm({ product_id: '', qty: '', unit_cost: '', supplier: '', note: '' })
      setPreview(null)
      qc.invalidateQueries({ queryKey: ['restocks'] })
      qc.invalidateQueries({ queryKey: ['products'] })
      qc.invalidateQueries({ queryKey: ['products-all'] })
    },
    onError: (err) => toast(err?.response?.data?.message ?? 'Gagal mencatat restock', 'error'),
  })

  const handleSubmit = (e) => {
    e.preventDefault()
    mutation.mutate({
      product_id: parseInt(form.product_id, 10),
      qty: parseFloat(form.qty),
      unit_cost: parseInt(form.unit_cost, 10),
      supplier: form.supplier.trim() || null,
      note: form.note.trim() || null,
    })
  }

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      <div className="page-header mb-0">
        <div>
          <h1 className="page-title">Restock Barang Masuk</h1>
          <p className="text-sm text-ink-70 mt-0.5">
            Catat pembelian stok baru dan pantau perubahan HPP otomatis
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT: Restock form */}
        <section className="lg:col-span-5 card p-6">
          <h2 className="font-display font-semibold text-ink text-lg mb-4">Catat Barang Masuk</h2>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div>
              <label htmlFor="restock-product" className="form-label">Produk *</label>
              <select
                id="restock-product"
                className="form-select"
                value={form.product_id}
                onChange={(e) => setForm({ ...form, product_id: e.target.value })}
                required
              >
                <option value="">Pilih produk</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (Stok: {parseFloat(p.stock_qty)} {p.unit})
                  </option>
                ))}
              </select>
              {selectedProduct && (
                <p className="text-xs text-ink-45 mt-1">
                  Stok saat ini: <strong className="text-ink">{fmtQty(selectedProduct.stock_qty, selectedProduct.unit)}</strong> · HPP sekarang:{' '}
                  <strong className="text-ink">{fmt(selectedProduct.current_cost)}</strong>
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="restock-qty" className="form-label">
                  Jumlah Masuk {selectedProduct ? `(${selectedProduct.unit})` : ''} *
                </label>
                <input
                  id="restock-qty"
                  type="number"
                  className="form-input"
                  placeholder="0"
                  value={form.qty}
                  onChange={(e) => setForm({ ...form, qty: e.target.value })}
                  required
                  min="0.001"
                  step="0.001"
                />
              </div>
              <div>
                <label htmlFor="restock-cost" className="form-label">Harga Beli / Satuan (Rp) *</label>
                <input
                  id="restock-cost"
                  type="number"
                  className="form-input"
                  placeholder="14200"
                  value={form.unit_cost}
                  onChange={(e) => setForm({ ...form, unit_cost: e.target.value })}
                  required
                  min="1"
                />
              </div>
            </div>

            {/* Live HPP Preview Box */}
            {previewLoading && (
              <div className="p-3 rounded-control bg-ground text-xs text-ink-70">
                Menghitung pratinjau HPP baru…
              </div>
            )}
            {preview && !previewLoading && (
              <div className="bg-kopi-10 border border-kopi/25 rounded-control p-4 flex flex-col gap-2 text-sm">
                <div className="flex items-center gap-2 font-semibold text-kopi">
                  <Info size={16} aria-hidden="true" />
                  <span>
                    HPP baru ({preview.method === 'fifo' ? 'FIFO' : 'rata-rata tertimbang'})
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 items-center text-center pt-1">
                  <div>
                    <p className="text-xs text-ink-70">HPP Sebelum</p>
                    <p className="font-bold tabular text-ink">{fmt(preview.cost_before)}</p>
                  </div>
                  <div className="text-kopi font-bold">→</div>
                  <div>
                    <p className="text-xs text-ink-70">HPP Sesudah</p>
                    <p className="font-bold tabular text-kopi text-base">{fmt(preview.cost_after)}</p>
                  </div>
                </div>
                <p className="text-xs text-ink-70 text-center">
                  Stok baru: <strong className="tabular">{preview.stock_after} {preview.unit || selectedProduct?.unit || ''}</strong>
                </p>
              </div>
            )}

            <div>
              <label htmlFor="restock-supplier" className="form-label">Pemasok</label>
              <input
                id="restock-supplier"
                type="text"
                className="form-input"
                placeholder="Nama pemasok (opsional)"
                value={form.supplier}
                onChange={(e) => setForm({ ...form, supplier: e.target.value })}
              />
            </div>

            <div>
              <label htmlFor="restock-note" className="form-label">Catatan</label>
              <input
                id="restock-note"
                type="text"
                className="form-input"
                placeholder="Catatan pembelian (opsional)"
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </div>

            <button type="submit" disabled={mutation.isPending} className="btn btn-primary btn-lg w-full">
              {mutation.isPending ? 'Menyimpan…' : 'Simpan Restock'}
            </button>
          </form>
        </section>

        {/* RIGHT: Recent restock history */}
        <section className="lg:col-span-7 table-wrapper bg-surface">
          <div className="px-5 py-4 border-b border-line">
            <h2 className="font-display font-semibold text-ink text-lg">Riwayat Restock Terbaru</h2>
          </div>
          {isError ? (
            <ErrorState message="Gagal memuat riwayat restock." onRetry={() => refetch()} />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Produk</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">Harga Beli</th>
                  <th className="text-right">HPP Sebelum</th>
                  <th className="text-right">HPP Sesudah</th>
                  <th>Pemasok</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <TableSkeleton rows={6} cols={7} />
                ) : restocks.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <EmptyState icon={Truck} title="Belum ada riwayat restock" message="Catat barang masuk melalui formulir di sebelah kiri." />
                    </td>
                  </tr>
                ) : (
                  restocks.map((r) => (
                    <tr key={r.id}>
                      <td className="text-ink-70 text-xs">{fmtDate(r.received_at)}</td>
                      <td>
                        <p className="font-medium text-ink">{r.product_name}</p>
                        <p className="text-xs text-ink-45">Oleh {r.user_name}</p>
                      </td>
                      <td className="text-right tabular font-semibold">{fmtQty(r.qty, '')}</td>
                      <td className="text-right tabular">{fmt(r.unit_cost)}</td>
                      <td className="text-right tabular text-ink-45">{fmt(r.cost_before)}</td>
                      <td className="text-right tabular font-semibold text-kopi">{fmt(r.cost_after)}</td>
                      <td className="text-ink-70 text-sm">{r.supplier || '-'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  )
}
