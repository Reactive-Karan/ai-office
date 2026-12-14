/**
 * DashboardTemplate — Production-ready React dashboard for SaaS applications.
 *
 * Generates a complete frontend dashboard with:
 *   - Sidebar navigation with collapsible sections
 *   - Recharts integration (line, bar, pie charts)
 *   - User management table (search, sort, pagination)
 *   - Settings page (profile, billing, team, notifications)
 *   - Axios API client with JWT interceptors + auto-refresh
 *   - React Query for data fetching + cache management
 *   - shadcn/ui-compatible component structure
 *
 * ── FILE STRUCTURE ────────────────────────────────────────────────────────────
 *
 *   src/
 *     api/
 *       client.js           — axios instance with JWT interceptors
 *       auth.api.js         — auth endpoints
 *       users.api.js        — user CRUD endpoints
 *       billing.api.js      — billing endpoints
 *       dashboard.api.js    — stats/metrics endpoints
 *     components/
 *       layout/
 *         Sidebar.jsx       — collapsible sidebar with nav items
 *         TopBar.jsx        — header with user menu + notifications
 *         Layout.jsx        — root layout wrapper
 *       charts/
 *         LineChart.jsx     — recharts line chart wrapper
 *         BarChart.jsx      — recharts bar chart wrapper
 *         StatCard.jsx      — metric card (number + trend)
 *       users/
 *         UsersTable.jsx    — sortable, filterable user table
 *         UserModal.jsx     — create/edit user modal
 *       settings/
 *         ProfileSettings.jsx
 *         BillingSettings.jsx
 *         TeamSettings.jsx
 *     pages/
 *       DashboardPage.jsx   — overview with charts + stats
 *       UsersPage.jsx       — user management
 *       SettingsPage.jsx    — tabbed settings
 *     hooks/
 *       useAuth.js          — auth state + login/logout
 *       useStats.js         — dashboard metrics
 *     store/
 *       authStore.js        — Zustand auth store
 */

// ── Template files ────────────────────────────────────────────────────────────

