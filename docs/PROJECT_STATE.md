# AI Office — Complete Project State Document
**Last updated:** 2026-03-22
**Version:** 0.2 (Phase 1 complete, Phase 2 in progress)
**Stack:** Node.js 20 + Express + Socket.io (backend) | React 18 + Vite + Zustand (frontend) | Ollama (LLM)

---

## 1. What This Project Is

A **multi-agent AI orchestration platform** that simulates a real software company. You describe what you want to build, and a team of AI agents (CEO → PM → Architect → Frontend Dev → Backend Dev → QA → DevOps) autonomously plan, design, code, test, and package a working project.

Three office types:
- **Fullstack Dev Office** — web apps, APIs, SaaS products (7 agents)
- **Solutions & AI Office** — automation workflows, WhatsApp bots, LLM pipelines (5 agents)
- **Content Factory** — blog posts, SEO, social media (6 agents)

The frontend shows a **pixel-art virtual office** (Gather.town-style) where you can watch agents physically walk to desks, meeting rooms, and recreational areas in real time.

### Core Design Philosophy
> "Agents design systems, your platform runs them."
> "Build the system first — intelligence is replaceable."

- **Orchestrator = deterministic logic** (controls all flow)
- **Agents = execution** (domain expertise per role)
- **LLM = reasoning** (pluggable, never controls flow)
- **Structured outputs only** — agents produce validated artifacts, not free-form text

---

## 2. Full File Tree

```
ai-office/
├── backend/
│   ├── package.json                          # ES modules, Node 20
│   └── src/
│       ├── server.js                         # Express + Socket.io entry (130 lines)
│       ├── orchestrator/
│       │   └── index.js                      # Job routing, office dispatch (171 lines)
│       ├── llm/
│       │   ├── adapter.js                    # LLM abstraction: Ollama/OpenAI/Groq/Anthropic (172 lines)
│       │   └── modernStack.js                # Modern package catalog + prompt injectors (172 lines) [NEW]
│       ├── agents/
│       │   ├── BaseAgent.js                  # Base class: run/respond/emit/validate (185 lines) [UPDATED]
│       │   └── FixerAgent.js                 # Auto-fix agent with 3-attempt limit (83 lines) [UPDATED]
│       ├── offices/
│       │   ├── fullstack/
│       │   │   ├── index.js                  # CEO→PM→Arch→FE→BE→QA→DevOps pipeline (176 lines) [UPDATED]
│       │   │   └── agents.js                 # 7 agent classes with modern stack prompts (219 lines) [UPDATED]
│       │   ├── ai-tools/
│       │   │   ├── index.js                  # 5-agent solutions pipeline (119 lines)
│       │   │   └── agents.js                 # 5 agent classes (127 lines) [UPDATED - Zara uses modernStack]
│       │   └── content/
│       │       ├── index.js                  # 6-agent content pipeline (150 lines)
│       │       └── agents.js                 # 6 agent classes (116 lines)
│       └── output/
│           ├── codeExtractor.js              # Regex code-block extraction from markdown
│           ├── fileWriter.js                 # Writes project to ~/Desktop/AI Office/projects/
│           └── projectValidator.js           # npm install + lint checks + error parsing (150 lines)
│
├── frontend/
│   ├── package.json                          # React 18 + Vite 5 + Zustand + Socket.io-client
│   ├── vite.config.js
│   ├── index.html
│   └── src/
│       ├── main.jsx                          # React entry
│       ├── App.jsx                           # Root: top bar, jobs sidebar, office map, modals (222 lines) [UPDATED]
│       ├── components/
│       │   ├── OfficeMap.jsx                 # Canvas wrapper, character sync, agent click (305 lines)
│       │   ├── ActivityFeed.jsx              # Real-time event feed with filters (120 lines)
│       │   ├── TaskInput.jsx                 # Task form with office selector
│       │   ├── ResultsPanel.jsx              # Project viewer: tabs, file list, validation badge (125 lines) [UPDATED]
│       │   ├── CodeEditor.jsx                # VS Code-like file browser + syntax highlighter (577 lines) [NEW]
│       │   └── AgentDesk.jsx                 # Individual agent status panel (245 lines)
│       ├── hooks/
│       │   ├── useSocket.js                  # WebSocket events + reconnection logic (209 lines) [UPDATED]
│       │   └── useSound.js                   # Audio feedback
│       ├── store/
│       │   ├── officeStore.js                # Zustand: agents, jobs, feed, handoffs (69 lines)
│       │   └── gameStore.js                  # Zustand: XP levels, gamification (254 lines)
│       └── engine/                           # Pixel-art game engine
│           ├── constants.js                  # TILE=32, COLS=58, ROWS=38, T enum, ZONE enum (85 lines)
│           ├── tilemap.js                    # 58×38 tile map, 11 rooms, furniture (319 lines) [UPDATED]
│           ├── renderer.js                   # Tile/furniture/sprite renderer, 30+ drawers (1302 lines) [UPDATED]
│           ├── sprites.js                    # Procedural character sprites SC=3 (60×96px) (217 lines) [UPDATED]
│           ├── character.js                  # Agent state machine + BFS movement (210 lines)
│           ├── pathfinding.js                # BFS pathfinding (94 lines)
│           └── gameloop.js                   # requestAnimationFrame loop, z-sort, bubbles (210 lines) [UPDATED]
```

