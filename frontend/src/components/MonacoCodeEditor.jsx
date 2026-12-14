import React, { useState, useEffect, useCallback, useMemo } from 'react'
import Editor from '@monaco-editor/react'
import { useOfficeStore } from '../store/officeStore'

// ── Language detection ──────────────────────────────────────────────
const EXT_TO_MONACO = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript',
  ts: 'typescript', tsx: 'typescript',
  json: 'json', css: 'css', scss: 'scss',
  html: 'html', xml: 'xml', svg: 'xml',
  md: 'markdown', yaml: 'yaml', yml: 'yaml',
  dockerfile: 'dockerfile', sh: 'shell', bash: 'shell',
  py: 'python', rb: 'ruby', go: 'go', rs: 'rust',
  sql: 'sql', graphql: 'graphql',
  txt: 'plaintext', env: 'plaintext', gitignore: 'plaintext',
}

function getMonacoLanguage(filename) {
  if (!filename) return 'plaintext'
  if (filename === 'Dockerfile') return 'dockerfile'
  if (filename.startsWith('.env')) return 'plaintext'
  const ext = filename.split('.').pop().toLowerCase()
  return EXT_TO_MONACO[ext] || 'plaintext'
}

function getFileIcon(name) {
  if (!name) return '📄'
  if (name === 'package.json') return '📦'
  if (name.endsWith('.jsx') || name.endsWith('.tsx')) return '⚛️'
  if (name.endsWith('.js') || name.endsWith('.mjs')) return '🟨'
  if (name.endsWith('.ts')) return '🔷'
  if (name.endsWith('.json')) return '📋'
  if (name.endsWith('.css') || name.endsWith('.scss')) return '🎨'
  if (name.endsWith('.html')) return '🌐'
  if (name.endsWith('.md')) return '📝'
  if (name.endsWith('.yml') || name.endsWith('.yaml')) return '⚙️'
  if (name === 'Dockerfile' || name.endsWith('.dockerfile')) return '🐳'
  if (name.endsWith('.env') || name.startsWith('.env')) return '🔐'
  if (name.endsWith('.test.js') || name.endsWith('.spec.js')) return '🧪'
  if (name.endsWith('.sh')) return '💲'
  return '📄'
}

// ── Build file tree ─────────────────────────────────────────────────
function buildFileTree(files) {
  const tree = { name: '', children: {}, isDir: true }
  Object.keys(files).forEach(filepath => {
    const parts = filepath.split('/')
    let node = tree
    parts.forEach((part, i) => {
      if (i === parts.length - 1) {
        node.children[part] = { name: part, path: filepath, isDir: false }
      } else {
        if (!node.children[part]) {
          node.children[part] = { name: part, children: {}, isDir: true, path: parts.slice(0, i + 1).join('/') }
        }
        node = node.children[part]
      }
    })
  })
  return tree
}

// ── Tree Node ───────────────────────────────────────────────────────
function TreeNode({ node, depth, selectedFile, onSelect, expandedDirs, toggleDir }) {
  if (!node.isDir) {
    const isActive = selectedFile === node.path
    return (
      <div
        onClick={() => onSelect(node.path)}
        title={node.path}
        style={{
          display: 'flex', alignItems: 'center', gap: 6,
          padding: `3px 8px 3px ${12 + depth * 14}px`,
          cursor: 'pointer',
          background: isActive ? '#1e293b' : 'transparent',
          color: isActive ? '#e2e8f0' : '#94a3b8',
          borderLeft: isActive ? '2px solid #3b82f6' : '2px solid transparent',
          fontSize: 12, fontFamily: "'JetBrains Mono', monospace",
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          transition: 'background 0.1s',
        }}
        onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = '#1e293b40' }}
        onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = 'transparent' }}
      >
        <span style={{ fontSize: 11, flexShrink: 0 }}>{getFileIcon(node.name)}</span>
        <span>{node.name}</span>
      </div>
    )
  }

  const isExpanded = expandedDirs.has(node.path || node.name)
  const children = Object.values(node.children).sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
    return a.name.localeCompare(b.name)
  })

  return (
    <div>
      {node.name && (
        <div
          onClick={() => toggleDir(node.path || node.name)}
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: `3px 8px 3px ${8 + depth * 14}px`,
            cursor: 'pointer', color: '#cbd5e1',
            fontSize: 12, fontFamily: "'JetBrains Mono', monospace",
            fontWeight: 600, transition: 'background 0.1s',
          }}
          onMouseEnter={e => e.currentTarget.style.background = '#1e293b40'}
          onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
        >
          <span style={{ fontSize: 9, color: '#64748b', display: 'inline-block', transition: 'transform 0.15s', transform: isExpanded ? 'rotate(90deg)' : 'rotate(0)' }}>▶</span>
          <span style={{ fontSize: 11 }}>📁</span>
          <span>{node.name}</span>
        </div>
      )}
      {(isExpanded || !node.name) && children.map(child => (
        <TreeNode
          key={child.path || child.name}
          node={child}
          depth={node.name ? depth + 1 : depth}
          selectedFile={selectedFile}
          onSelect={onSelect}
          expandedDirs={expandedDirs}
          toggleDir={toggleDir}
        />
      ))}
    </div>
  )
}