export const DASHBOARD_FILES = {

  // ── API Client ──────────────────────────────────────────────────────────────

  'src/api/client.js': `
import axios from 'axios'

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001/api'

export const apiClient = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
})

// ── Request interceptor: attach access token ──────────────────────────────────
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('accessToken')
    if (token) config.headers.Authorization = \`Bearer \${token}\`
    return config
  },
  (error) => Promise.reject(error)
)

// ── Response interceptor: auto-refresh on 401 ────────────────────────────────
let isRefreshing = false
let failedQueue  = []

function processQueue(error, token = null) {
  failedQueue.forEach(prom => error ? prom.reject(error) : prom.resolve(token))
  failedQueue = []
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config

    if (error.response?.status === 401 && !originalRequest._retry) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject })
        }).then(token => {
          originalRequest.headers.Authorization = \`Bearer \${token}\`
          return apiClient(originalRequest)
        }).catch(err => Promise.reject(err))
      }

      originalRequest._retry = true
      isRefreshing = true

      try {
        const refreshToken = localStorage.getItem('refreshToken')
        if (!refreshToken) throw new Error('No refresh token')

        const { data } = await axios.post(\`\${BASE_URL}/auth/refresh\`, { refreshToken })
        localStorage.setItem('accessToken', data.accessToken)
        localStorage.setItem('refreshToken', data.refreshToken)

        apiClient.defaults.headers.common.Authorization = \`Bearer \${data.accessToken}\`
        processQueue(null, data.accessToken)

        originalRequest.headers.Authorization = \`Bearer \${data.accessToken}\`
        return apiClient(originalRequest)
      } catch (err) {
        processQueue(err, null)
        localStorage.clear()
        window.location.href = '/login'
        return Promise.reject(err)
      } finally {
        isRefreshing = false
      }
    }

    return Promise.reject(error)
  }
)
`.trim(),

  // ── API modules ──────────────────────────────────────────────────────────────

  'src/api/auth.api.js': `
import { apiClient } from './client'

export const authApi = {
  login:        (data)          => apiClient.post('/auth/login', data),
  register:     (data)          => apiClient.post('/auth/register', data),
  logout:       ()              => apiClient.post('/auth/logout'),
  me:           ()              => apiClient.get('/auth/me'),
  refresh:      (refreshToken)  => apiClient.post('/auth/refresh', { refreshToken }),
  forgotPassword: (email)       => apiClient.post('/auth/forgot-password', { email }),
  resetPassword:  (data)        => apiClient.post('/auth/reset-password', data),
}
`.trim(),

  'src/api/users.api.js': `
import { apiClient } from './client'

export const usersApi = {
  list:   (params)      => apiClient.get('/users', { params }),
  get:    (id)          => apiClient.get(\`/users/\${id}\`),
  create: (data)        => apiClient.post('/users', data),
  update: (id, data)    => apiClient.put(\`/users/\${id}\`, data),
  delete: (id)          => apiClient.delete(\`/users/\${id}\`),
  invite: (email, role) => apiClient.post('/users/invite', { email, role }),
}
`.trim(),

  'src/api/billing.api.js': `
import { apiClient } from './client'

export const billingApi = {
  getSubscription:   ()           => apiClient.get('/billing/subscription'),
  getPlans:          ()           => apiClient.get('/billing/plans'),
  createCheckout:    (priceId)    => apiClient.post('/billing/checkout', { priceId }),
  openPortal:        ()           => apiClient.post('/billing/portal'),
  getUsage:          ()           => apiClient.get('/billing/usage'),
  getInvoices:       ()           => apiClient.get('/billing/invoices'),
}
`.trim(),

  'src/api/dashboard.api.js': `
import { apiClient } from './client'

export const dashboardApi = {
  getStats:    (period)  => apiClient.get('/dashboard/stats', { params: { period } }),
  getActivity: (limit)   => apiClient.get('/dashboard/activity', { params: { limit } }),
  getChartData:(type)    => apiClient.get(\`/dashboard/chart/\${type}\`),
}
`.trim(),

  // ── Zustand auth store ───────────────────────────────────────────────────────

  'src/store/authStore.js': `
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { authApi } from '../api/auth.api'

export const useAuthStore = create(
  persist(
    (set, get) => ({
      user:         null,
      accessToken:  null,
      refreshToken: null,
      isLoading:    false,
      error:        null,

      login: async (email, password) => {
        set({ isLoading: true, error: null })
        try {
          const { data } = await authApi.login({ email, password })
          localStorage.setItem('accessToken', data.accessToken)
          localStorage.setItem('refreshToken', data.refreshToken)
          set({ user: data.user, accessToken: data.accessToken, refreshToken: data.refreshToken, isLoading: false })
          return { success: true }
        } catch (err) {
          const message = err.response?.data?.message || 'Login failed'
          set({ error: message, isLoading: false })
          return { success: false, error: message }
        }
      },

      logout: async () => {
        try { await authApi.logout() } catch { /* ignore */ }
        localStorage.removeItem('accessToken')
        localStorage.removeItem('refreshToken')
        set({ user: null, accessToken: null, refreshToken: null })
      },

      fetchMe: async () => {
        set({ isLoading: true })
        try {
          const { data } = await authApi.me()
          set({ user: data, isLoading: false })
        } catch {
          set({ isLoading: false })
        }
      },

      isAuthenticated: () => !!get().accessToken,
    }),
    {
      name: 'auth-storage',
      partialize: (state) => ({ accessToken: state.accessToken, refreshToken: state.refreshToken, user: state.user }),
    }
  )
)
`.trim(),

  // ── Layout Components ────────────────────────────────────────────────────────

  'src/components/layout/Sidebar.jsx': `
import { useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, Users, Settings, CreditCard,
  BarChart2, ChevronLeft, ChevronRight, LogOut, Menu
} from 'lucide-react'
import { useAuthStore } from '../../store/authStore'
import clsx from 'clsx'

const NAV_ITEMS = [
  { label: 'Dashboard', path: '/',        icon: LayoutDashboard },
  { label: 'Analytics', path: '/analytics', icon: BarChart2 },
  { label: 'Users',     path: '/users',    icon: Users },
  { label: 'Billing',   path: '/billing',  icon: CreditCard },
  { label: 'Settings',  path: '/settings', icon: Settings },
]

export default function Sidebar() {
  const [collapsed, setCollapsed] = useState(false)
  const location = useLocation()
  const logout   = useAuthStore(s => s.logout)
  const user     = useAuthStore(s => s.user)

  return (
    <aside
      className={clsx(
        'flex flex-col h-screen bg-gray-900 text-white transition-all duration-300 ease-in-out',
        collapsed ? 'w-16' : 'w-64'
      )}
    >
      {/* Logo + toggle */}
      <div className="flex items-center justify-between p-4 border-b border-gray-700">
        {!collapsed && (
          <span className="text-lg font-bold text-indigo-400">{{PROJECT_NAME}}</span>
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="p-1.5 rounded-lg hover:bg-gray-700 transition-colors ml-auto"
        >
          {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
        </button>
      </div>

      {/* Nav items */}
      <nav className="flex-1 p-2 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map(({ label, path, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            end={path === '/'}
            className={({ isActive }) => clsx(
              'flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all text-sm',
              isActive
                ? 'bg-indigo-600 text-white font-medium'
                : 'text-gray-300 hover:bg-gray-700 hover:text-white'
            )}
          >
            <Icon size={18} className="shrink-0" />
            {!collapsed && <span>{label}</span>}
          </NavLink>
        ))}
      </nav>

      {/* User section */}
      <div className="p-3 border-t border-gray-700">
        {!collapsed ? (
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-indigo-500 flex items-center justify-center text-sm font-semibold shrink-0">
              {user?.name?.[0]?.toUpperCase() || 'U'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{user?.name || 'User'}</p>
              <p className="text-xs text-gray-400 truncate">{user?.email || ''}</p>
            </div>
            <button onClick={logout} className="p-1.5 hover:bg-gray-700 rounded-lg">
              <LogOut size={16} className="text-gray-400" />
            </button>
          </div>
        ) : (
          <button onClick={logout} className="w-full flex justify-center p-2 hover:bg-gray-700 rounded-lg">
            <LogOut size={18} className="text-gray-400" />
          </button>
        )}
      </div>
    </aside>
  )
}
`.trim(),

  'src/components/layout/TopBar.jsx': `
import { Bell, Search } from 'lucide-react'
import { useAuthStore } from '../../store/authStore'

export default function TopBar({ title }) {
  const user = useAuthStore(s => s.user)

  return (
    <header className="h-16 bg-white border-b border-gray-200 flex items-center justify-between px-6">
      <h1 className="text-lg font-semibold text-gray-800">{title}</h1>

      <div className="flex items-center gap-4">
        {/* Search */}
        <div className="relative hidden md:block">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search..."
            className="pl-9 pr-4 py-2 text-sm bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 w-64"
          />
        </div>

        {/* Notifications */}
        <button className="relative p-2 hover:bg-gray-100 rounded-lg">
          <Bell size={18} className="text-gray-600" />
          <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full" />
        </button>

        {/* Avatar */}
        <div className="w-8 h-8 rounded-full bg-indigo-500 flex items-center justify-center text-white text-sm font-semibold cursor-pointer">
          {user?.name?.[0]?.toUpperCase() || 'U'}
        </div>
      </div>
    </header>
  )
}
`.trim(),

  'src/components/layout/Layout.jsx': `
import { Outlet, useLocation } from 'react-router-dom'
import Sidebar from './Sidebar'
import TopBar from './TopBar'

const PAGE_TITLES = {
  '/':          'Dashboard',
  '/analytics': 'Analytics',
  '/users':     'User Management',
  '/billing':   'Billing',
  '/settings':  'Settings',
}

export default function Layout() {
  const location = useLocation()
  const title    = PAGE_TITLES[location.pathname] || 'Dashboard'

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden">
      <Sidebar />
      <div className="flex flex-col flex-1 overflow-hidden">
        <TopBar title={title} />
        <main className="flex-1 overflow-y-auto p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
`.trim(),

  // ── Chart Components ─────────────────────────────────────────────────────────

  'src/components/charts/StatCard.jsx': `
import { TrendingUp, TrendingDown, Minus } from 'lucide-react'
import clsx from 'clsx'

export default function StatCard({ title, value, change, changeLabel, icon: Icon, color = 'indigo' }) {
  const isPositive = change > 0
  const isNeutral  = change === 0

  const colorMap = {
    indigo: 'bg-indigo-100 text-indigo-600',
    green:  'bg-green-100 text-green-600',
    blue:   'bg-blue-100 text-blue-600',
    orange: 'bg-orange-100 text-orange-600',
  }

  return (
    <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-gray-500">{title}</p>
        {Icon && (
          <div className={clsx('w-10 h-10 rounded-lg flex items-center justify-center', colorMap[color])}>
            <Icon size={20} />
          </div>
        )}
      </div>
      <p className="text-2xl font-bold text-gray-900 mt-2">{value}</p>
      {change !== undefined && (
        <div className="flex items-center gap-1 mt-1">
          {isNeutral ? (
            <Minus size={14} className="text-gray-400" />
          ) : isPositive ? (
            <TrendingUp size={14} className="text-green-500" />
          ) : (
            <TrendingDown size={14} className="text-red-500" />
          )}
          <span className={clsx('text-xs font-medium',
            isNeutral ? 'text-gray-400' : isPositive ? 'text-green-500' : 'text-red-500'
          )}>
            {Math.abs(change)}% {changeLabel || 'vs last period'}
          </span>
        </div>
      )}
    </div>
  )
}
`.trim(),

  'src/components/charts/LineChart.jsx': `
import {
  LineChart as ReLineChart, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts'

export default function LineChart({ data, lines, title, height = 300 }) {
  const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444']

  return (
    <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100">
      {title && <h3 className="text-sm font-semibold text-gray-700 mb-4">{title}</h3>}
      <ResponsiveContainer width="100%" height={height}>
        <ReLineChart data={data} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis dataKey="name" tick={{ fontSize: 12 }} stroke="#9ca3af" />
          <YAxis tick={{ fontSize: 12 }} stroke="#9ca3af" />
          <Tooltip
            contentStyle={{ borderRadius: '8px', border: '1px solid #e5e7eb', fontSize: 12 }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {lines.map((key, idx) => (
            <Line
              key={key}
              type="monotone"
              dataKey={key}
              stroke={COLORS[idx % COLORS.length]}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
            />
          ))}
        </ReLineChart>
      </ResponsiveContainer>
    </div>
  )
}
`.trim(),

  'src/components/charts/BarChart.jsx': `
import {
  BarChart as ReBarChart, Bar, XAxis, YAxis,
  CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts'

export default function BarChart({ data, bars, title, height = 300 }) {
  const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444']

  return (
    <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100">
      {title && <h3 className="text-sm font-semibold text-gray-700 mb-4">{title}</h3>}
      <ResponsiveContainer width="100%" height={height}>
        <ReBarChart data={data} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis dataKey="name" tick={{ fontSize: 12 }} stroke="#9ca3af" />
          <YAxis tick={{ fontSize: 12 }} stroke="#9ca3af" />
          <Tooltip
            contentStyle={{ borderRadius: '8px', border: '1px solid #e5e7eb', fontSize: 12 }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {bars.map((key, idx) => (
            <Bar
              key={key}
              dataKey={key}
              fill={COLORS[idx % COLORS.length]}
              radius={[4, 4, 0, 0]}
            />
          ))}
        </ReBarChart>
      </ResponsiveContainer>
    </div>
  )
}
`.trim(),

  // ── Users Table ──────────────────────────────────────────────────────────────

  'src/components/users/UsersTable.jsx': `
import { useState, useMemo } from 'react'
import { Search, ChevronUp, ChevronDown, MoreHorizontal, UserPlus } from 'lucide-react'
import clsx from 'clsx'

const ROLE_COLORS = {
  ADMIN:  'bg-purple-100 text-purple-700',
  USER:   'bg-blue-100 text-blue-700',
  VIEWER: 'bg-gray-100 text-gray-700',
}

const STATUS_COLORS = {
  active:    'bg-green-100 text-green-700',
  inactive:  'bg-red-100 text-red-700',
  pending:   'bg-yellow-100 text-yellow-700',
}

export default function UsersTable({ users = [], onEdit, onDelete, onInvite, isLoading }) {
  const [search,    setSearch   ] = useState('')
  const [sortField, setSortField] = useState('createdAt')
  const [sortDir,   setSortDir  ] = useState('desc')
  const [page,      setPage     ] = useState(1)
  const PAGE_SIZE = 10

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    return users
      .filter(u =>
        u.name?.toLowerCase().includes(q)  ||
        u.email?.toLowerCase().includes(q) ||
        u.role?.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        const av = a[sortField] ?? ''
        const bv = b[sortField] ?? ''
        return sortDir === 'asc'
          ? String(av).localeCompare(String(bv))
          : String(bv).localeCompare(String(av))
      })
  }, [users, search, sortField, sortDir])

  const paginated   = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const totalPages  = Math.ceil(filtered.length / PAGE_SIZE)

  const toggleSort = (field) => {
    if (sortField === field) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortField(field); setSortDir('asc') }
  }

  const SortIcon = ({ field }) => {
    if (sortField !== field) return null
    return sortDir === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
  }

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-100">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-gray-100">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1) }}
            placeholder="Search users..."
            className="pl-9 pr-4 py-2 text-sm bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 w-64"
          />
        </div>
        {onInvite && (
          <button
            onClick={onInvite}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors"
          >
            <UserPlus size={16} />
            Invite User
          </button>
        )}
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 bg-gray-50">
              {[
                { label: 'User',       field: 'name' },
                { label: 'Role',       field: 'role' },
                { label: 'Status',     field: 'status' },
                { label: 'Joined',     field: 'createdAt' },
                { label: '',           field: null },
              ].map(({ label, field }) => (
                <th
                  key={label}
                  onClick={() => field && toggleSort(field)}
                  className={clsx(
                    'px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider',
                    field && 'cursor-pointer hover:text-gray-700 select-none'
                  )}
                >
                  <span className="flex items-center gap-1">
                    {label}
                    {field && <SortIcon field={field} />}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  {Array.from({ length: 5 }).map((_, j) => (
                    <td key={j} className="px-4 py-3">
                      <div className="h-4 bg-gray-100 rounded animate-pulse" />
                    </td>
                  ))}
                </tr>
              ))
            ) : paginated.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-gray-400">No users found</td>
              </tr>
            ) : (
              paginated.map(user => (
                <tr key={user.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center text-sm font-semibold shrink-0">
                        {user.name?.[0]?.toUpperCase() || '?'}
                      </div>
                      <div>
                        <p className="font-medium text-gray-900">{user.name}</p>
                        <p className="text-xs text-gray-400">{user.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={clsx('px-2 py-1 rounded-md text-xs font-medium', ROLE_COLORS[user.role] || 'bg-gray-100 text-gray-700')}>
                      {user.role}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={clsx('px-2 py-1 rounded-md text-xs font-medium', STATUS_COLORS[user.status] || 'bg-gray-100 text-gray-700')}>
                      {user.status || 'active'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs">
                    {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1 justify-end">
                      {onEdit && (
                        <button onClick={() => onEdit(user)} className="px-3 py-1.5 text-xs text-indigo-600 hover:bg-indigo-50 rounded-md transition-colors">
                          Edit
                        </button>
                      )}
                      {onDelete && (
                        <button onClick={() => onDelete(user)} className="px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 rounded-md transition-colors">
                          Remove
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100">
          <p className="text-xs text-gray-500">
            Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length} users
          </p>
          <div className="flex gap-1">
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              className="px-3 py-1.5 text-xs border border-gray-200 rounded-md hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
              const pageNum = Math.max(1, Math.min(page - 2, totalPages - 4)) + i
              return (
                <button
                  key={pageNum}
                  onClick={() => setPage(pageNum)}
                  className={clsx(
                    'w-8 h-8 text-xs rounded-md',
                    page === pageNum
                      ? 'bg-indigo-600 text-white'
                      : 'border border-gray-200 hover:bg-gray-50'
                  )}
                >
                  {pageNum}
                </button>
              )
            })}
            <button
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="px-3 py-1.5 text-xs border border-gray-200 rounded-md hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
`.trim(),

  // ── Pages ────────────────────────────────────────────────────────────────────

  'src/pages/DashboardPage.jsx': `
import { useQuery } from '@tanstack/react-query'
import { Users, DollarSign, Activity, TrendingUp } from 'lucide-react'
import StatCard    from '../components/charts/StatCard'
import LineChart   from '../components/charts/LineChart'
import BarChart    from '../components/charts/BarChart'
import { dashboardApi } from '../api/dashboard.api'

export default function DashboardPage() {
  const { data: stats } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: () => dashboardApi.getStats('30d').then(r => r.data),
  })

  const { data: chartData } = useQuery({
    queryKey: ['dashboard-chart'],
    queryFn: () => dashboardApi.getChartData('overview').then(r => r.data),
  })

  const { data: activity } = useQuery({
    queryKey: ['dashboard-activity'],
    queryFn: () => dashboardApi.getActivity(10).then(r => r.data),
  })

  return (
    <div className="space-y-6">
      {/* Stat cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard title="Total Users"    value={stats?.totalUsers ?? '—'}    change={stats?.usersChange}    icon={Users}       color="indigo" />
        <StatCard title="Monthly Revenue" value={stats?.mrr ?? '—'}          change={stats?.mrrChange}      icon={DollarSign}  color="green" />
        <StatCard title="Active Sessions" value={stats?.activeSessions ?? '—'} change={stats?.sessionChange} icon={Activity}   color="blue" />
        <StatCard title="Churn Rate"     value={stats?.churnRate ?? '—'}     change={stats?.churnChange}    icon={TrendingUp}  color="orange" />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <LineChart
          title="User Growth (30 days)"
          data={chartData?.userGrowth || []}
          lines={['users', 'active']}
        />
        <BarChart
          title="Revenue by Plan"
          data={chartData?.revenueByPlan || []}
          bars={['free', 'pro', 'enterprise']}
        />
      </div>

      {/* Recent activity */}
      <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100">
        <h3 className="text-sm font-semibold text-gray-700 mb-4">Recent Activity</h3>
        {activity?.length === 0 ? (
          <p className="text-sm text-gray-400">No recent activity</p>
        ) : (
          <div className="space-y-3">
            {(activity || []).map((item, i) => (
              <div key={i} className="flex items-start gap-3">
                <div className="w-2 h-2 rounded-full bg-indigo-400 mt-1.5 shrink-0" />
                <div>
                  <p className="text-sm text-gray-700">{item.description}</p>
                  <p className="text-xs text-gray-400">{new Date(item.createdAt).toLocaleString()}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
`.trim(),

  'src/pages/UsersPage.jsx': `
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { usersApi } from '../api/users.api'
import UsersTable from '../components/users/UsersTable'

export default function UsersPage() {
  const queryClient = useQueryClient()
  const [inviteOpen, setInviteOpen] = useState(false)

  const { data: users, isLoading } = useQuery({
    queryKey: ['users'],
    queryFn: () => usersApi.list().then(r => r.data),
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => usersApi.delete(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  })

  const handleDelete = (user) => {
    if (window.confirm(\`Remove \${user.name} from your team?\`)) {
      deleteMutation.mutate(user.id)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Team Members</h2>
          <p className="text-sm text-gray-500 mt-0.5">Manage your team and their access levels</p>
        </div>
      </div>

      <UsersTable
        users={users || []}
        isLoading={isLoading}
        onDelete={handleDelete}
        onInvite={() => setInviteOpen(true)}
      />
    </div>
  )
}
`.trim(),

  'src/pages/SettingsPage.jsx': `
import { useState } from 'react'
import { useAuthStore } from '../store/authStore'
import { useQuery } from '@tanstack/react-query'
import { billingApi } from '../api/billing.api'

const TABS = ['Profile', 'Billing', 'Team', 'Notifications']

function ProfileTab() {
  const user = useAuthStore(s => s.user)
  const [name, setName]   = useState(user?.name || '')
  const [email, setEmail] = useState(user?.email || '')

  return (
    <div className="space-y-4 max-w-xl">
      <h3 className="text-sm font-semibold text-gray-700">Profile Information</h3>
      <div>
        <label className="block text-xs font-medium text-gray-500 mb-1">Full Name</label>
        <input value={name} onChange={e => setName(e.target.value)}
          className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500" />
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-500 mb-1">Email</label>
        <input value={email} onChange={e => setEmail(e.target.value)} type="email"
          className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500" />
      </div>
      <button className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors">
        Save Changes
      </button>
    </div>
  )
}

function BillingTab() {
  const { data: subscription } = useQuery({
    queryKey: ['subscription'],
    queryFn: () => billingApi.getSubscription().then(r => r.data),
  })

  const openPortal = async () => {
    const { data } = await billingApi.openPortal()
    window.location.href = data.url
  }

  return (
    <div className="space-y-4 max-w-xl">
      <h3 className="text-sm font-semibold text-gray-700">Subscription</h3>
      <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-gray-900 capitalize">{subscription?.plan || 'Free'} Plan</p>
            <p className="text-xs text-gray-500 mt-0.5">
              Status: <span className="font-medium capitalize">{subscription?.status || 'active'}</span>
            </p>
          </div>
          <button onClick={openPortal}
            className="px-4 py-2 text-sm text-indigo-600 border border-indigo-200 rounded-lg hover:bg-indigo-50 transition-colors">
            Manage Billing
          </button>
        </div>
      </div>
    </div>
  )
}

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState('Profile')

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-100">
      {/* Tabs */}
      <div className="border-b border-gray-100 px-6">
        <div className="flex gap-6">
          {TABS.map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={\`py-4 text-sm font-medium border-b-2 transition-colors \${
                activeTab === tab
                  ? 'border-indigo-600 text-indigo-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }\`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Tab content */}
      <div className="p-6">
        {activeTab === 'Profile'       && <ProfileTab />}
        {activeTab === 'Billing'       && <BillingTab />}
        {activeTab === 'Team'          && <p className="text-sm text-gray-500">Team management coming soon</p>}
        {activeTab === 'Notifications' && <p className="text-sm text-gray-500">Notification settings coming soon</p>}
      </div>
    </div>
  )
}
`.trim(),

  // ── App entry + router ────────────────────────────────────────────────────────

  'src/App.jsx': `
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from './store/authStore'
import Layout        from './components/layout/Layout'
import DashboardPage from './pages/DashboardPage'
import UsersPage     from './pages/UsersPage'
import SettingsPage  from './pages/SettingsPage'
import LoginPage     from './pages/LoginPage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60_000, retry: 1 },
  },
})

function ProtectedRoute({ children }) {
  const isAuthenticated = useAuthStore(s => s.isAuthenticated())
  return isAuthenticated ? children : <Navigate to="/login" replace />
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<ProtectedRoute><Layout /></ProtectedRoute>}>
            <Route index          element={<DashboardPage />} />
            <Route path="users"   element={<UsersPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
`.trim(),

  // ── Package.json ─────────────────────────────────────────────────────────────

  'package.json': `
{
  "name": "{{PROJECT_SLUG}}-dashboard",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev":     "vite",
    "build":   "vite build",
    "preview": "vite preview",
    "lint":    "eslint . --ext .js,.jsx --report-unused-disable-directives"
  },
  "dependencies": {
    "react":                    "^18.2.0",
    "react-dom":                "^18.2.0",
    "react-router-dom":         "^6.22.0",
    "@tanstack/react-query":    "^5.17.0",
    "axios":                    "^1.6.5",
    "zustand":                  "^4.4.7",
    "recharts":                 "^2.10.3",
    "lucide-react":             "^0.309.0",
    "clsx":                     "^2.1.0"
  },
  "devDependencies": {
    "@vitejs/plugin-react":     "^4.2.1",
    "autoprefixer":             "^10.4.17",
    "eslint":                   "^8.56.0",
    "postcss":                  "^8.4.33",
    "tailwindcss":              "^3.4.1",
    "vite":                     "^5.0.11"
  }
}
`.trim(),

  // ── Vite config ──────────────────────────────────────────────────────────────

  'vite.config.js': `
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
})
`.trim(),

  'tailwind.config.js': `
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
}
`.trim(),

  'index.html': `
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>{{PROJECT_NAME}}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`.trim(),

  'src/main.jsx': `
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
`.trim(),

  'src/index.css': `
@tailwind base;
@tailwind components;
@tailwind utilities;

* { box-sizing: border-box; }
body { font-family: 'Inter', system-ui, sans-serif; }
`.trim(),
}