---

## 3. Backend — Full Technical Detail

### 3.1 server.js — REST + WebSocket entry

**REST Endpoints:**
- `POST /api/task` → `{ task, office? }` → starts job, returns `{ jobId }`
- `GET /api/jobs` → all jobs array
- `GET /api/jobs/:id` → single job
- `GET /api/status` → all agent statuses per office
- `GET /api/download/:jobId` → streams `.zip` of project
- `POST /api/open-folder/:jobId` → `open` command (macOS)
- `POST /api/continue` → `{ jobId, instruction }` → continues existing project
- `GET /api/health` → `{ status, llm, uptime, outputDir }`

**WebSocket (Socket.io):**
- Server emits on connect: `office:status`
- All real-time events are emitted via `io.emit()`

### 3.2 orchestrator/index.js

```javascript
class Orchestrator {
  constructor(io)           // creates LLMAdapter + 3 Office instances
  async detectOffice(task)  // LLM call → 'fullstack' | 'ai-tools' | 'content'
  async startJob(task, officeType?) → jobId
  async continueJob(originalJobId, instruction) → jobId
  getJob(jobId)
  getAllJobs()
  getOfficeStatus()
}
```

Jobs stored in-memory `Map`. Each job: `{ id, task, office, status, startedAt, result, error }`.

**Key design**: `offices[office].run(task, jobId)` is called WITHOUT await (fire and forget). Progress is emitted via Socket.io events. This prevents the HTTP response from blocking.

### 3.3 llm/adapter.js — LLM Abstraction

```javascript
class LLMAdapter {
  constructor(config = {})
  // Providers: 'ollama' (default), 'openai', 'groq', 'anthropic'
  // Config from env: LLM_PROVIDER, LLM_MODEL, LLM_BASE_URL, LLM_API_KEY, LLM_TIMEOUT_MS

  async chat(messages, options = {})
  // Retries: up to LLM_MAX_RETRIES (default 3) with exponential backoff (1s, 2s, 4s)
  // Fallback: LLM_FALLBACK_PROVIDER / LLM_FALLBACK_MODEL if primary fails all retries

  _dispatchChat(provider, model, baseUrl, apiKey, messages, options)
  _ollamaChat(model, baseUrl, messages, options)      // POST /api/chat, stream: false
  _openAICompatibleChat(provider, model, ...)         // works for Groq too
  _anthropicChat(model, apiKey, messages, options)    // anthropic-version: 2023-06-01

  getInfo() → { provider, model, timeoutMs, maxRetries, fallback }
}
```

**Environment variables:**
```
LLM_PROVIDER=ollama          # ollama | openai | groq | anthropic
LLM_MODEL=llama3             # or mistral, deepseek-coder, etc.
LLM_BASE_URL=http://localhost:11434
LLM_API_KEY=                 # required for openai/groq/anthropic
LLM_TIMEOUT_MS=120000
LLM_MAX_RETRIES=3
LLM_FALLBACK_PROVIDER=       # optional
LLM_FALLBACK_MODEL=
LLM_FALLBACK_API_KEY=
```

### 3.4 llm/modernStack.js — Package Catalog [NEW]

