/**
 * SandboxPreview — Instant browser-side preview of generated code.
 *
 * Strategy per project type:
 *
 *   HTML project (has index.html)
 *     → Inline all linked CSS + JS, render as blob URL in iframe.
 *
 *   React project (has src/App.jsx or App.jsx)
 *     → Build a self-contained HTML page that:
 *         • loads React 18 + ReactDOM UMD from CDN
 *         • loads Babel Standalone for JSX→JS transpilation in-browser
 *         • strips `import` statements, replaces them with stubs
 *         • concatenates all .jsx/.tsx files under <script type="text/babel">
 *         • stubs fetch / axios so API calls don't crash the preview
 *         • mounts the App component
 *
 *   Unknown
 *     → Shows a placeholder card listing the detected files.
 *
 * The iframe gets a fresh `srcDoc` whenever `previewRefreshKey` changes
 * (i.e., after any file is saved or an auto-fix is applied).
 */

import { useMemo } from 'react'
import { useSandboxStore } from '../../store/sandboxStore'

// ── HTML builder helpers ──────────────────────────────────────────────────────

/**
 * Strip ES-module import statements from JSX/TSX files.
 * Returns the cleaned source + collected CSS imports.
 */
function transformForBrowser(code) {
  const cssImports = []

  // Collect CSS import paths before stripping them
  code = code.replace(/^import\s+['"](.+\.(?:css|scss|sass|less))['"]\s*;?\s*$/gm, (_, p) => {
    cssImports.push(p)
    return ''
  })

  // Strip all remaining import statements
  // Handles: import X from '...', import { X } from '...', import '...'
  code = code.replace(/^import\s[\s\S]*?['"][^'"]+['"]\s*;?\s*$/gm, '')

  // Replace export declarations with plain declarations
  code = code
    .replace(/export\s+default\s+function\s+(\w+)/g, 'function $1')
    .replace(/export\s+default\s+class\s+(\w+)/g,    'class $1')
    .replace(/export\s+(const|let|var|function|class)\s+/g, '$1 ')
    .replace(/^export\s+default\s+(\w+)\s*;?\s*$/gm, '')  // bare re-export
    .replace(/^export\s*\{[^}]*\}\s*;?\s*$/gm, '')         // named export group

  return { code: code.trim(), cssImports }
}

/** Build a single concatenated script from all JSX files in the file tree. */
function buildCombinedScript(files) {
  const chunks = []
  const processOrder = _topoSort(files)

  for (const filePath of processOrder) {
    const content = files[filePath]
    if (!content) continue
    const { code } = transformForBrowser(content)
    if (code.trim().length < 10) continue

    chunks.push(`// ─── ${filePath} ───`)
    chunks.push(code)
    chunks.push('')
  }

  return chunks.join('\n')
}

/**
 * Very simple topological sort: files that are imported by others come first.
 * Heuristic: depth-first traversal starting from App.jsx.
 */
function _topoSort(files) {
  const keys = Object.keys(files).filter(p =>
    (p.endsWith('.jsx') || p.endsWith('.tsx')) && !p.startsWith('_reports')
  )

  // Put the root App last (so it can reference everything above)
  const appIndex = keys.findIndex(p => /\/App\.(jsx|tsx)$|^App\.(jsx|tsx)$/.test(p))
  if (appIndex > 0) {
    const [app] = keys.splice(appIndex, 1)
    keys.push(app)
  }

  return keys
}