// ── DashboardTemplate ─────────────────────────────────────────────────────────

export class DashboardTemplate {
  /**
   * Generate the full dashboard file map with project-specific substitutions.
   *
   * @param {object} config   — { projectName, projectSlug, apiUrl }
   * @returns {{ files: Record<string, string>, installCommand: string, devCommand: string }}
   */
  generate(config = {}) {
    const {
      projectName = 'MyApp',
      projectSlug = 'myapp',
      apiUrl      = 'http://localhost:3001/api',
    } = config

    const substitutions = {
      '{{PROJECT_NAME}}': projectName,
      '{{PROJECT_SLUG}}': projectSlug,
      '{{API_URL}}':      apiUrl,
    }

    const files = {}
    for (const [filePath, content] of Object.entries(DASHBOARD_FILES)) {
      files[filePath] = this._substitute(content, substitutions)
    }

    return {
      files,
      installCommand: 'npm install',
      devCommand:     'npm run dev',
      buildCommand:   'npm run build',
      port:           5173,
      framework:      'react-vite',
      dependencies: [
        'react', 'react-dom', 'react-router-dom',
        '@tanstack/react-query', 'axios', 'zustand',
        'recharts', 'lucide-react', 'clsx', 'tailwindcss',
      ],
    }
  }

  /**
   * Return a list of files this template generates (for preview/manifest).
   * @returns {string[]}
   */
  getFileList() {
    return Object.keys(DASHBOARD_FILES)
  }

  /**
   * Return the raw file content for a specific file.
   * @param {string} filePath
   * @returns {string|null}
   */
  getFile(filePath) {
    return DASHBOARD_FILES[filePath] || null
  }

  // ── Private ────────────────────────────────────────────────────────────────

  _substitute(content, substitutions) {
    let out = content
    for (const [placeholder, value] of Object.entries(substitutions)) {
      out = out.replaceAll(placeholder, value)
    }
    return out
  }
}

export const dashboardTemplate = new DashboardTemplate()