Exports three functions injected into coding agent system prompts:

```javascript
getBackendStackPrompt()  // Node.js packages with exact versions (2025-Q4)
getFrontendStackPrompt() // React/Vite packages
getDevOpsStackPrompt()   // Docker, GitHub Actions, hosting
```

**Key packages defined (current 2025-Q4 versions):**
- express ^4.21.0, zod ^3.23.8, prisma ^5.20.0, mongoose ^8.7.0
- jsonwebtoken ^9.0.2, bcryptjs ^2.4.3, cors ^2.8.5, dotenv ^16.4.5
- socket.io ^4.8.0, pino ^9.4.0, uuid ^10.0.0
- react ^18.3.1, vite ^5.4.0, zustand ^4.5.5
- @tanstack/react-query ^5.59.0, react-router-dom ^6.27.0
- tailwindcss ^3.4.13, lucide-react ^0.447.0
- vitest ^2.1.0, supertest ^7.0.0

**Deprecated packages that models must NOT use:**
- body-parser (use express.json()), request (use fetch), moment (use date-fns),
- create-react-app, enzyme, mongoose-unique-validator, sequelize, nodemon

### 3.5 agents/BaseAgent.js

```javascript
class BaseAgent {
  constructor({ name, role, emoji, office, llm, io })

  emit(event, data)           // io.emit('agent:update', {...})
  setStatus(status, message)

  async run(task, context, jobId)
  // → calls llm.chat() → _postProcess(output) → _validateOutput(output) → returns output

  async respond(fromAgent, theirOutput, question, jobId)
  // Used for agent-to-agent meetings

  _postProcess(output)
  // Fixes: body-parser → express.json(), warns about require() in code blocks

  _validateOutput(output) → { ok, issues[] }
  // Checks: output length, TODO count, deprecated package names in code blocks

  clearMemory()
  getSystemPrompt()  // overridden by subclasses
}
```

**Events emitted by BaseAgent:**
- `agent:update` with event = `status` | `thinking` | `output` | `meeting` | `meeting_response` | `error` | `warning`

### 3.6 agents/FixerAgent.js

```javascript
class FixerAgent extends BaseAgent {
  constructor(llm, io)
  // name: 'Felix', role: 'Bug Fixer', emoji: '🔧'

  maxFixAttempts = 3
  currentAttempt = 0

  async fix(errors[], projectContext, jobId) → fixedOutput string
  // Guards: max 3 attempts, gives up cleanly if exceeded

  resetAttempts()  // called before each new job
}
```

System prompt includes: getBackendStackPrompt() + explicit rules about ES modules, deprecated packages.

### 3.7 offices/fullstack/index.js — Pipeline

```
CEO → PM → Architect → FrontendDev → BackendDev → QATester → DevOps
```

Each step: `emit('agent_started')` → `agent.run(task, context)` → `emit('task_completed')` → `emit('handoff_created')`

After all steps:
1. `fileWriter.writeProject()` → writes files to disk, creates zip
2. `fixer.resetAttempts()` → validation loop starts
3. Loop (max 3 iterations): `validator.validate()` → if errors: `fixer.fix()` → write fixed files → re-validate
4. `emit('validation:result')`

**Result object structure:**
```javascript
{
  jobId, office: 'fullstack', task,
  outputs: {
    ceoBreif, pmTasks, architecture, frontendCode, backendCode, qaReport, deployConfig
  },
  projectInfo: { projectDir, projectName, zipPath, fileTree, codeFiles, reportFiles },
  validationResult: { success, checks[], errors[], warnings[], type },
  completedAt
}
```

### 3.8 output/projectValidator.js

- Detects project type: `node` | `python` | `node-monorepo` | `none`
- For `node`: runs `npm install --prefer-offline` (90s timeout)
- For `python`: runs `pip install -r requirements.txt --dry-run`
- `_parseNpmErrors()`: extracts ETARGET, notarget, "npm error" lines
- `_lintCheck()`: warns about exact version pins in package.json
- `readProjectContext()`: walks project dir, reads up to 12KB of file content (excludes node_modules, .git, __pycache__)

### 3.9 output/fileWriter.js