// ── Tab Bar ─────────────────────────────────────────────────────────
function TabBar({ openFiles, activeFile, onSelect, onClose }) {
  return (
    <div style={{
      display: 'flex', background: '#0f172a', borderBottom: '1px solid #1e293b',
      overflowX: 'auto', flexShrink: 0, height: 34,
      scrollbarWidth: 'none',
    }}>
      {openFiles.map(filepath => {
        const name = filepath.split('/').pop()
        const isActive = activeFile === filepath
        return (
          <div
            key={filepath}
            onClick={() => onSelect(filepath)}
            title={filepath}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '0 12px', cursor: 'pointer', flexShrink: 0,
              background: isActive ? '#1e293b' : 'transparent',
              borderBottom: isActive ? '2px solid #3b82f6' : '2px solid transparent',
              borderRight: '1px solid #1e293b',
              color: isActive ? '#e2e8f0' : '#64748b',
              fontSize: 11, fontFamily: "'JetBrains Mono', monospace",
              whiteSpace: 'nowrap', transition: 'background 0.1s',
            }}
          >
            <span style={{ fontSize: 10 }}>{getFileIcon(name)}</span>
            <span>{name}</span>
            <span
              onClick={e => { e.stopPropagation(); onClose(filepath) }}
              style={{ marginLeft: 4, fontSize: 13, color: '#475569', cursor: 'pointer', lineHeight: 1 }}
              onMouseEnter={e => e.currentTarget.style.color = '#ef4444'}
              onMouseLeave={e => e.currentTarget.style.color = '#475569'}
            >×</span>
          </div>
        )
      })}
    </div>
  )
}

