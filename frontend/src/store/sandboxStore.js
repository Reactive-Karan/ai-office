/**
 * sandboxStore — Zustand state for the live sandbox panel.
 *
 * Tracks:
 *   - Which job's sandbox is open
 *   - Virtual file system (path → content)
 *   - Open file tabs + currently selected file
 *   - Process status (stopped / starting / running / error)
 *   - Streaming logs from stdout/stderr
 *   - Auto-fix status (fixing / fixed / failed / exhausted)
 *   - Preview refresh key (increment forces iframe rebuild)
 */

import { create } from 'zustand'

const MAX_LOGS = 2000  // max log entries to keep in memory

export const useSandboxStore = create((set, get) => ({

  // ── Lifecycle ──────────────────────────────────────────────────────────────
  isOpen:      false,
  jobId:       null,
  projectDir:  null,
  projectName: null,

  // ── File system ────────────────────────────────────────────────────────────
  files:         {},          // { relativePath: content (string) }
  loadingFiles:  false,
  selectedFile:  null,
  openFiles:     [],          // tab history (max 10)
  modifiedFiles: new Set(),   // paths edited locally but not yet saved

  // ── Process ────────────────────────────────────────────────────────────────
  processStatus: 'stopped',  // 'stopped' | 'starting' | 'running' | 'error'
  processPort:   null,

  // ── Logs ───────────────────────────────────────────────────────────────────
  logs: [],   // [{ type: 'stdout'|'stderr'|'system', text: string, ts: number }]

  // ── Preview ────────────────────────────────────────────────────────────────
  previewTab:       'preview',   // 'preview' | 'terminal'
  previewRefreshKey: 0,          // increment → iframe re-renders

  // ── Auto-fix ───────────────────────────────────────────────────────────────
  autoFix:           true,
  fixStatus:         null,   // null | 'fixing' | 'fixed' | 'failed' | 'exhausted'
  fixAttempts:       0,
  lastFixExplanation: null,
  lastError:         null,   // most recent detected error text

  // ── Actions ────────────────────────────────────────────────────────────────

  /** Called when a fullstack job completes (or user clicks "Open Sandbox"). */
  openSandbox: (jobId, projectDir, projectName) => set({
    isOpen:       true,
    jobId,
    projectDir,
    projectName:  projectName || 'project',
    // Reset all transient state
    files:         {},
    loadingFiles:  true,
    selectedFile:  null,
    openFiles:     [],
    modifiedFiles: new Set(),
    logs:          [],
    processStatus: 'stopped',
    processPort:   null,
    fixStatus:     null,
    fixAttempts:   0,
    lastFixExplanation: null,
    lastError:     null,
    previewRefreshKey: 0,
  }),

  closeSandbox: () => set({
    isOpen:       false,
    jobId:        null,
    projectDir:   null,
    files:        {},
    selectedFile: null,
    openFiles:    [],
    logs:         [],
    processStatus: 'stopped',
  }),

  // ── File system ────────────────────────────────────────────────────────────

  /** Called after GET /api/sandbox/files returns. */
  setFiles: (files) => {
    // Auto-select the most interesting entry point
    const PRIORITY = ['src/App.jsx', 'src/App.tsx', 'App.jsx', 'src/server.js', 'server.js', 'src/index.js']
    const first = PRIORITY.find(p => files[p])
      || Object.keys(files).find(p =>
          ['.jsx', '.tsx', '.js', '.ts'].some(ext => p.endsWith(ext)) && !p.startsWith('_reports')
        )

    set({ files, loadingFiles: false, selectedFile: first || null })
  },

  setLoadingFiles: (v) => set({ loadingFiles: v }),

  /** Select a file and add it to the open-tabs history. */
  selectFile: (path) => {
    const { openFiles } = get()
    const tabs = openFiles.includes(path)
      ? openFiles
      : [...openFiles.slice(-9), path]   // keep last 10
    set({ selectedFile: path, openFiles: tabs })
  },

  closeTab: (path) => {
    const { openFiles, selectedFile } = get()
    const remaining = openFiles.filter(p => p !== path)
    const newSelected = path === selectedFile
      ? (remaining[remaining.length - 1] || null)
      : selectedFile
    set({ openFiles: remaining, selectedFile: newSelected })
  },

  /** Track a local edit (not yet persisted). */
  updateFileContent: (path, content) => {
    const { files, modifiedFiles } = get()
    const modified = new Set(modifiedFiles)
    modified.add(path)
    set({ files: { ...files, [path]: content }, modifiedFiles: modified })
  },

  markFileSaved: (path) => {
    const { modifiedFiles } = get()
    const modified = new Set(modifiedFiles)
    modified.delete(path)
    set({ modifiedFiles: modified })
  },

  /** Incoming file change from the backend (e.g. auto-fix applied). */
  applyRemoteFileUpdate: (path, content) => {
    const { files, previewRefreshKey } = get()
    const isPreviewFile = ['.jsx', '.tsx', '.html', '.css', '.scss'].some(e => path.endsWith(e))
    set({
      files: { ...files, [path]: content },
      previewRefreshKey: isPreviewFile ? previewRefreshKey + 1 : previewRefreshKey,
    })
  },

  // ── Process ────────────────────────────────────────────────────────────────

  setProcessStatus: (status, port = null) => set(s => ({
    processStatus: status,
    processPort:   port ?? s.processPort,
  })),

  // ── Logs ───────────────────────────────────────────────────────────────────

  appendLog: (entry) => set(s => {
    const logs = s.logs.length >= MAX_LOGS
      ? [...s.logs.slice(1 - MAX_LOGS), entry]
      : [...s.logs, entry]
    return { logs }
  }),

  clearLogs: () => set({ logs: [] }),

  // ── Preview ────────────────────────────────────────────────────────────────

  setPreviewTab: (tab) => set({ previewTab: tab }),
  refreshPreview: () => set(s => ({ previewRefreshKey: s.previewRefreshKey + 1 })),

  // ── Auto-fix ───────────────────────────────────────────────────────────────

  setAutoFix: (v) => set({ autoFix: v }),

  setFixStatus: (status, opts = {}) => set({
    fixStatus:          status,
    fixAttempts:        opts.attempts         ?? get().fixAttempts,
    lastFixExplanation: opts.explanation      ?? get().lastFixExplanation,
  }),

  setLastError: (error) => set({ lastError: error }),
}))