- Output dir: `~/Desktop/AI Office/projects/` (overridable via `OUTPUT_DIR` env)
- Structure: `{slug}-{timestamp}/` with `_reports/` subdir
- Calls `extractCodeFiles()` to parse code blocks from agent outputs
- Creates `README.md` summary
- Creates `.zip` archive via archiver

### 3.10 Fullstack Agents — System Prompts Summary

| Agent | Name | Output Format | Key Rules |
|-------|------|---------------|-----------|
| CEO | Victor | Markdown: Project Brief | No JSON, plain markdown |
| ProductManager | Lisa | Markdown: Product Plan | User stories, milestones, out-of-scope |
| Architect | Alex | Markdown: System Architecture | Must use packages from modernStack |
| FrontendDev | Priya | Code files in ``` blocks | Complete package.json, vite.config.js, index.html, no CRA |
| BackendDev | Marcus | Code files in ``` blocks | "type":"module" in package.json, express.json() not body-parser |
| QATester | Sam | Code + markdown | vitest + supertest, actual test files |
| DevOps | Jordan | Config files | Multi-stage Dockerfile, GitHub Actions v4, node:20-alpine |

---

## 4. Frontend — Full Technical Detail

### 4.1 App.jsx — State

```javascript
// Zustand
const { connected, currentJob, setCurrentJob, jobs, activeOffice } = useOfficeStore()

// Local state
showResults, showCodeEditor, showContinue    // modals
selectedAgent                               // agent click modal
activeTab                                   // 'fullstack' | 'ai-tools' | 'content'
muted                                       // sound toggle
continueText, continueJobId                 // continue modal
errorBanner                                 // auto-dismiss after 8s
```

**Top bar buttons** (only shown when job is done):
- `💻 Code` → opens CodeEditor
- `📄 Results` → opens ResultsPanel

### 4.2 CodeEditor.jsx [NEW — 577 lines]

Full VS Code-like code viewer in the browser. No external dependencies.

**Features:**
- **File tree** with folder expand/collapse, file type icons (emoji-based), search
- **Tab bar** for multiple open files with × close
- **Syntax highlighting** via regex for: JS/JSX/TS, JSON, CSS, HTML, Dockerfile, YAML, Markdown
- **Line numbers** in a fixed left column
- **Breadcrumb** navigation showing file path
- **Status bar** at bottom (language, line count, UTF-8)
- **Export** — downloads all files as single `.txt`

