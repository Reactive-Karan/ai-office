import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { useOfficeStore } from '../store/officeStore'

// ── Syntax highlighting (simple regex-based, no dependencies) ───────
const KEYWORDS = /\b(import|export|from|const|let|var|function|return|if|else|for|while|switch|case|break|default|class|extends|new|this|async|await|try|catch|throw|typeof|instanceof|in|of|yield|delete|void|super)\b/g
const TYPES = /\b(string|number|boolean|null|undefined|true|false|NaN|Infinity)\b/g
const STRINGS = /(["'`])(?:(?=(\\?))\2.)*?\1/g
const COMMENTS_SINGLE = /(\/\/.*$)/gm
const COMMENTS_MULTI = /(\/\*[\s\S]*?\*\/)/g
const NUMBERS = /\b(\d+\.?\d*)\b/g
const FUNCTIONS = /\b([a-zA-Z_$][\w$]*)\s*\(/g
const JSX_TAGS = /(<\/?[A-Z][a-zA-Z0-9.]*)/g
const DECORATORS = /(@\w+)/g
const IMPORTS = /(['"])([@\w/.-]+)\1/g

function highlightCode(code, language) {
  if (!code) return ''
  // HTML-escape first
  let html = code
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

  // Apply syntax coloring via spans
  // Order matters: strings and comments first (they take priority)
  const tokens = []
  let match

  // Collect all tokens with positions
  const addTokens = (regex, className) => {
    regex.lastIndex = 0
    while ((match = regex.exec(html)) !== null) {
      tokens.push({ start: match.index, end: match.index + match[0].length, text: match[0], className })
    }
  }

  // For simple, non-overlapping highlighting
  if (['js', 'jsx', 'ts', 'tsx', 'javascript', 'typescript', 'mjs'].includes(language)) {
    html = html
      .replace(COMMENTS_MULTI, '<span class="ce-comment">$1</span>')
      .replace(COMMENTS_SINGLE, '<span class="ce-comment">$1</span>')
      .replace(STRINGS, '<span class="ce-string">$&</span>')
      .replace(KEYWORDS, '<span class="ce-keyword">$1</span>')
      .replace(TYPES, '<span class="ce-type">$1</span>')
      .replace(NUMBERS, '<span class="ce-number">$1</span>')
      .replace(JSX_TAGS, '<span class="ce-jsx-tag">$1</span>')
  } else if (['json'].includes(language)) {
    html = html
      .replace(STRINGS, '<span class="ce-string">$&</span>')
      .replace(NUMBERS, '<span class="ce-number">$1</span>')
      .replace(/\b(true|false|null)\b/g, '<span class="ce-type">$1</span>')
  } else if (['css', 'scss'].includes(language)) {
    html = html
      .replace(COMMENTS_MULTI, '<span class="ce-comment">$1</span>')
      .replace(STRINGS, '<span class="ce-string">$&</span>')
      .replace(/(#[0-9a-fA-F]{3,8})\b/g, '<span class="ce-number">$1</span>')
  } else if (['html', 'xml', 'svg'].includes(language)) {
    html = html
      .replace(/(&lt;\/?[\w-]+)/g, '<span class="ce-jsx-tag">$1</span>')
      .replace(/([\w-]+)=/g, '<span class="ce-keyword">$1</span>=')
      .replace(STRINGS, '<span class="ce-string">$&</span>')
  } else if (['dockerfile'].includes(language)) {
    html = html
      .replace(/^(FROM|RUN|COPY|WORKDIR|EXPOSE|CMD|ENTRYPOINT|ENV|ARG|ADD|LABEL|USER|VOLUME|HEALTHCHECK|SHELL|STOPSIGNAL)\b/gm, '<span class="ce-keyword">$1</span>')
      .replace(COMMENTS_SINGLE, '<span class="ce-comment">$1</span>')
      .replace(STRINGS, '<span class="ce-string">$&</span>')
  } else if (['yaml', 'yml'].includes(language)) {
    html = html
      .replace(/^(\s*[\w.-]+):/gm, '<span class="ce-keyword">$1</span>:')
      .replace(STRINGS, '<span class="ce-string">$&</span>')
      .replace(COMMENTS_SINGLE, '<span class="ce-comment">$1</span>')
  } else if (['md', 'markdown'].includes(language)) {
    html = html
      .replace(/^(#{1,6}\s.*$)/gm, '<span class="ce-keyword">$1</span>')
      .replace(/(\*\*.*?\*\*)/g, '<span class="ce-type">$1</span>')
      .replace(/(`[^`]+`)/g, '<span class="ce-string">$1</span>')
  }

  return html
}

function getLanguage(filename) {
  if (!filename) return 'text'
  const ext = filename.split('.').pop().toLowerCase()
  const map = {
    js: 'js', jsx: 'jsx', ts: 'ts', tsx: 'tsx', mjs: 'js',
    json: 'json', css: 'css', scss: 'scss', html: 'html', xml: 'xml', svg: 'svg',
    md: 'markdown', yaml: 'yaml', yml: 'yaml',
    dockerfile: 'dockerfile', sh: 'bash', py: 'python',
    env: 'text', txt: 'text', gitignore: 'text',
  }
  if (filename === 'Dockerfile') return 'dockerfile'
  if (filename.startsWith('.env')) return 'text'
  return map[ext] || 'text'
}

// ── File icon by extension ──────────────────────────────────────────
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
  return '📄'
}

// ── Build file tree structure from flat paths ───────────────────────
function buildFileTree(files) {
  const tree = { name: '', children: {}, isDir: true }

  Object.keys(files).forEach(filepath => {
    const parts = filepath.split('/')
    let node = tree
    parts.forEach((part, i) => {
      if (i === parts.length - 1) {
        // File
        node.children[part] = { name: part, path: filepath, isDir: false }
      } else {
        // Directory
        if (!node.children[part]) {
          node.children[part] = { name: part, children: {}, isDir: true, path: parts.slice(0, i + 1).join('/') }
        }
        node = node.children[part]
      }
    })
  })

  return tree
}

// ── File Tree Node Component ────────────────────────────────────────
function TreeNode({ node, depth, selectedFile, onSelect, expandedDirs, toggleDir }) {
  if (!node.isDir) {
    const isActive = selectedFile === node.path
    return (
      <div
        onClick={() => onSelect(node.path)}
        style={{
          display: 'flex', alignItems: 'center', gap: 6,
          padding: '3px 8px 3px ' + (12 + depth * 14) + 'px',
          cursor: 'pointer',
          background: isActive ? '#1e293b' : 'transparent',
          color: isActive ? '#e2e8f0' : '#94a3b8',
          borderLeft: isActive ? '2px solid #3b82f6' : '2px solid transparent',
          fontSize: 12, fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace",
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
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
            padding: '3px 8px 3px ' + (8 + depth * 14) + 'px',
            cursor: 'pointer', color: '#cbd5e1',
            fontSize: 12, fontFamily: "'JetBrains Mono', monospace",
            fontWeight: 600,
          }}
          onMouseEnter={e => e.currentTarget.style.background = '#1e293b40'}
          onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
        >
          <span style={{ fontSize: 9, color: '#64748b', transition: 'transform 0.15s', transform: isExpanded ? 'rotate(90deg)' : 'rotate(0)' }}>▶</span>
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
    }}>
      {openFiles.map(filepath => {
        const name = filepath.split('/').pop()
        const isActive = activeFile === filepath
        return (
          <div
            key={filepath}
            onClick={() => onSelect(filepath)}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '0 12px', cursor: 'pointer',
              background: isActive ? '#1e293b' : 'transparent',
              borderBottom: isActive ? '2px solid #3b82f6' : '2px solid transparent',
              borderRight: '1px solid #1e293b',
              color: isActive ? '#e2e8f0' : '#64748b',
              fontSize: 11, fontFamily: "'JetBrains Mono', monospace",
              whiteSpace: 'nowrap', minWidth: 0, flexShrink: 0,
            }}
          >
            <span style={{ fontSize: 10 }}>{getFileIcon(name)}</span>
            <span>{name}</span>
            <span
              onClick={e => { e.stopPropagation(); onClose(filepath) }}
              style={{
                marginLeft: 4, fontSize: 12, color: '#475569',
                cursor: 'pointer', padding: '0 2px', borderRadius: 2,
              }}
              onMouseEnter={e => e.currentTarget.style.color = '#ef4444'}
              onMouseLeave={e => e.currentTarget.style.color = '#475569'}
            >×</span>
          </div>
        )
      })}
    </div>
  )
}

// ── Main Code Editor Component ──────────────────────────────────────
export function CodeEditor({ onClose }) {
  const { currentJob } = useOfficeStore()
  const [selectedFile, setSelectedFile] = useState(null)
  const [openFiles, setOpenFiles] = useState([])
  const [editedFiles, setEditedFiles] = useState({}) // filepath → content
  const [expandedDirs, setExpandedDirs] = useState(new Set())
  const [searchTerm, setSearchTerm] = useState('')
  const [showMinimap, setShowMinimap] = useState(true)
  const codeRef = useRef(null)
  const editorRef = useRef(null)

  // Extract code files from the current job result
  const projectFiles = useMemo(() => {
    if (!currentJob?.result) return {}
    const { result } = currentJob
    const files = {}

    // Collect files from all outputs
    if (result.outputs) {
      Object.entries(result.outputs).forEach(([key, content]) => {
        if (typeof content !== 'string') return
        // Extract code blocks with filenames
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

    // Add from projectInfo if available
    if (result.projectInfo?.codeFiles) {
      result.projectInfo.codeFiles.forEach(f => {
        if (!files[f]) files[f] = '// File content not available in viewer'
      })
    }

    // Add raw outputs as viewable markdown files
    if (result.outputs) {
      Object.entries(result.outputs).forEach(([key, content]) => {
        if (typeof content === 'string' && content.length > 0) {
          files[`_reports/${key}.md`] = content
        }
      })
    }

    return files
  }, [currentJob?.result])

  // Auto-expand all dirs on first load
  useEffect(() => {
    const dirs = new Set()
    Object.keys(projectFiles).forEach(filepath => {
      const parts = filepath.split('/')
      for (let i = 1; i < parts.length; i++) {
        dirs.add(parts.slice(0, i).join('/'))
      }
    })
    setExpandedDirs(dirs)

    // Auto-select first file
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

  const currentContent = editedFiles[selectedFile] ?? projectFiles[selectedFile] ?? ''
  const language = getLanguage(selectedFile)
  const highlighted = useMemo(() => highlightCode(currentContent, language), [currentContent, language])
  const lineCount = currentContent.split('\n').length
  const fileTree = useMemo(() => buildFileTree(projectFiles), [projectFiles])
  const isModified = editedFiles[selectedFile] !== undefined

  // Filter files by search
  const filteredFiles = useMemo(() => {
    if (!searchTerm) return projectFiles
    const term = searchTerm.toLowerCase()
    return Object.fromEntries(
      Object.entries(projectFiles).filter(([k]) => k.toLowerCase().includes(term))
    )
  }, [projectFiles, searchTerm])
  const filteredTree = useMemo(() => buildFileTree(filteredFiles), [filteredFiles])

  // Download all files as content
  const handleDownload = () => {
    const blob = new Blob(
      Object.entries(projectFiles).map(([path, content]) => `// === ${path} ===\n${content}\n\n`),
      { type: 'text/plain' }
    )
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `project-files-${currentJob?.id || 'export'}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!currentJob?.result) return null

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1100,
      display: 'flex', flexDirection: 'column',
      background: '#0f172a', color: '#e2e8f0',
      fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', 'Consolas', monospace",
    }}>
      {/* ── Title Bar ── */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 12px', height: 36, background: '#020617',
        borderBottom: '1px solid #1e293b', flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 14 }}>💻</span>
          <span style={{ fontSize: 12, fontWeight: 700, color: '#94a3b8' }}>AI Office Code Editor</span>
          <span style={{ fontSize: 10, color: '#475569', background: '#1e293b', padding: '1px 8px', borderRadius: 10 }}>
            {Object.keys(projectFiles).filter(f => !f.startsWith('_reports/')).length} files
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button onClick={handleDownload} style={{
            background: 'transparent', border: '1px solid #334155', color: '#94a3b8',
            padding: '3px 10px', borderRadius: 4, cursor: 'pointer', fontSize: 11,
          }}>⬇ Export</button>
          <button onClick={onClose} style={{
            background: 'transparent', border: '1px solid #334155', color: '#94a3b8',
            padding: '3px 10px', borderRadius: 4, cursor: 'pointer', fontSize: 11,
          }}>✕ Close</button>
        </div>
      </div>

      {/* ── Main Layout ── */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>

        {/* ── Sidebar (Explorer) ── */}
        <div style={{
          width: 220, flexShrink: 0, background: '#0f172a',
          borderRight: '1px solid #1e293b', display: 'flex', flexDirection: 'column',
          overflow: 'hidden',
        }}>
          {/* Explorer header */}
          <div style={{
            padding: '8px 12px', fontSize: 10, fontWeight: 700, color: '#475569',
            letterSpacing: 1.2, borderBottom: '1px solid #1e293b', textTransform: 'uppercase',
          }}>Explorer</div>

          {/* Search */}
          <div style={{ padding: '6px 8px', borderBottom: '1px solid #1e293b' }}>
            <input
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search files..."
              style={{
                width: '100%', background: '#1e293b', border: '1px solid #334155',
                color: '#e2e8f0', padding: '4px 8px', borderRadius: 3, fontSize: 11,
                fontFamily: 'inherit', outline: 'none',
              }}
              onFocus={e => e.target.style.borderColor = '#3b82f6'}
              onBlur={e => e.target.style.borderColor = '#334155'}
            />
          </div>

          {/* File tree */}
          <div style={{ flex: 1, overflowY: 'auto', paddingTop: 4 }}>
            <TreeNode
              node={searchTerm ? filteredTree : fileTree}
              depth={0}
              selectedFile={selectedFile}
              onSelect={selectFile}
              expandedDirs={expandedDirs}
              toggleDir={toggleDir}
            />
          </div>

          {/* File count footer */}
          <div style={{
            padding: '6px 12px', borderTop: '1px solid #1e293b',
            fontSize: 10, color: '#475569',
          }}>
            {Object.keys(projectFiles).length} files
          </div>
        </div>

        {/* ── Editor Area ── */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {/* Tab bar */}
          <TabBar
            openFiles={openFiles}
            activeFile={selectedFile}
            onSelect={setSelectedFile}
            onClose={closeTab}
          />

          {/* Breadcrumb */}
          {selectedFile && (
            <div style={{
              padding: '4px 16px', borderBottom: '1px solid #1e293b',
              fontSize: 11, color: '#64748b', background: '#0f172a',
              display: 'flex', alignItems: 'center', gap: 4,
            }}>
              {selectedFile.split('/').map((part, i, arr) => (
                <React.Fragment key={i}>
                  {i > 0 && <span style={{ color: '#334155' }}>/</span>}
                  <span style={{ color: i === arr.length - 1 ? '#e2e8f0' : '#64748b' }}>{part}</span>
                </React.Fragment>
              ))}
              {isModified && <span style={{ color: '#f59e0b', marginLeft: 8, fontSize: 10 }}>● Modified</span>}
              <span style={{ marginLeft: 'auto', color: '#475569', fontSize: 10 }}>
                {language} | {lineCount} lines | {currentContent.length} chars
              </span>
            </div>
          )}

          {/* Code viewer */}
          {selectedFile ? (
            <div ref={editorRef} style={{
              flex: 1, overflow: 'auto', display: 'flex',
              background: '#0f172a',
            }}>
              {/* Line numbers */}
              <div style={{
                padding: '12px 0', background: '#0f172a', borderRight: '1px solid #1e293b',
                userSelect: 'none', flexShrink: 0, textAlign: 'right',
                minWidth: 50,
              }}>
                {Array.from({ length: lineCount }, (_, i) => (
                  <div key={i} style={{
                    padding: '0 12px 0 8px', fontSize: 12, lineHeight: '20px',
                    color: '#334155', fontFamily: 'inherit',
                  }}>{i + 1}</div>
                ))}
              </div>

              {/* Code content */}
              <div style={{ flex: 1, position: 'relative' }}>
                <pre
                  ref={codeRef}
                  style={{
                    margin: 0, padding: '12px 16px', fontSize: 12, lineHeight: '20px',
                    color: '#e2e8f0', fontFamily: 'inherit',
                    whiteSpace: 'pre', overflow: 'visible',
                    minHeight: '100%',
                  }}
                  dangerouslySetInnerHTML={{ __html: highlighted }}
                />
              </div>
            </div>
          ) : (
            <div style={{
              flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
              flexDirection: 'column', gap: 12, color: '#475569',
            }}>
              <span style={{ fontSize: 48 }}>💻</span>
              <span style={{ fontSize: 14 }}>Select a file to view</span>
              <span style={{ fontSize: 11, color: '#334155' }}>
                {Object.keys(projectFiles).filter(f => !f.startsWith('_reports/')).length} code files available
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ── Status Bar ── */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 12px', height: 24, background: '#3b82f6',
        flexShrink: 0, fontSize: 11, color: '#fff',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span>🏢 AI Office</span>
          <span>{selectedFile || 'No file selected'}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span>{language.toUpperCase()}</span>
          <span>Ln {lineCount}</span>
          <span>UTF-8</span>
        </div>
      </div>

      {/* ── CSS for syntax highlighting ── */}
      <style>{`
        .ce-keyword { color: #c084fc; font-weight: 600; }
        .ce-type { color: #38bdf8; }
        .ce-string { color: #86efac; }
        .ce-comment { color: #475569; font-style: italic; }
        .ce-number { color: #fb923c; }
        .ce-jsx-tag { color: #f472b6; }
        .ce-function { color: #fbbf24; }
        .ce-decorator { color: #c084fc; }

        /* Scrollbar styling */
        .code-editor-scroll::-webkit-scrollbar { width: 10px; height: 10px; }
        .code-editor-scroll::-webkit-scrollbar-track { background: #0f172a; }
        .code-editor-scroll::-webkit-scrollbar-thumb { background: #334155; border-radius: 4px; }
        .code-editor-scroll::-webkit-scrollbar-thumb:hover { background: #475569; }
      `}</style>
    </div>
  )
}
