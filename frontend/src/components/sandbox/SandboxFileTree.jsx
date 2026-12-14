/**
 * SandboxFileTree — File navigator for the sandbox panel.
 *
 * Renders a collapsible folder tree built from the flat { path: content }
 * map in sandboxStore. Click a file to open it in the Monaco editor.
 * Modified (unsaved) files are highlighted in amber.
 */

import { useState } from 'react'
import { useSandboxStore } from '../../store/sandboxStore'

// ── File icon map ─────────────────────────────────────────────────────────────

const EXT_ICONS = {
  jsx: '⚛', tsx: '⚛',
  js: '📄', ts: '📄', mjs: '📄', cjs: '📄',
  json: '⚙', jsonc: '⚙',
  css: '🎨', scss: '🎨', sass: '🎨', less: '🎨',
  html: '🌐',
  md: '📝', mdx: '📝',
  yml: '🐋', yaml: '🐋',
  sh: '⚡', bash: '⚡',
  env: '🔑',
  sql: '🗄', prisma: '🗄',
  graphql: '🔷', gql: '🔷',
}

function fileIcon(filePath) {
  const name = filePath.split('/').pop().toLowerCase()
  const ext  = name.split('.').pop()
  if (name === 'dockerfile' || name === '.dockerignore') return '🐋'
  if (name === 'package.json' || name === 'package-lock.json') return '📦'
  if (name.startsWith('.env'))  return '🔑'
  if (name === 'readme.md')     return '📖'
  return EXT_ICONS[ext] || '📄'
}

// ── Tree builder ─────────────────────────────────────────────────────────────

/**
 * Convert flat { 'a/b/c.js': content } into a nested object:
 * { a: { b: { 'c.js': 'a/b/c.js' } } }
 * Leaf values are the full paths (strings); folder values are objects.
 */
function buildTree(filePaths) {
  const root = {}
  for (const filePath of filePaths) {
    const parts = filePath.split('/')
    let node = root
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      if (i === parts.length - 1) {
        node[part] = filePath          // leaf
      } else {
        if (typeof node[part] !== 'object') node[part] = {}
        node = node[part]
      }
    }
  }
  return root
}

// ── TreeNode ──────────────────────────────────────────────────────────────────

function TreeNode({ name, value, depth, modifiedFiles, selectedFile, selectFile }) {
  const [open, setOpen] = useState(depth < 2)

  // ── Leaf (file) ──────────────────────────────────────────────────────
  if (typeof value === 'string') {
    const isSelected = selectedFile === value
    const isModified = modifiedFiles.has(value)

    return (
      <div
        onClick={() => selectFile(value)}
        title={value}
        style={{
          display:     'flex',
          alignItems:  'center',
          gap:          5,
          padding:     '3px 6px',
          paddingLeft:  8 + depth * 14,
          cursor:       'pointer',
          borderRadius: 4,
          userSelect:   'none',
          background:   isSelected ? 'rgba(59,130,246,0.20)' : 'transparent',
          color:        isSelected ? '#93c5fd' : isModified ? '#fde68a' : '#9ca3af',
          fontSize:     12,
          whiteSpace:   'nowrap',
          overflow:     'hidden',
          transition:   'background 0.1s',
        }}
        onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background = 'rgba(255,255,255,0.05)' }}
        onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background = 'transparent' }}
      >
        <span style={{ fontSize: 11, flexShrink: 0 }}>{fileIcon(value)}</span>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', flex: 1 }}>{name}</span>
        {isModified && (
          <span style={{ color: '#f59e0b', fontSize: 9, flexShrink: 0 }}>●</span>
        )}
      </div>
    )
  }

  // ── Folder ────────────────────────────────────────────────────────────
  const children = Object.entries(value).sort(([an, av], [bn, bv]) => {
    const aFolder = typeof av !== 'string'
    const bFolder = typeof bv !== 'string'
    if (aFolder !== bFolder) return aFolder ? -1 : 1
    return an.localeCompare(bn)
  })

  return (
    <div>
      <div
        onClick={() => setOpen(o => !o)}
        style={{
          display:     'flex',
          alignItems:  'center',
          gap:          5,
          padding:     '3px 6px',
          paddingLeft:  8 + depth * 14,
          cursor:       'pointer',
          userSelect:   'none',
          color:        '#6b7280',
          fontSize:     12,
          fontWeight:   600,
        }}
        onMouseEnter={e => { e.currentTarget.style.color = '#9ca3af' }}
        onMouseLeave={e => { e.currentTarget.style.color = '#6b7280' }}
      >
        <span style={{ fontSize: 9, color: '#4b5563', width: 10, flexShrink: 0 }}>
          {open ? '▼' : '▶'}
        </span>
        <span style={{ fontSize: 11, flexShrink: 0 }}>📁</span>
        <span style={{ color: '#9ca3af' }}>{name}</span>
      </div>

      {open && children.map(([childName, childValue]) => (
        <TreeNode
          key={childName}
          name={childName}
          value={childValue}
          depth={depth + 1}
          modifiedFiles={modifiedFiles}
          selectedFile={selectedFile}
          selectFile={selectFile}
        />
      ))}
    </div>
  )
}

// ── Main ─────────────────────────────────────────────────────────────────────

export function SandboxFileTree() {
  const { files, selectedFile, selectFile, modifiedFiles, loadingFiles } = useSandboxStore()

  if (loadingFiles) {
    return (
      <div style={{ padding: 16, color: '#4b5563', fontSize: 11, textAlign: 'center' }}>
        <div style={{ marginBottom: 8, fontSize: 18 }}>⏳</div>
        Loading files…
      </div>
    )
  }

  if (Object.keys(files).length === 0) {
    return (
      <div style={{ padding: 16, color: '#4b5563', fontSize: 11, textAlign: 'center' }}>
        <div style={{ marginBottom: 8, fontSize: 18 }}>📂</div>
        No files loaded
      </div>
    )
  }

  const tree    = buildTree(Object.keys(files))
  const entries = Object.entries(tree).sort(([an, av], [bn, bv]) => {
    const aFolder = typeof av !== 'string'
    const bFolder = typeof bv !== 'string'
    if (aFolder !== bFolder) return aFolder ? -1 : 1
    return an.localeCompare(bn)
  })

  return (
    <div style={{ overflowY: 'auto', flex: 1, paddingBottom: 8, paddingTop: 4 }}>
      {entries.map(([name, value]) => (
        <TreeNode
          key={name}
          name={name}
          value={value}
          depth={0}
          modifiedFiles={modifiedFiles}
          selectedFile={selectedFile}
          selectFile={selectFile}
        />
      ))}
    </div>
  )
}