**How it parses code from LLM output:**
```javascript
const codeBlockRegex = /```(?:\w+)?\n(?:\/\/\s*(?:File:\s*)?|###\s*)?([^\n]+?\.\w+)\n([\s\S]*?)```/g
// Extracts filename + content from all agent outputs
// Also adds _reports/{key}.md for raw markdown outputs
```

**Syntax highlighting colors:**
- Keywords (import, const, etc.) → `#c084fc` (purple)
- Types/booleans → `#38bdf8` (blue)
- Strings → `#86efac` (green)
- Comments → `#475569` (dark gray italic)
- Numbers → `#fb923c` (orange)
- JSX tags → `#f472b6` (pink)

### 4.3 ResultsPanel.jsx

Pixel-art styled project viewer (dark/neon theme).

**Header buttons:** 📂 FOLDER | ⬇ ZIP | 💻 CODE (→ opens CodeEditor) | + CONTINUE | ✕

**Tabs by office:**
- fullstack: BRIEF | TASKS | ARCH | FRONT | BACK | QA | DEPLOY
- ai-tools: ANALYSIS | DESIGN | BUILD | EVAL | DOCS
- content: BRIEF | RESEARCH | DRAFT | SEO | SOCIAL | FINAL

Validation badge: ✓ VALIDATED (green) or ⚠ ERRORS (red) shown in path bar.

### 4.4 useSocket.js — WebSocket Event Map

```
Backend → Frontend events:
  orchestrator:thinking    → addJob, addFeedItem
  orchestrator:route       → updateJob(status: 'running'), setActiveOffice
  orchestrator:done        → updateJob(status: 'done', result), rewardJobCompletion
  orchestrator:error       → updateJob(status: 'error')

  office:start             → addFeedItem
  agent_started            → updateAgent(status: 'thinking'), addFeedItem
  task_completed           → updateAgent(status: 'done'), awardAgentXP, addFeedItem
  handoff_created          → setActiveHandoff, updateAgent(to, 'thinking'), addFeedItem
  error_occurred           → updateAgent(status: 'error'), addFeedItem
  project_saved            → addFeedItem

  validation:start         → updateAgent('Felix', 'thinking')
  validation:update        → addFeedItem
  validation:errors        → updateAgent('Felix', 'working'), addFeedItem per error
  validation:fixed         → updateAgent('Felix', 'done'), addFeedItem
  validation:result        → updateAgent('Felix', success?'done':'error'), addFeedItem

  agent:update             → updateAgent, addFeedItem (thinking/output/meeting/warning)
```

**Reconnection config:**
```javascript
io(BACKEND_URL, {
  reconnection: true,
  reconnectionAttempts: 10,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 10000,
})
// Shows attempt count in feed, shows "reconnect_failed" message after 10 attempts
```

### 4.5 officeStore.js — Zustand State

```javascript
{
  connected: boolean,
  feed: FeedItem[],          // max 200 items, newest first
  agents: {                  // 19 total agents
    [name]: { name, role, emoji, office, status, lastOutput? }
  },
  jobs: Job[],
  currentJob: Job | null,
  selectedResult: any,
  activeOffice: string | null,
  activeHandoff: { from, to } | null   // auto-clears after 1200ms
}
```

### 4.6 gameStore.js — Gamification (partially connected)

XP system per agent role:
- CEO: 25 XP, Backend Dev: 45 XP, QA: 35 XP, DevOps: 30 XP, etc.

Levels: 10 tiers. XP_TO_NEXT_LEVEL = [0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200]

**Status:** Data model built, `awardAgentXP()` called on task_completed, but level display in UI not fully wired to main workflow.

---

## 5. Pixel-Art Engine — Full Technical Detail

### 5.1 Key Constants
```javascript
TILE = 32        // px per tile
COLS = 58        // map width (1856px total)
ROWS = 38        // map height (1216px total)
SC = 3           // sprite scale factor
SPRITE_W = 60    // AW(20) × SC(3)
SPRITE_H = 96    // AH(32) × SC(3)
T2 = TILE * 2    // 64px — standard furniture canvas size
```

### 5.2 Map Layout (tilemap.js)

```
cols 0-7   : OUTDOOR (grass, trees, stone path, dog, flowers, bench)
cols 8-57  : BUILDING

Top row    (rows 0-13)  : CEO | Conference | Kitchen | Server/Aquarium
Hallway    (rows 14-15)
Mid row    (rows 15-27) : Workspace (product team) | Lounge | CX Team
Hallway    (rows 28-29)
Bot row    (rows 29-37) : Library | Gaming | Rest Room | Vending/WC
```

**Room zones:** CEO, CONF, KITCHEN, SERVER, WORKSPACE, CX_TEAM, LOUNGE, LIBRARY, GAMING, REST, VENDING + OUTDOOR, HALLWAY

**Furniture array:** 75+ items total including:
- 12 `window_top` items along outer building top wall (row 0)
- Outdoor: 10 trees, 2 flower beds, 1 bench, 1 dog
- CEO: big_desk, 2 bookcases, round_table, chairs, plants, trophy, painting
- Conf: conf_table, 6 chairs, whiteboard, plants
- Kitchen: counter, fridge, coffee, microwave, dining table, chairs, trash
- Server: 2 server_racks, aquarium, monitor_large, plant
- Workspace: plants, water_cooler, bulletin board (desks drawn dynamically)
- Lounge: 2 sofas, round_table, 4 bean_bags, plant, lamp, tv
- Library: 5 bookcases, table, chairs, lamp, plant
- Gaming: ping_pong, 2 arcades, sofa, tv, plant, 2 bean_bags
- Rest: 4 beds, 2 nightstands, plant, lamp
- Vending: 2 vending machines, water_cooler, trash, 2 chairs

**Desk positions:**
- Main workspace: 15 desks (3 rows × 5 cols at x=12..32, y=18..24)
- CX team: 4 desks (2 rows × 2 cols at x=51..54, y=18..21)

### 5.3 Sprite System (sprites.js)

Character sprites drawn procedurally on OffscreenCanvas (60×96px):

**Animations:** idle×2, walk_down×4, walk_up×4, walk_left×4, walk_right×4, sit×1, type×2, sleep×2

**Features:**
- Blink animation (frame % 10 === 9)
- Smile arc on face
- Proper walk cycle with leg swing
- Sleeping pose with floating ZZZ
- Sitting + typing animation with keyboard

**19 unique color palettes** (skin, hair, shirt, pants) — each agent has a distinct look.

### 5.4 Renderer (renderer.js — 1302 lines)

```javascript
// Key exported functions:
renderBackground()         // builds background buffer (tiles + static furniture)
getBackground()            // returns cached buffer
drawDesk(ctx, px, py)      // draws desk dynamically (for agent-occupied desks)
drawSprite(ctx, frame, x, y)
// → ctx.drawImage(frame, x + (TILE - SPRITE_W)/2, y + TILE - SPRITE_H)
// Feet align to tile bottom, body extends upward

drawNameLabel(ctx, name, x, y, color)
// ty = y + TILE - SPRITE_H - 4  (4px above character head)
// Pill background with agent color

drawSpeechBubble(ctx, text, x, y, color, type)
// by = y + TILE - SPRITE_H - 22  (22px above character head)
// type: 'thought' → cloud bubbles, 'speech' → rounded rect with tail

drawRoomLabels(ctx, rooms)
// 'bold 12px Inter', pill shape, colored border + bg, emoji prefix
```

**Tile color palette:** Warm/bright Gather.town style
- VOID/GRASS: `#7ab850`, FLOOR: `#e8dcc8`, CARPET_BLUE: `#b8ccd8`
- CARPET_PUR: `#c8b8d8`, CARPET_GRN: `#b8d8c0`, CARPET_ORANGE: `#ddd0b0`

**30+ furniture drawers** all at T2=64px or larger:
- `desk`: 64×96px — chair, surface, monitor, keyboard, mouse, coffee mug
- `sofa`: 192×64px — 3 cushions, orange Gather.town style
- `tree`: 64×128px — layered 5-color canopy, bark texture
- `bookcase`: 64×96px — 3 shelves, 7 colorful books each
- `arcade`: 64×128px — marquee, lit screen, joystick
- `vending`: 64×128px — 5 rows × 3 snacks, button panel
- `aquarium`: 64×64px — fish, seaweed, bubbles, sand
- `ping_pong`: 192×76px — green table, net, ball, paddles
- `bed`: 64×80px — headboard, pillow, colored blanket
- `window_top`: 64×32px — glass panes, sky reflection

### 5.5 Character State Machine (character.js)

```javascript
states: 'idle' | 'walking' | 'working' | 'sitting' | 'meeting' | 'sleeping'

// State transitions:
setAgentStatus('working')  → move to desk tile → sit + type animation
setAgentStatus('meeting')  → move to ZONE.CONF → meeting animation
setAgentStatus('idle')     → random wander in IDLE_ZONES
// 8% chance during _idle() → go to ZONE.REST → 'sleeping' state
// Sleeping agent shows ZZZ bubble

IDLE_ZONES = [LOUNGE, GAMING, LIBRARY, KITCHEN, HALLWAY]
```

BFS pathfinding: finds tile path from current position to target tile, walks 1 tile per update at configurable speed.

Z-sorting: characters sorted by `pixelY` before drawing (lower Y = drawn first = appears behind).

### 5.6 GameLoop (gameloop.js)

```javascript
class GameLoop {
  constructor(canvas)
  start() / stop()
  setCharacters(chars)

  _loop()  // each frame:
  // 1. ctx.drawImage(getBackground(), 0, 0)
  // 2. drawDesk() for each character with deskIndex
  // 3. ch.update() for each character
  // 4. Z-sort by pixelY
  // 5. drawSprite, drawNameLabel, _drawBubble per character
  // 6. drawRoomLabels(ctx, rooms)
  // 7. _drawTooltip on hover

  _drawBubble(ctx, ch, elapsed)
  // Passes ch.pixelX, ch.pixelY directly (renderer handles offset internally)
  // Rotating typing messages every 3000ms

  onCharacterClick callback
}
```

---

## 6. Data Flow — End to End

```
User types task in TaskInput
  → POST /api/task { task, office? }
  → Orchestrator.startJob()
  → detectOffice() via LLM (or use provided office)
  → emit('orchestrator:route') → frontend tabs switch to active office
  → office.run(task, jobId) [async, fire-and-forget]

Each agent step:
  → emit('agent_started')    → frontend: agent character walks to desk
  → llm.chat(messages)       → LLM generates output (retry × 3 on fail)
  → _postProcess(output)     → auto-fix deprecated patterns
  → _validateOutput(output)  → warn if incomplete
  → emit('task_completed')   → frontend: awardAgentXP, character sits back
  → emit('handoff_created')  → frontend: both agents walk to conference room

After all agents:
  → fileWriter.writeProject() → disk + zip
  → emit('project_saved')
  → validation loop (max 3 iterations):
      validator.validate() → fixer.fix() if errors → rewrite files
  → emit('validation:result')
  → emit('orchestrator:done', { result })
  → frontend: showResults = true, CodeEditor button appears
```

---

## 7. Socket.io Event Taxonomy

```
Server → Client:
  orchestrator:thinking  { jobId, task, message }
  orchestrator:route     { jobId, office, message }
  orchestrator:done      { jobId, office, result }
  orchestrator:error     { jobId, error }
  office:start           { office, jobId }
  office:complete        { office, jobId, result }
  agent_started          { step, agent, role, emoji, jobId }
  task_completed         { step, agent, jobId }
  handoff_created        { from, to, jobId }
  error_occurred         { agent, error, jobId }
  project_saved          { jobId, projectName, codeFiles }
  validation:start       { jobId, message }
  validation:update      { jobId, message }
  validation:errors      { jobId, errors[] }
  validation:fixed       { jobId, filesFixed[], message }
  validation:result      { jobId, success, checks[], errors[], warnings[], type }
  agent:update           { agent, role, emoji, office, event, status, output?, timestamp }
  office:status          { fullstack: AgentList[], 'ai-tools': AgentList[], content: AgentList[] }
```

---

## 8. Environment Variables

```bash
# Backend (.env)
PORT=3001
LLM_PROVIDER=ollama          # ollama | openai | groq | anthropic
LLM_MODEL=llama3             # model name for provider
LLM_BASE_URL=http://localhost:11434
LLM_API_KEY=                 # required for paid providers
LLM_TIMEOUT_MS=120000
LLM_MAX_RETRIES=3
LLM_FALLBACK_PROVIDER=       # optional secondary
LLM_FALLBACK_MODEL=
LLM_FALLBACK_API_KEY=
OUTPUT_DIR=                  # defaults to ~/Desktop/AI Office/projects/

# Frontend (.env)
VITE_BACKEND_URL=http://localhost:3001
```

---

## 9. Known Gaps & Pending Work

### HIGH PRIORITY

**A. No Database Persistence**
- Jobs stored in-memory `Map` — lost on server restart
- Fix: Add SQLite (better-sqlite3 ^11.3.0) or PostgreSQL + Prisma
- Store: jobs, job results, validation results, agent XP
- API already in place (`GET /api/jobs`) just needs persistent backing

**B. GameStore → UI Disconnect**
- `gameStore.js` has full XP/level system (10 tiers, role-based XP)
- `awardAgentXP(agent)` is called on every task_completed
- But AgentDesk.jsx and agent info modal don't read from gameStore
- Fix: Wire `useGameStore()` in agent click modal, add XP bar to agent display

**C. Structured Output Enforcement**
- Agents produce free-form text; code extraction is regex-based (brittle)
- Fix: Add JSON schema validation layer in BaseAgent.run()
- Each agent should return `{ status, output, metadata }` not raw string
- codeExtractor.js patterns can miss files with unusual naming

**D. GitHub Integration**
- `octokit` is installed but never used
- `backend/src/` has no git integration code
- Required: create repo, push files, open PR after project generation

### MEDIUM PRIORITY

**E. Async Job Queue**
- Only one job runs at a time (no parallelization)
- Multiple office executions share the same LLMAdapter instance
- Fix: Add Bull/BullMQ (Redis-backed) or simple in-memory queue

**F. Content + AI-Tools Office Validation**
- Content office validation is trivial (just checks files exist)
- AI-Tools office skips validation for non-code outputs
- Fix: Add semantic validation — LLM reviewer checks output quality

**G. Test Execution**
- ProjectValidator runs `npm install` but never `npm test`
- Fix: Run `npm test -- --run` after install success
- Add ESLint check: `npx eslint . --max-warnings 10`

**H. Input Sanitization**
- Task text passed directly to LLM with no sanitization
- No path traversal protection in fileWriter
- Fix: Sanitize task text, validate file paths before write

### LOW PRIORITY / FUTURE

**I. Streaming LLM Responses**
- All LLM calls are buffered (stream: false)
- Users see nothing during agent "thinking" period
- Fix: Use streaming + Socket.io to stream tokens to frontend in real-time

**J. Multi-Office Collaboration**
- No mechanism for offices to hand off to each other
- e.g., AI-Tools office creates the backend, Fullstack office creates the UI
- Design: orchestrator routes sub-tasks to different offices

**K. Agent Memory Persistence**
- `agent.memory` cleared on each job (clearMemory())
- No persistent memory across jobs for learning/context
- Fix: Add per-agent context store (recent outputs, preferences)

**L. GitHub Actions / CI**
- No CI pipeline for the AI Office project itself
- No automated tests

---

## 10. Development Phases Status

| Phase | Description | Status |
|-------|-------------|--------|
| 1 — Brain | Orchestrator, agents, task flow, Ollama integration, CLI | ✅ COMPLETE |
| 1.5 — Hardening | Retry logic, modern packages, output validation, socket reconnection | ✅ COMPLETE |
| 2 — Face | React UI, pixel office map, agent animations, live feed | ✅ COMPLETE |
| 2.5 — Code Editor | VS Code-like file browser + syntax highlighting | ✅ COMPLETE |
| 3 — Hands | GitHub integration, file system access, autonomous code execution | ⏳ PENDING |
| 4 — Memory | Job persistence (DB), agent learning, session continuity | ⏳ PENDING |
| 5 — Scale | Job queuing, streaming, multi-office collaboration | ⏳ FUTURE |

---

## 11. How to Run

```bash
# Backend
cd ai-office/backend
npm install
cp .env.example .env   # set LLM_PROVIDER, LLM_MODEL etc.
npm run dev            # node --watch src/server.js → :3001

# Frontend
cd ai-office/frontend
npm install
npm run dev            # vite → :5173

# Ollama (required for local LLM)
ollama serve
ollama pull llama3     # or mistral, deepseek-coder, etc.

# Or use cloud provider:
# LLM_PROVIDER=groq LLM_MODEL=mixtral-8x7b-32768 LLM_API_KEY=gsk_...
```

---

## 12. Agent Roster (19 total + 1 fixer)

| Name | Role | Office | Emoji | Notes |
|------|------|--------|-------|-------|
| Victor | CEO | fullstack | 👔 | Strategy, brief |
| Lisa | Product Manager | fullstack | 📋 | User stories, milestones |
| Alex | Architect | fullstack | 🏗️ | System design, tech stack |
| Priya | Frontend Dev | fullstack | 🎨 | React, Vite, Tailwind |
| Marcus | Backend Dev | fullstack | ⚙️ | Express, Prisma, auth |
| Sam | QA Engineer | fullstack | 🧪 | vitest, supertest |
| Jordan | DevOps | fullstack | 🚀 | Docker, GitHub Actions |
| Felix | Bug Fixer | shared | 🔧 | Auto-fix, max 3 attempts |
| Nova | Solutions Analyst | ai-tools | 🔬 | Problem analysis |
| Echo | Integration Designer | ai-tools | 🔌 | Workflow architecture |
| Zara | Solutions Builder | ai-tools | 🧠 | Code + n8n flows |
| Rex | QA & Evaluator | ai-tools | 📊 | Test scenarios |
| Sage | Docs Lead | ai-tools | 📝 | README, guides |
| Max | Creative Director | content | 🎬 | Strategy, brief |
| Ivy | Content Researcher | content | 🔍 | Research, data |
| Blake | Content Writer | content | ✍️ | Draft, copy |
| Finn | SEO Specialist | content | 📈 | Keywords, optimization |
| Aria | Social Media | content | 📱 | Platform-specific content |
| Dana | Editor | content | ✅ | Final review |
