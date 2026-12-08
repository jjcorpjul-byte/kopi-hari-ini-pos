import Dexie from 'dexie'

const db = new Dexie('KopiHariIniPOS')

// Keep schema compatible with v1 and add meta + queue stores per specification
db.version(2).stores({
  products:   'id, sku, name, is_active',
  queue:      '++id, client_uuid, occurred_at, status',
  meta:       'key',
  settings:   'key',
  pendingTx:  '++id, client_uuid, created_at',
})

// ─── Meta helpers ────────────────────────────────────────────────────────────

export async function getMeta(key, defaultValue = null) {
  const row = await db.meta.get(key)
  return row ? row.value : defaultValue
}

export async function setMeta(key, value) {
  await db.meta.put({ key, value })
}

export async function nextTempInvoiceNo() {
  const current = await getMeta('temp_seq', 0)
  const next = Number(current) + 1
  await setMeta('temp_seq', next)
  return 'OFF-' + String(next).padStart(5, '0')
}

// ─── Products cache ──────────────────────────────────────────────────────────

export async function cacheProducts(products) {
  await db.products.clear()
  if (products?.length) {
    await db.products.bulkPut(products)
  }
  await setMeta('last_products_sync', new Date().toISOString())
}

export async function getCachedProducts() {
  return db.products.where('is_active').equals(1).toArray()
}

/**
 * Optimistically deduct local product stock when an offline checkout succeeds
 */
export async function deductCachedStock(items) {
  for (const item of items) {
    const product = await db.products.get(item.product_id)
    if (product) {
      const nextStock = Math.max(0, parseFloat(product.stock_qty) - parseFloat(item.qty))
      await db.products.update(item.product_id, { stock_qty: nextStock })
    }
  }
}

// ─── Offline queue ───────────────────────────────────────────────────────────

export async function queueOfflineTransaction(txData) {
  const tempInvoiceNo = txData.temp_invoice_no || await nextTempInvoiceNo()
  const record = {
    ...txData,
    temp_invoice_no: tempInvoiceNo,
    occurred_at: txData.occurred_at || new Date().toISOString(),
    status: 'pending', // pending | failed
    error_reason: null,
  }
  const id = await db.queue.add(record)
  return { ...record, id }
}

export async function getPendingTransactions() {
  return db.queue.orderBy('occurred_at').toArray()
}

export async function markQueueItemFailed(id, reason) {
  return db.queue.update(id, { status: 'failed', error_reason: reason || 'Gagal sinkron' })
}

export async function removePendingTransaction(id) {
  return db.queue.delete(id)
}

export async function getPendingCount() {
  return db.queue.count()
}

// ─── Settings cache ──────────────────────────────────────────────────────────

export async function cacheSettings(settings) {
  const entries = Object.entries(settings || {}).map(([key, value]) => ({ key, value }))
  if (entries.length) {
    await db.settings.bulkPut(entries)
  }
}

export async function getCachedSetting(key, fallback = null) {
  const row = await db.settings.get(key)
  return row?.value ?? fallback
}

export default db