// ── Main Component ──────────────────────────────────────────────────
export function MonacoCodeEditor({ onClose }) {
  const { currentJob } = useOfficeStore()
  const [selectedFile, setSelectedFile] = useState(null)
  const [openFiles, setOpenFiles] = useState([])
  const [editedFiles, setEditedFiles] = useState({})
  const [expandedDirs, setExpandedDirs] = useState(new Set())
  const [searchTerm, setSearchTerm] = useState('')
  const [sidebarWidth, setSidebarWidth] = useState(220)
  const [isDragging, setIsDragging] = useState(false)

  // Extract code files from job result
  const projectFiles = useMemo(() => {
    if (!currentJob?.result) return {}
    const { result } = currentJob
    const files = {}

    if (result.outputs) {
      Object.entries(result.outputs).forEach(([, content]) => {
        if (typeof content !== 'string') return
        const codeBlockRegex = /```(?:\w+)?\n(?:\/\/\s*(?:File:\s*)?|###\s*)?([^\n]+?\.\w+)\n([\s\S]*?)```/g
        let m
        while ((m = codeBlockRegex.exec(content)) !== null) {
          const filename = m[1].trim().replace(/^[*`#\s]+/, '').replace(/[*`#\s]+$/, '')
          if (filename && !filename.includes(' ') && filename.includes('.')) {
            files[filename] = m[2].trim()
          }
        }
      })
    }

    if (result.projectInfo?.codeFiles) {
      result.projectInfo.codeFiles.forEach(f => {
        if (!files[f]) files[f] = '// File content not available'
      })
    }

    // Add raw agent outputs as markdown reports
    if (result.outputs) {
      Object.entries(result.outputs).forEach(([key, content]) => {
        if (typeof content === 'string' && content.length > 0) {
          files[`_reports/${key}.md`] = content
        }
      })
    }

    return files
  }, [currentJob?.result])

  // Auto-expand dirs and select first file on load
  useEffect(() => {
    const dirs = new Set()
    Object.keys(projectFiles).forEach(filepath => {
      const parts = filepath.split('/')
      for (let i = 1; i < parts.length; i++) {
        dirs.add(parts.slice(0, i).join('/'))
      }
    })
    setExpandedDirs(dirs)

    const firstCode = Object.keys(projectFiles).find(f => !f.startsWith('_reports/'))
    if (firstCode) {
      setSelectedFile(firstCode)
      setOpenFiles([firstCode])
    }
  }, [projectFiles])

  const toggleDir = useCallback(path => {
    setExpandedDirs(prev => {
      const next = new Set(prev)
      next.has(path) ? next.delete(path) : next.add(path)
      return next
    })
  }, [])

  const selectFile = useCallback(filepath => {
    setSelectedFile(filepath)
    setOpenFiles(prev => prev.includes(filepath) ? prev : [...prev, filepath])
  }, [])

  const closeTab = useCallback(filepath => {
    setOpenFiles(prev => {
      const next = prev.filter(f => f !== filepath)
      if (selectedFile === filepath) {
        setSelectedFile(next.length > 0 ? next[next.length - 1] : null)
      }
      return next
    })
  }, [selectedFile])

  const handleEditorChange = useCallback((value) => {
    if (selectedFile) {
      setEditedFiles(prev => ({ ...prev, [selectedFile]: value }))
    }
  }, [selectedFile])

  const currentContent = editedFiles[selectedFile] ?? projectFiles[selectedFile] ?? ''
  const monacoLanguage = getMonacoLanguage(selectedFile)
  const isModified = selectedFile && editedFiles[selectedFile] !== undefined
  const fileCount = Object.keys(projectFiles).filter(f => !f.startsWith('_reports/')).length

  const filteredFiles = useMemo(() => {
    if (!searchTerm) return projectFiles
    const term = searchTerm.toLowerCase()
    return Object.fromEntries(Object.entries(projectFiles).filter(([k]) => k.toLowerCase().includes(term)))
  }, [projectFiles, searchTerm])

  const fileTree = useMemo(() => buildFileTree(filteredFiles), [filteredFiles])

  const handleDownload = () => {
    const allFiles = { ...projectFiles, ...editedFiles }
    const content = Object.entries(allFiles)
      .filter(([path]) => !path.startsWith('_reports/'))
      .map(([path, code]) => `// ===== ${path} =====\n${code}`)
      .join('\n\n')
    const blob = new Blob([content], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `ai-office-project-${currentJob?.id?.slice(0, 8) || 'export'}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  // Sidebar resize drag
  const startDrag = useCallback((e) => {
    e.preventDefault()
    setIsDragging(true)
    const startX = e.clientX
    const startW = sidebarWidth

    const onMove = (e) => {
      const delta = e.clientX - startX
      setSidebarWidth(Math.max(150, Math.min(400, startW + delta)))
    }
    const onUp = () => {
      setIsDragging(false)
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }, [sidebarWidth])

  if (!currentJob?.result) return null

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1100,
      display: 'flex', flexDirection: 'column',
      background: '#0f172a', color: '#e2e8f0',
    }}>

      {/* ── Title Bar ── */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 12px', height: 36, background: '#020617',
        borderBottom: '1px solid #1e293b', flexShrink: 0,
        fontFamily: "'JetBrains Mono', monospace",
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 14 }}>💻</span>
          <span style={{ fontSize: 12, fontWeight: 700, color: '#94a3b8' }}>AI Office — Code Editor</span>
          <span style={{ fontSize: 10, color: '#475569', background: '#1e293b', padding: '1px 8px', borderRadius: 10 }}>
            Monaco
          </span>
          <span style={{ fontSize: 10, color: '#475569', background: '#1e293b', padding: '1px 8px', borderRadius: 10 }}>
            {fileCount} files
          </span>
          {isModified && (
            <span style={{ fontSize: 10, color: '#f59e0b', background: '#451a0320', border: '1px solid #92400e', padding: '1px 8px', borderRadius: 10 }}>
              ● modified
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            onClick={handleDownload}
            style={{ background: 'transparent', border: '1px solid #334155', color: '#94a3b8', borderRadius: 5, padding: '3px 10px', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' }}
            onMouseEnter={e => e.currentTarget.style.borderColor = '#3b82f6'}
            onMouseLeave={e => e.currentTarget.style.borderColor = '#334155'}
          >
            ⬇ Export
          </button>
          <button
            onClick={onClose}
            style={{ background: 'transparent', border: '1px solid #334155', color: '#94a3b8', borderRadius: 5, padding: '3px 10px', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = '#ef4444'; e.currentTarget.style.color = '#ef4444' }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = '#334155'; e.currentTarget.style.color = '#94a3b8' }}
          >
            ✕ Close
          </button>
        </div>
      </div>

      {/* ── Body ── */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>

        {/* ── File Explorer Sidebar ── */}
        <div style={{
          width: sidebarWidth, flexShrink: 0,
          background: '#0b1120', borderRight: '1px solid #1e293b',
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
          userSelect: isDragging ? 'none' : 'auto',
        }}>
          {/* Sidebar header */}
          <div style={{
            padding: '8px 10px', borderBottom: '1px solid #1e293b',
            fontSize: 10, fontWeight: 700, color: '#475569',
            letterSpacing: 0.5, fontFamily: 'Inter, sans-serif',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}>
            <span>EXPLORER</span>
            <span style={{ color: '#334155' }}>{fileCount} files</span>
          </div>

          {/* Search */}
          <div style={{ padding: '6px 8px', borderBottom: '1px solid #1e293b' }}>
            <input
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search files..."
              style={{
                width: '100%', background: '#0f172a', border: '1px solid #1e293b',
                color: '#94a3b8', padding: '4px 8px', borderRadius: 5,
                fontSize: 11, fontFamily: "'JetBrains Mono', monospace",
                outline: 'none', boxSizing: 'border-box',
              }}
              onFocus={e => e.target.style.borderColor = '#3b82f6'}
              onBlur={e => e.target.style.borderColor = '#1e293b'}
            />
          </div>

          {/* File tree */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '4px 0' }}>
            {Object.keys(filteredFiles).length === 0 ? (
              <div style={{ padding: 16, textAlign: 'center', color: '#334155', fontSize: 11, fontFamily: 'Inter, sans-serif' }}>
                No files found
              </div>
            ) : (
              <TreeNode
                node={fileTree}
                depth={0}
                selectedFile={selectedFile}
                onSelect={selectFile}
                expandedDirs={expandedDirs}
                toggleDir={toggleDir}
              />
            )}
          </div>
        </div>

        {/* ── Resize handle ── */}
        <div
          onMouseDown={startDrag}
          style={{
            width: 4, flexShrink: 0, cursor: 'col-resize',
            background: isDragging ? '#3b82f6' : 'transparent',
            transition: 'background 0.15s',
          }}
          onMouseEnter={e => e.currentTarget.style.background = '#1e293b'}
          onMouseLeave={e => { if (!isDragging) e.currentTarget.style.background = 'transparent' }}
        />

        {/* ── Editor Area ── */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

          {/* Tab bar */}
          {openFiles.length > 0 && (
            <TabBar
              openFiles={openFiles}
              activeFile={selectedFile}
              onSelect={selectFile}
              onClose={closeTab}
            />
          )}

          {/* Monaco Editor */}
          {selectedFile ? (
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <Editor
                key={selectedFile}
                height="100%"
                language={monacoLanguage}
                value={currentContent}
                onChange={handleEditorChange}
                theme="vs-dark"
                options={{
                  fontSize: 13,
                  fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', 'Consolas', monospace",
                  fontLigatures: true,
                  lineHeight: 20,
                  minimap: { enabled: true, scale: 1 },
                  scrollBeyondLastLine: false,
                  wordWrap: 'off',
                  renderWhitespace: 'none',
                  tabSize: 2,
                  insertSpaces: true,
                  formatOnPaste: true,
                  smoothScrolling: true,
                  cursorBlinking: 'smooth',
                  cursorSmoothCaretAnimation: 'on',
                  bracketPairColorization: { enabled: true },
                  guides: { bracketPairs: true, indentation: true },
                  renderLineHighlight: 'line',
                  padding: { top: 8, bottom: 8 },
                  scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
                  overviewRulerLanes: 2,
                  suggest: { showKeywords: true, showSnippets: true },
                  quickSuggestions: true,
                  colorDecorators: true,
                }}
                loading={
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#475569', fontSize: 12, fontFamily: 'Inter, sans-serif' }}>
                    Loading editor...
                  </div>
                }
              />
            </div>
          ) : (
            <div style={{
              flex: 1, display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center',
              color: '#1e293b', gap: 12,
            }}>
              <div style={{ fontSize: 40 }}>💻</div>
              <div style={{ fontSize: 14, color: '#334155', fontFamily: 'Inter, sans-serif' }}>Select a file to view</div>
              <div style={{ fontSize: 11, color: '#1e293b', fontFamily: 'Inter, sans-serif' }}>{fileCount} files available</div>
            </div>
          )}

          {/* ── Status Bar ── */}
          <div style={{
            height: 22, background: '#020617', borderTop: '1px solid #1e293b',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '0 12px', flexShrink: 0,
            fontSize: 10, color: '#334155',
            fontFamily: "'JetBrains Mono', monospace",
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {selectedFile && (
                <>
                  <span style={{ color: '#475569' }}>{selectedFile}</span>
                  <span style={{ color: '#3b82f6' }}>{monacoLanguage}</span>
                  <span>{currentContent.split('\n').length} lines</span>
                </>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span>UTF-8</span>
              <span>Spaces: 2</span>
              {isModified && <span style={{ color: '#f59e0b' }}>● Unsaved changes</span>}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