/** Build the full HTML page for a React preview. */
function buildReactHTML(files) {
  // Collect all CSS
  const cssContent = Object.entries(files)
    .filter(([p]) => (p.endsWith('.css') || p.endsWith('.scss')) && !p.startsWith('_reports'))
    .map(([, c]) => c)
    .join('\n/* ---------- */\n')

  const combinedScript = buildCombinedScript(files)

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AI Office — Preview</title>

  <!-- React + ReactDOM UMD (loaded before Babel transpiles JSX) -->
  <script src="https://unpkg.com/react@18/umd/react.development.js" crossorigin></script>
  <script src="https://unpkg.com/react-dom@18/umd/react-dom.development.js" crossorigin></script>

  <!-- Babel Standalone — transpiles <script type="text/babel"> blocks -->
  <script src="https://unpkg.com/@babel/standalone@7.23.6/babel.min.js"></script>

  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
    #root { min-height: 100vh; }
    ${cssContent}
  </style>
</head>
<body>
  <div id="root"></div>

  <script type="text/babel" data-presets="react">
    /* ── React hooks available as globals ─────────────────────── */
    const {
      useState, useEffect, useRef, useCallback,
      useMemo, useReducer, useContext, useId,
      createContext, memo, forwardRef, Fragment,
      Suspense, lazy
    } = React;

    /* ── API / routing stubs ─────────────────────────────────── */
    // Intercept fetch so API calls return plausible mock data
    const _origFetch = window.fetch;
    window.fetch = (url, opts = {}) => {
      if (typeof url === 'string' && !url.startsWith('http')) {
        console.log('[Preview] fetch intercepted:', url);
        return Promise.resolve({
          ok: true, status: 200,
          json: () => Promise.resolve({ data: [], items: [], results: [], id: 1, success: true, message: 'Preview mode' }),
          text: () => Promise.resolve(''),
          headers: { get: () => 'application/json' },
        });
      }
      return _origFetch(url, opts);
    };

    const axios = {
      get:    (url) => { console.log('[Preview] axios.get:', url); return Promise.resolve({ data: { data: [], items: [], results: [] } }); },
      post:   (url, d) => Promise.resolve({ data: { id: Date.now(), ...d, success: true } }),
      put:    (url, d) => Promise.resolve({ data: { ...d, success: true } }),
      delete: ()      => Promise.resolve({ data: { success: true } }),
      patch:  (url,d) => Promise.resolve({ data: { ...d, success: true } }),
      create: () => axios,
      defaults: { baseURL: '', headers: { common: {} } },
      interceptors: { request: { use: () => {} }, response: { use: () => {} } },
    };

    // Minimal router stub
    const useNavigate = () => (path) => console.log('[Preview] navigate:', path);
    const useLocation = () => ({ pathname: '/', search: '', hash: '', state: null });
    const useParams   = () => ({});
    const Link        = ({ to, children, ...props }) => React.createElement('a', { href: to, ...props }, children);
    const NavLink     = Link;
    const Route       = () => null;
    const Routes      = ({ children }) => {
      const kids = React.Children.toArray(children);
      return kids.length ? kids[0] : null;
    };
    const BrowserRouter = ({ children }) => React.createElement(React.Fragment, null, children);
    const MemoryRouter  = BrowserRouter;

    /* ── Combined component code ─────────────────────────────── */
${combinedScript}

    /* ── Mount ───────────────────────────────────────────────── */
    try {
      const Root = typeof App   !== 'undefined' ? App
                 : typeof Home  !== 'undefined' ? Home
                 : typeof Index !== 'undefined' ? Index
                 : typeof Main  !== 'undefined' ? Main
                 : () => React.createElement('div', {
                     style: { padding: 32, color: '#ef4444', fontFamily: 'monospace', background: '#1a1a2e', minHeight: '100vh' }
                   }, '⚠ No App component found in this project.');

      ReactDOM.createRoot(document.getElementById('root')).render(
        React.createElement(Root)
      );
    } catch (err) {
      document.getElementById('root').innerHTML =
        '<div style="padding:24px;color:#fca5a5;font-family:monospace;background:#1a0a0a;min-height:100vh">' +
        '<div style="font-size:18px;margin-bottom:12px">⚠ Preview render error</div>' +
        '<pre style="font-size:12px;white-space:pre-wrap;color:#fca5a5">' + err.stack + '</pre>' +
        '<div style="margin-top:16px;font-size:11px;color:#6b7280">This happens when JSX uses imports that cannot be resolved in preview mode.<br>Run the project locally with npm run dev for full support.</div>' +
        '</div>';
    }
  </script>
</body>
</html>`
}

/** Build an HTML preview from a plain index.html (non-React project). */
function buildHTMLPreview(htmlContent, files) {
  // Inline linked stylesheets
  let result = htmlContent.replace(
    /<link[^>]+rel=["']stylesheet["'][^>]+href=["']([^"']+)["'][^>]*\/?>/gi,
    (match, href) => {
      const rel  = href.replace(/^\.?\//, '')
      const css  = files[rel] || files[`public/${rel}`] || files[`src/${rel}`]
      if (css) return `<style>/* ${href} */\n${css}\n</style>`
      return match
    }
  )

  // Inline local script tags
  result = result.replace(
    /<script[^>]+src=["']([^"']+)["'][^>]*><\/script>/gi,
    (match, src) => {
      if (src.startsWith('http')) return match
      const rel = src.replace(/^\.?\//, '')
      const js  = files[rel] || files[`public/${rel}`] || files[`src/${rel}`]
      if (js) return `<script>/* ${src} */\n${js}\n</script>`
      return match
    }
  )

  return result
}

/** Build a nice "no preview" placeholder. */
function buildPlaceholderHTML(files) {
  const codeFiles = Object.keys(files)
    .filter(p => !p.startsWith('_reports') && !p.endsWith('.md'))
    .slice(0, 12)

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    body { background: #0d0f14; color: #e2e4ea; font-family: system-ui, sans-serif; margin: 0; padding: 24px; }
    h2   { color: #60a5fa; margin-bottom: 6px; }
    p    { color: #6b7280; font-size: 13px; line-height: 1.6; }
    ul   { margin-top: 12px; padding-left: 0; list-style: none; }
    li   { padding: 4px 0; font-size: 12px; color: #9ca3af; font-family: monospace; }
    li::before { content: '📄 '; }
    .note { background: #1c1e26; border: 1px solid #2e3140; border-radius: 8px; padding: 12px 16px; margin-top: 20px; font-size: 12px; color: #6b7280; }
  </style>
</head>
<body>
  <h2>🧪 Generated Project</h2>
  <p>Preview is available for React and HTML projects.<br>
     The following files were generated — open them in the editor on the left.</p>
  <ul>
    ${codeFiles.map(f => `<li>${f}</li>`).join('\n    ')}
    ${codeFiles.length < Object.keys(files).length ? `<li style="color:#4b5563">...and ${Object.keys(files).length - codeFiles.length} more</li>` : ''}
  </ul>
  <div class="note">
    💡 Run the project locally: <code>cd project-dir &amp;&amp; npm install &amp;&amp; npm run dev</code><br>
    Or click <b>▶ Run</b> above to start the server here.
  </div>
</body>
</html>`
}

