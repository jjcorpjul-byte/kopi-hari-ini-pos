import React, { Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from './store/auth'
import { useNetworkStore } from './store/network'
import AppLayout from './components/layout/AppLayout'
import LoginPage from './pages/LoginPage'
import LoadingScreen from './components/ui/LoadingScreen'

const DashboardPage  = lazy(() => import('./pages/DashboardPage'))
const KasirPage      = lazy(() => import('./pages/KasirPage'))
const BayarPage      = lazy(() => import('./pages/BayarPage'))
const StrukPage      = lazy(() => import('./pages/StrukPage'))
const ProdukPage     = lazy(() => import('./pages/ProdukPage'))
const RestockPage    = lazy(() => import('./pages/RestockPage'))
const OpnamePage     = lazy(() => import('./pages/OpnamePage'))
const RiwayatPage    = lazy(() => import('./pages/RiwayatPage'))
const HppPage        = lazy(() => import('./pages/HppPage'))
const LaporanPage    = lazy(() => import('./pages/LaporanPage'))
const PenggunPage    = lazy(() => import('./pages/PenggunPage'))
const PengaturanPage = lazy(() => import('./pages/PengaturanPage'))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2,
      retry: (count, err) => {
        if (err?.response?.status >= 400 && err?.response?.status < 500) return false
        return count < 2
      },
    },
  },
})

function getRoleHome(role) {
  if (role === 'admin') return '/stok/produk'
  if (role === 'manajer') return '/dashboard'
  return '/kasir'
}

function RoleIndexRedirect() {
  const { user, isAuthenticated } = useAuthStore()
  if (!isAuthenticated()) return <Navigate to="/login" replace />
  return <Navigate to={getRoleHome(user?.role)} replace />
}

function ProtectedRoute({ children, requiredRoles }) {
  const { user, isAuthenticated, hasRole } = useAuthStore()
  if (!isAuthenticated()) return <Navigate to="/login" replace />
  if (requiredRoles && !hasRole(...requiredRoles)) {
    return <Navigate to={getRoleHome(user?.role)} replace />
  }
  return children
}

export default function App() {
  const initNetwork = useNetworkStore((s) => s.init)

  useEffect(() => {
    initNetwork()
  }, [initNetwork])

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Suspense fallback={<LoadingScreen />}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />

            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<RoleIndexRedirect />} />

              {/* Kasir routes */}
              <Route
                path="kasir"
                element={
                  <ProtectedRoute requiredRoles={['admin', 'kasir']}>
                    <KasirPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="kasir/bayar"
                element={
                  <ProtectedRoute requiredRoles={['admin', 'kasir']}>
                    <BayarPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="kasir/struk/:id"
                element={
                  <ProtectedRoute requiredRoles={['admin', 'kasir']}>
                    <StrukPage />
                  </ProtectedRoute>
                }
              />

              {/* Stok & Gudang routes (per spec) */}
              <Route
                path="stok/produk"
                element={
                  <ProtectedRoute requiredRoles={['admin']}>
                    <ProdukPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="stok/restock"
                element={
                  <ProtectedRoute requiredRoles={['admin']}>
                    <RestockPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="stok/opname"
                element={
                  <ProtectedRoute requiredRoles={['admin']}>
                    <OpnamePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="stok/riwayat"
                element={
                  <ProtectedRoute requiredRoles={['admin', 'manajer']}>
                    <RiwayatPage />
                  </ProtectedRoute>
                }
              />

              {/* Keuangan & Dashboard */}
              <Route
                path="dashboard"
                element={
                  <ProtectedRoute requiredRoles={['admin', 'manajer']}>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="hpp"
                element={
                  <ProtectedRoute requiredRoles={['admin', 'manajer']}>
                    <HppPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="laporan"
                element={
                  <ProtectedRoute requiredRoles={['admin', 'manajer']}>
                    <LaporanPage />
                  </ProtectedRoute>
                }
              />

              {/* Pengaturan */}
              <Route
                path="pengaturan/pengguna"
                element={
                  <ProtectedRoute requiredRoles={['admin']}>
                    <PenggunPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="pengaturan"
                element={
                  <ProtectedRoute requiredRoles={['admin']}>
                    <PengaturanPage />
                  </ProtectedRoute>
                }
              />

              {/* Legacy short-path aliases */}
              <Route path="produk" element={<Navigate to="/stok/produk" replace />} />
              <Route path="restock" element={<Navigate to="/stok/restock" replace />} />
              <Route path="opname" element={<Navigate to="/stok/opname" replace />} />
              <Route path="pengguna" element={<Navigate to="/pengaturan/pengguna" replace />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
