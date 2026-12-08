/**
 * Format angka menjadi Rupiah: Rp 142.500
 * @param {number} amount
 * @returns {string}
 */
export function fmt(amount) {
  if (amount === null || amount === undefined || isNaN(amount)) return '-'
  const num = Math.round(Number(amount))
  const prefix = num < 0 ? '-Rp\u00A0' : 'Rp\u00A0'
  return prefix + Math.abs(num).toLocaleString('id-ID')
}

/**
 * Format angka pengurang dalam tanda kurung untuk laporan laba rugi: (Rp 14.500)
 */
export function fmtParen(amount) {
  if (amount === null || amount === undefined || isNaN(amount)) return '-'
  const num = Math.abs(Math.round(Number(amount)))
  return `(Rp\u00A0${num.toLocaleString('id-ID')})`
}

/**
 * Format selisih: +Rp 1.000 / -Rp 500
 */
export function fmtDiff(amount) {
  if (amount === null || amount === undefined || isNaN(amount)) return '-'
  const num = Math.round(Number(amount))
  if (num > 0) return '+' + fmt(num)
  return fmt(num)
}

/**
 * Persentase: "42,5%"
 */
export function pct(value, decimals = 1) {
  if (value === null || value === undefined || isNaN(value)) return '-'
  return Number(value).toFixed(decimals).replace('.', ',') + '%'
}

/**
 * Format tanggal ke "2 Nov 2026"
 */
export function fmtDate(dateStr) {
  if (!dateStr) return '-'
  return new Date(dateStr).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

/**
 * Format tanggal + waktu: "2 Nov 2026, 14:30"
 */
export function fmtDateTime(dateStr) {
  if (!dateStr) return '-'
  return new Date(dateStr).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Format kuantitas: "10 pcs", "2,5 kg"
 */
export function fmtQty(qty, unit) {
  if (qty === null || qty === undefined) return '-'
  const n = parseFloat(qty)
  if (isNaN(n)) return '-'
  const formatted = Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, '')
  return formatted + (unit ? `\u00A0${unit}` : '')
}

/**
 * Badge stok: status text (selaras dengan backend Product::getStockStatus)
 */
export function stockStatus(product) {
  const qty = parseFloat(product?.stock_qty ?? 0)
  const threshold = parseFloat(product?.low_stock_threshold ?? 10)
  if (qty <= 0) return { label: 'Stok habis', cls: 'badge-habis' }
  if (qty <= threshold) return { label: 'Stok menipis', cls: 'badge-menipis' }
  return { label: 'Stok aman', cls: 'badge-aman' }
}

/**
 * Singkat angka besar: 1.200.000 -> "1,2 Jt"
 */
export function fmtShort(amount) {
  if (amount === null || amount === undefined || isNaN(amount)) return '-'
  const num = Number(amount)
  if (Math.abs(num) >= 1_000_000_000) return (num / 1_000_000_000).toFixed(1).replace('.', ',') + '\u00A0M'
  if (Math.abs(num) >= 1_000_000) return (num / 1_000_000).toFixed(1).replace('.', ',') + '\u00A0Jt'
  if (Math.abs(num) >= 1_000) return (num / 1_000).toFixed(0) + '\u00A0Rb'
  return fmt(num)
}