// ── Preview builder ───────────────────────────────────────────────────────────

export function buildPreviewDoc(files) {
  if (!files || Object.keys(files).length === 0) return null

  // ── React project ──────────────────────────────────────────────────────
  const hasJSX = Object.keys(files).some(p =>
    (p.endsWith('.jsx') || p.endsWith('.tsx')) && !p.startsWith('_reports')
  )
  if (hasJSX) return buildReactHTML(files)

  // ── Plain HTML project ─────────────────────────────────────────────────
  const htmlEntry = files['index.html'] || files['public/index.html'] || files['dist/index.html']
  if (htmlEntry) return buildHTMLPreview(htmlEntry, files)

  // ── Vanilla JS project ─────────────────────────────────────────────────
  const jsEntry = files['index.js'] || files['main.js'] || files['src/index.js']
  if (jsEntry) {
    const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><style>body{background:#0d0f14;color:#e2e4ea;font-family:system-ui;padding:24px}</style></head>
<body><div id="app"></div><script type="module">\n${jsEntry}\n</script></body></html>`
    return html
  }

  // ── Fallback ───────────────────────────────────────────────────────────
  return buildPlaceholderHTML(files)
}

// ── Component ─────────────────────────────────────────────────────────────────

export function SandboxPreview() {
  const { files, previewRefreshKey, refreshPreview } = useSandboxStore()

  const srcDoc = useMemo(
    () => buildPreviewDoc(files),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [previewRefreshKey]
  )

  if (!srcDoc) {
    return (
      <div style={{
        flex:           1,
        display:        'flex',
        alignItems:     'center',
        justifyContent: 'center',
        background:     '#0d0f14',
        color:          '#4b5563',
        fontSize:       13,
        flexDirection:  'column',
        gap:            8,
      }}>
        <span style={{ fontSize: 32 }}>📂</span>
        <span>No files loaded yet</span>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Refresh toolbar */}
      <div style={{
        display:      'flex',
        alignItems:   'center',
        padding:      '4px 10px',
        background:   '#0d0f14',
        borderBottom: '1px solid #1e2130',
        gap:           8,
        flexShrink:    0,
      }}>
        <span style={{ flex: 1, fontSize: 11, color: '#4b5563', fontFamily: 'monospace' }}>
          🌐 Browser Preview
        </span>
        <button
          onClick={refreshPreview}
          title="Refresh preview"
          style={{
            background:   '#1c1e26',
            border:       '1px solid #2e3140',
            color:        '#6b7280',
            padding:      '3px 10px',
            borderRadius:  4,
            cursor:        'pointer',
            fontSize:      11,
            fontFamily:    'inherit',
          }}
        >
          ↺ Refresh
        </button>
      </div>

      {/* iframe */}
      <iframe
        key={previewRefreshKey}
        srcDoc={srcDoc}
        title="Code Preview"
        sandbox="allow-scripts allow-forms allow-same-origin allow-modals"
        style={{
          flex:         1,
          border:       'none',
          background:   '#ffffff',
          width:        '100%',
        }}
      />
    </div>
  )
}
