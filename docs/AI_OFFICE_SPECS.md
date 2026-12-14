# AI Office — Complete System Specification
**Generated:** 2026-03-23
**Repo:** this repository
**Stack:** Node.js 20 + Express + Socket.io (backend) · React 18 + Vite (frontend) · Ollama (default LLM)

---

## 1. WHAT THIS SYSTEM DOES

Users type a goal. The system:
1. Analyzes the goal → locks a tech stack configuration
2. Detects complexity tier (static / basic / production / scale)
3. Selects the minimum viable agent team
4. Runs a THINK → BUILD → CRITIC loop until the output scores ≥ 7.5/10
5. Writes real code files to disk
6. Validates, auto-fixes errors, audits quality
7. Streams every step live to a React frontend

The system has **4 Office types** routing to different agent pipelines:
- 💻 **Fullstack Dev Office** — web apps, APIs, SaaS, dashboards
- 🤖 **AI Solutions Office** — automation, n8n workflows, chatbots, LLM pipelines
- ✍️ **Content Factory** — blog posts, SEO, newsletters, marketing
- 🏛️ **Solution Architect Office** — system design, tech stack advice

---

## 2. DIRECTORY STRUCTURE

```
ai-office/
├── backend/
│   ├── src/
│   │   ├── agents/                   # Core agent classes
│   │   │   ├── BaseAgent.js          # Abstract base: THINK→CHALLENGE→DECIDE→EXECUTE
│   │   │   ├── CriticAgent.js        # Scores outputs 0–10, detects gaps
│   │   │   ├── FixerAgent.js         # Auto-patches validation errors
│   │   │   └── SelfCheckAgent.js     # ForgeAI quality audit
│   │   ├── brain/                    # Single-job intelligence
│   │   │   ├── ProjectBrain.js       # Tracks decisions, mistakes, architecture
│   │   │   ├── ContextBuilder.js     # Role-specific context injection
│   │   │   ├── DecisionMemory.js     # Locked tech choices per job
│   │   │   └── MistakeTracker.js     # What went wrong + how to fix
│   │   ├── engine/                   # Core autonomous execution loop
│   │   │   ├── autonomousEngine.js   # THINK→BUILD→CRITIC main loop
│   │   │   ├── agentSelector.js      # Picks minimum viable agent team
│   │   │   ├── agentLifecycle.js     # Spawn/execute/terminate lifecycle
│   │   │   ├── featureExpander.js    # Goal → complete product spec
│   │   │   ├── parallelExecutor.js   # Legacy parallel executor (superseded by ForgeOrchestrator)
│   │   │   └── problemDetector.js    # Pre-emptive problem detection from spec
│   │   ├── forge/                    # Decision locking & constraint enforcement
│   │   │   ├── decisionEngine.js     # Analyzes goal → locked projectConfig
│   │   │   ├── problemClassifier.js  # trivial/simple/moderate/complex classification
│   │   │   ├── architectureGovernor.js # Minimalism enforcement & banned components
│   │   │   ├── stackLock.js          # Prevents agents from deviating from locked stack
│   │   │   ├── identity.js           # Agent identity & personality
│   │   │   ├── outputContract.js     # Validates JSON output structure
│   │   │   └── sanitizer.js          # Cleans/normalizes LLM output
│   │   ├── intelligence/             # Global cross-project learning
│   │   │   ├── ForgeIntelligence.js  # Singleton: PatternLibrary + SkillRegistry + Experiments
│   │   │   ├── AgentCollaboration.js # Peer review system (Backend → QA, etc.)
│   │   │   ├── AgentSpecialization.js# Per-agent skill profiles, promotes specializations
│   │   │   ├── SaaSEngine.js         # Decomposes SaaS goals into structured product plans
│   │   │   ├── GlobalBrain.js        # Cross-project failure correlations + golden patterns
│   │   │   ├── ExperimentEngine.js   # A/B tests approaches across projects
│   │   │   ├── ReflectionEngine.js   # Post-build learning
│   │   │   ├── PatternLibrary.js     # Reusable code patterns (promoted after 3 uses)
│   │   │   ├── SkillRegistry.js      # Agent competency registry
│   │   │   └── SystemInstincts.js    # Learned system-wide best practices
│   │   ├── orchestration/            # Graph-driven agent execution
│   │   │   ├── ForgeOrchestrator.js  # DAG pipeline executor + peer review integration
│   │   │   ├── TaskGraph.js          # Topological sort, parallel stages
│   │   │   ├── ContextCompressor.js  # Token-efficient context injection per role
│   │   │   ├── ValidationPipeline.js # Post-agent output validation
│   │   │   ├── LifecycleHooks.js     # Events at every pipeline boundary
│   │   │   └── CheckpointManager.js  # Crash recovery
│   │   ├── orchestrator/
│   │   │   └── index.js              # Top-level Orchestrator: routing + job lifecycle
│   │   ├── offices/
│   │   │   ├── fullstack/
│   │   │   │   ├── index.js          # FullstackOffice: main coordinator
│   │   │   │   └── agents.js         # Victor/Lisa/Alex/Marcus/Priya/Sam/Jordan
│   │   │   ├── ai-tools/
│   │   │   │   ├── index.js          # AIToolsOffice: Nova→Echo→Zara→Rex→Sage pipeline
│   │   │   │   └── agents.js         # SolutionsAnalyst, IntegrationDesigner, SolutionsBuilder, AIEvaluator, SolutionsDocs
│   │   │   ├── content/
│   │   │   │   └── index.js          # ContentOffice
│   │   │   └── solution-architect/
│   │   │       └── index.js          # SolutionArchitectOffice
│   │   ├── llm/
│   │   │   ├── adapter.js            # LLMAdapter: ollama/openai/groq/anthropic, retry, fallback
│   │   │   ├── promptOptimizer.js    # Compact prompts for small models (<13B)
│   │   │   └── modernStack.js        # Modern stack recommendations
│   │   ├── memory-engine/
│   │   │   ├── longTermMemory.js     # Cross-project memory, persists to ~/.ai-office/ltm/
│   │   │   ├── chromaMemory.js       # Optional ChromaDB vector store
│   │   │   └── index.js              # MemoryEngine: in-memory or ChromaDB
│   │   ├── vector/
│   │   │   ├── VectorRetrieval.js    # Semantic search over past decisions
│   │   │   ├── ChromaMemory.js       # Chroma client wrapper
│   │   │   ├── ContextMerger.js      # Merge vector results with raw memory
│   │   │   └── EmbeddingPipeline.js  # Text → embedding pipeline
│   │   ├── output/
│   │   │   ├── fileWriter.js         # Write agent outputs to disk as code + markdown
│   │   │   ├── projectValidator.js   # npm install, syntax check, linting
│   │   │   ├── codeExtractor.js      # Extract code blocks from agent markdown
│   │   │   └── infraManifest.js      # Generate INFRASTRUCTURE.md
│   │   ├── sandbox/
│   │   │   ├── sandboxManager.js     # Runs project in isolated environment
│   │   │   ├── ExecutionLoop.js      # Run → error → fix → repeat
│   │   │   ├── AutoFixAgent.js       # Sandbox-aware auto-fix
│   │   │   ├── ErrorParser.js        # Parse runtime errors to structured form
│   │   │   ├── ExecutionLearning.js  # Learn from sandbox failures
│   │   │   ├── FileSyncManager.js    # Keep sandbox files in sync
│   │   │   ├── QARunner.js           # Run generated test suites
│   │   │   ├── StabilityDetector.js  # Detect crash loops
│   │   │   └── errorFixEngine.js     # Apply targeted fixes
│   │   ├── saas-templates/
│   │   │   ├── SaaSTemplateEngine.js # Registry of 12 templates → generates code files
│   │   │   ├── auth/                 # AuthTemplate: JWT + RBAC + workspace
│   │   │   ├── billing/              # BillingTemplate: Stripe subscriptions
│   │   │   ├── dashboard/            # DashboardTemplate: React + Recharts + Zustand
│   │   │   └── backend/              # BackendStructureTemplate: Express + Prisma + Zod
│   │   ├── tier/
│   │   │   └── index.js              # TierSelector: static/basic/production/scale detection
│   │   ├── tools/
│   │   │   └── registry.js           # Tool registry (GitHub, file system, external APIs)
│   │   ├── modules/
│   │   │   └── productionModules.js  # Production module templates
│   │   ├── events/
│   │   │   └── emitter.js            # Typed event emitter
│   │   ├── utils/
│   │   │   └── clarificationBridge.js# PM ↔ User clarification over Socket.io
│   │   └── server.js                 # Express + Socket.io entry point, port 3001
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── OfficeMap.jsx         # Top-down office visualization (canvas/game engine)
│   │   │   ├── ActivityFeed.jsx      # Real-time event log
│   │   │   ├── AgentDesk.jsx         # Clickable agent desk with status
│   │   │   ├── TaskInput.jsx         # Goal input form
│   │   │   ├── ResultsPanel.jsx      # Completed project display
│   │   │   ├── MonacoCodeEditor.jsx  # VS Code editor for viewing/editing code
│   │   │   ├── IterationPanel.jsx    # Show THINK/BUILD/CRITIC iteration progress
│   │   │   └── SandboxPanel.jsx      # In-browser code runner
│   │   ├── engine/                   # Game engine for office visualization
│   │   │   ├── character.js          # Agent characters
│   │   │   ├── gameloop.js           # Animation loop
│   │   │   ├── pathfinding.js        # Agent movement pathfinding
│   │   │   ├── renderer.js           # Canvas renderer
│   │   │   ├── sprites.js            # Sprite assets
│   │   │   └── tilemap.js            # Office tilemap
│   │   ├── hooks/
│   │   │   ├── useSocket.js          # Socket.io event handlers + store updates
│   │   │   └── useSound.js           # Sound notifications
│   │   ├── store/
│   │   │   ├── officeStore.js        # Zustand: agents, jobs, activity, iteration state
│   │   │   ├── gameStore.js          # Zustand: game engine state
│   │   │   └── sandboxStore.js       # Zustand: sandbox execution state
│   │   ├── App.jsx                   # Main React component
│   │   └── main.jsx                  # Vite entry point
│   └── package.json
├── CLAUDE.md                         # Project instructions
├── start.sh                          # Start backend + frontend
└── .gitignore
```

---

## 3. EXECUTION FLOW (END TO END)

```
User types goal → POST /api/task
         │
         ▼
Orchestrator.startJob()
  ├─ detectOffice() — keyword heuristic → LLM fallback
  └─ offices[office].run(task, jobId)
         │
         ▼ (FullstackOffice.run)
┌─────────────────────────────────────────────────────┐
│  1. DecisionEngine.analyze(goal)                    │
│     └─ Returns LOCKED projectConfig:                │
│        framework, language, database, ORM, auth,    │
│        frontend, deployment, runtime, projectType   │
│                                                     │
│  2. TierSelector.detect(goal)                       │
│     └─ Returns tier: static|basic|production|scale  │
│        Stored in memory as tier_info + tier_config  │
│                                                     │
│  3. ProblemClassifier.classify(goal)                │
│     └─ complexity: trivial/simple/moderate/complex  │
│        type: static/dynamic/system/automation       │
│        needsBackend, needsFrontend, needsDevOps...  │
│                                                     │
│  4. ArchitectureGovernor.decide(classification)     │
│     └─ arch tier: minimal|basic|standard|production │
│        banned components list, mandates, roles      │
│                                                     │
│  5. AgentSelector.select(goal, projectConfig)       │
│     └─ selectedRoles: e.g. [ceo, pm, architect,     │
│           backend, frontend, qa]                    │
│        pipeline: ordered stages with parallel groups│
│                                                     │
│  6. AutonomousEngine.run(goal, jobId)               │
│     │                                               │
│     ├─ Initialize intelligence layers:              │
│     │    ForgeIntelligence (global patterns)        │
│     │    GlobalBrain (cross-project memory)         │
│     │    AgentSpecialization (skill profiles)       │
│     │    SaaSEngine (product decomposition)         │
│     │    LongTermMemory (past project lessons)      │
│     │                                               │
│     ├─ THINK PHASE (iteration 0):                   │
│     │    FeatureExpander.expand(goal, config)       │
│     │    → static: minimal spec, no UNIVERSAL_FEATURES│
│     │    → others: full spec with acceptanceCriteria│
│     │    ProblemDetector.analyzeSpec()              │
│     │    → stored in memory as "expanded_spec"      │
│     │                                               │
│     ├─ BUILD LOOP (max 4 iterations):               │
│     │    ForgeOrchestrator.runFullPipeline()        │
│     │      TaskGraph → topological sort             │
│     │      Stage 1: CEO                             │
│     │      Stage 2: PM (if selected)               │
│     │      Stage 3: CEO Review (if selected)        │
│     │      Stage 4: Architect (if selected)         │
│     │      Stage 5: Backend ∥ Frontend (parallel)  │
│     │      Stage 6: QA (if selected)                │
│     │      Stage 7: DevOps (if selected)            │
│     │                                               │
│     │    Per agent:                                 │
│     │      ContextCompressor injects relevant memory│
│     │      StackLock enforces tech constraints      │
│     │      BaseAgent.run() → THINK/CHALLENGE/EXECUTE│
│     │      AgentCollaboration peer review (async)   │
│     │      Output stored in memory                  │
│     │                                               │
│     ├─ CRITIC PHASE:                                │
│     │    CriticAgent scores 0–10                    │
│     │    Detects gaps (missing features, errors)    │
│     │    If score >= 7.5 → STABLE → exit loop       │
│     │    If score < 7.5 → targeted rebuild of gaps  │
│     │                                               │
│     └─ POST LOOP:                                   │
│          Record scores in GlobalBrain, LTM          │
│          AgentSpecialization.recordTask()           │
│                                                     │
│  7. FileWriter.writeProject()                       │
│     └─ Extracts code blocks from markdown outputs   │
│        Writes to ~/Desktop/AI Office/projects/      │
│        Generates README, creates zip                │
│                                                     │
│  8. ProjectValidator.validate()                     │
│     └─ npm install, syntax check, linting           │
│                                                     │
│  9. FixerAgent.fix() — if errors found              │
│     └─ Max 3 attempts to auto-patch                 │
│                                                     │
│  10. SelfCheckAgent — ForgeAI quality audit         │
│  11. InfraManifest — generate INFRASTRUCTURE.md     │
└─────────────────────────────────────────────────────┘
         │
         ▼
Orchestrator emits 'orchestrator:done'
Frontend receives via Socket.io → shows results
```

---

## 4. AGENT ROSTER (FULLSTACK OFFICE)

| Agent | Name | Role | Runs When |
|-------|------|------|-----------|
| `ceo` | Victor | Initial brief, goal clarity | Always |
| `pm` | Lisa | Product plan, acceptance criteria | moderate/complex |
| `ceo_review` | Victor | Validates PM plan | moderate/complex |
| `architect` | Alex | Data models, API routes, folder structure | moderate/complex + needs backend |
| `backend` | Marcus | Complete Express API, all routes + validation | needs backend |
| `frontend` | Priya | Complete React UI with real API calls | needs frontend |
| `qa` | Sam | Test suites: CRUD, edge cases, permissions | complex or has backend |
| `devops` | Jordan | Dockerfile, docker-compose, GitHub Actions | complex or scale |

**Peer Review Chains (AgentCollaboration):**
- Backend → reviewed by QA
- Frontend → reviewed by QA
- Architect → reviewed by CEO
- DevOps → reviewed by Backend

---

## 5. ARCHITECTURE TIER SYSTEM

### Tier Detection (`/backend/src/tier/index.js`)
Detected BEFORE any agent runs. Short-circuits all other logic for static.

| Tier | Trigger | Stack |
|------|---------|-------|
| **static** | "hello world", "static website", "html only", "no backend", "plain html", etc. | HTML + CSS + JS only. NO Node.js, NO DB, NO auth |
| **basic** | "simple", "demo", "mvp", "portfolio", "quick", "landing page", 1+ basic signal + 0 production | Express + SQLite (or JSON), no Redis/BullMQ |
| **production** | "saas", "users", "stripe", "api", "dashboard", "launch", 3+ production signals | Redis + BullMQ + JWT + Prisma + PostgreSQL |
| **scale** | "millions", "enterprise", "real-time", "distributed", 2+ scale signals | Kubernetes + Redis Cluster + CQRS + Circuit breakers |

### Static tier rules injected into agent prompts:
```
- DELIVER pure HTML, CSS, and JavaScript files ONLY — no backend whatsoever
- NO Express, Node.js, Fastify, or any server framework
- NO database, ORM, auth, JWT, bcrypt, or session management
- NO package.json or node_modules unless a build tool was explicitly requested
- Output files: index.html, style.css (or styles.css), script.js (or main.js)
- Keep it MINIMAL — deliver exactly what the user asked for, nothing more
- If the user said "hello world", the output should literally just say hello world
```

---

## 6. DECISION ENGINE (`/backend/src/forge/decisionEngine.js`)

Runs ONCE before any agent. Produces a LOCKED `projectConfig` that every agent receives and cannot override.

**Detected fields:**
- `framework` — fastapi, flask, django, nestjs, fastify, express, hono, gin
- `language` — python, typescript, go, rust, javascript
- `database` — postgresql, mongodb, mysql, sqlite, redis, dynamodb
- `orm` — prisma, sqlalchemy, typeorm, drizzle, mongoose, sequelize
- `auth` — jwt, oauth2, session, apikey, clerk, supabase-auth
- `deployment` — docker, vercel, railway, aws, fly, render
- `frontend` — react, vue, svelte, htmx, none
- `projectType` — static, saas, ecommerce, realtime, api, cms, dashboard, auth-service, web-app

**Static shortcut:** If `projectType === 'static'` → returns `{framework: 'none', database: 'none', auth: 'none', language: 'html', ...}` immediately.

**Stack defaults per framework:**
- express → Prisma + PostgreSQL + JWT + Vitest + ESLint
- fastapi → SQLAlchemy + PostgreSQL + JWT + pytest + ruff
- nestjs → Prisma + PostgreSQL + JWT + Jest + ESLint
- gin → GORM + PostgreSQL + JWT + go test

---

## 7. PROBLEM CLASSIFIER (`/backend/src/forge/problemClassifier.js`)

Pure keyword heuristic, zero LLM cost. Runs before architecture decision.

**Complexity levels:**
- `trivial` — "landing page", "hello world", "static website", "plain html", "no backend", "simple website"
- `simple` — "todo", "notes app", "calculator", "quiz", "webhook", "cli tool"
- `moderate` — "blog", "dashboard", "e-commerce", "admin panel", "chat app"
- `complex` — "saas", "platform", "real-time", "payment", "marketplace", "microservice"

**Agent budgets:** trivial=2, simple=3, moderate=5, complex=8

**Derived booleans:**
- `needsBackend` — false if type=static OR complexity=trivial (non-automation)
- `needsFrontend` — false only for CLI/automation
- `needsDatabase` — false for trivial/static
- `needsTests` — false only for trivial
- `needsDevOps` — only for complex or large scale

---

## 8. FEATURE EXPANDER (`/backend/src/engine/featureExpander.js`)

Runs in THINK PHASE. Expands goal into complete product spec before any code is written.

**Static projects** (detected from goal keywords) get a minimal spec:
```json
{
  "features": ["HTML structure", "CSS styling", "JavaScript interactivity"],
  "implied": [],
  "acceptanceCriteria": ["Opens in browser without server", "index.html is entry point"],
  "outOfScope": ["Backend server", "Database, auth, JWT", "npm/node_modules", "Docker"],
  "projectType": "static",
  "isStatic": true
}
```

**All other projects** get UNIVERSAL_FEATURES injected (auth, validation, health check, logging, CORS, rate limiting, graceful shutdown) + type-specific features (saas: RBAC + billing, ecommerce: cart + orders, etc.) + goal-detected extras (search, notifications, admin panel, etc.).

**Project types with feature sets:** `saas`, `ecommerce`, `realtime`, `api`, `dashboard`, `cms`, `auth-service`, `web-app`

---

## 9. LLM LAYER (`/backend/src/llm/adapter.js` + `promptOptimizer.js`)

### LLMAdapter
- **Supported providers:** `ollama` (default), `openai`, `groq`, `anthropic`
- **Config via environment:**
  ```
  LLM_PROVIDER=ollama
  LLM_MODEL=mistral
  LLM_BASE_URL=http://localhost:11434
  LLM_API_KEY=        (for cloud providers)
  LLM_TIMEOUT_MS=120000
  LLM_MAX_RETRIES=3
  LLM_FALLBACK_PROVIDER=   (optional)
  LLM_FALLBACK_MODEL=      (optional)
  ```
- **Retry:** exponential backoff — 1s, 2s, 4s, max 10s
- **Anthropic:** claude-haiku-4-5-20251001 default, 8192 max_tokens for haiku-4-5

### promptOptimizer
- `isSmallModel()` — checks model name against known small model patterns
- **FULL_PROMPT_MODELS** (always get full prompts): `/claude/i`, `/gpt-4/i`, Llama 70B+, Mixtral 8x22B, DeepSeek v2/v3
- **SMALL_MODEL_PATTERNS** (get compact prompts): Mistral, Phi, Gemma, Llama 7B/8B, Qwen 5B/7B, TinyLlama, etc.
- Compact mode: strips ANALYZE/CHALLENGE/DECIDE/EXECUTE block, keeps only 5 rules, reduces total system prompt to <800 tokens

---

## 10. MEMORY ARCHITECTURE

### Layer 1: In-Job Memory (`MemoryEngine`)
- Per-job key-value store (in-memory or ChromaDB)
- Keys: `expanded_spec`, `tier_info`, `tier_config`, `victor_output`, `lisa_output`, `alex_output`, `marcus_output`, `priya_output`, `sam_output`, `jordan_output`, `ltm_context`, `forge_intelligence`, `global_brain_context`, `saas_product_plan`

### Layer 2: ProjectBrain (single job)
- `decisions` — DecisionMemory: locked tech choices
- `mistakes` — MistakeTracker: what went wrong per agent
- `arch` — extracted data models, routes, folder structure, env vars
- `buildContextFor(role)` — generates role-specific prompt section

### Layer 3: ContextBuilder (per-role context injection)
- Role token budgets: CEO 1200, PM 1500, Architect 2000, Backend 2500, Frontend 2000, QA 2200, DevOps 1800
- Memory priority per role (e.g., Backend prioritizes alex_output > marcus_output > tier_info)

### Layer 4: ContextCompressor (token efficiency)
- RELEVANCE_WEIGHTS per role (e.g., Architect: project_config=0.95, ltm_context=0.60)
- Injects highest-relevance memory first, drops low-relevance if over budget
- Three priority levels: ForgeIntelligence → Brain → Raw memory

### Layer 5: LongTermMemory (cross-project, persists to disk)
- Location: `~/.ai-office/ltm/`
- Saves: goal, projectType, framework, finalScore, iterations, stable, patterns
- Retrieval: finds past projects of same type, aggregates common gaps + successful patterns
- MAX_ENTRIES = 100

### Layer 6: ForgeIntelligence (global singleton, persists to disk)
- Location: `~/.ai-office/intelligence/`
- Subsystems: PatternLibrary, SkillRegistry, SystemInstincts, ExperimentEngine, ReflectionEngine
- Patterns promoted to "golden" after 3 successful uses
- `getSeedContext()` — inject into every job's memory
- `learn(buildResult)` — update after each job

### Layer 7: GlobalBrain (cross-project patterns, persists to disk)
- Location: `~/.ai-office/global-brain/`
- GOLDEN_THRESHOLD = 3, DEPRECATION_THRESHOLD = 2
- Tracks: pattern usage, failure correlations, reusable modules
- `getGoldenPatterns()` — returns top patterns for a framework

### Layer 8: AgentSpecialization (per-agent skills, persists to disk)
- Location: `~/.ai-office/agent-specialization/`
- SPECIALIZATION_THRESHOLD = 7.5, SPECIALIZATION_MIN_TASKS = 3
- Paths: generalist → specialist → master (requires consistent 8+ scores)
- Task types per role: Backend (auth, database, api, billing, performance, security)

---

## 11. AI SOLUTIONS OFFICE (`/backend/src/offices/ai-tools/`)

**Separate pipeline** from Fullstack Office. Used for automation, n8n workflows, chatbots, integrations.

### Pipeline: Nova → Echo → Zara → Rex → Sage

| Step | Agent | Role | Output |
|------|-------|------|--------|
| 1 | Nova (SolutionsAnalyst) | Problem analysis + strategy selection | strategy, complexity, tools, assumptions |
| 2 | Echo (IntegrationDesigner) | System architecture + 3-tier design | architecture, tier_recommendation, components |
| 3 | Zara (SolutionsBuilder) | Real implementation artifacts | n8n JSON, Node.js code, .env.example, package.json |
| 4 | Rex (AIEvaluator) | Security audit + quality score | score/10, criticalIssues, warnings |
| 5 | Sage (SolutionsDocs) | Complete README + exact setup steps | documentation |

**Emits:** `solutions:strategy`, `solutions:design`, `solutions:built`, `solutions:validated`

**Zara builds:**
- n8n workflow JSON (importable directly into n8n)
- Runnable Node.js implementation files
- .env.example + package.json with exact dependencies

**Routing keywords:** ai, automation, n8n, workflow, chatbot, bot, llm, whatsapp, integration, pipeline, openai, claude, gpt, agent, scraper

---

## 12. SAAS TEMPLATE ENGINE (`/backend/src/saas-templates/SaaSTemplateEngine.js`)

Registry of 12 pre-built templates that inject production-grade code directly into agent outputs.

| Template ID | Layer | What it generates |
|------------|-------|-------------------|
| `auth-jwt-rbac-workspace` | backend | JWT auth + RBAC + workspace management + email verification |
| `billing-stripe-subscription` | backend | Stripe checkout + webhooks + plan management + usage metering |
| `dashboard-react-sidebar` | frontend | React dashboard + Recharts + Zustand + React Query + paginated tables |
| `core-express-rest` | backend | Express app factory + Prisma + Zod validation + Winston logger + error handler + Docker |
| `notifications-email-inapp` | backend | Email queue (BullMQ) + in-app notifications + Resend/SendGrid |
| `admin-panel-react` | frontend | Admin UI: user management + analytics + system health |
| `api-key-management` | backend | API key create/rotate/revoke + rate limiting per key |
| `file-upload-s3` | backend | Multer + S3 upload + signed URLs + file type validation |
| `websocket-realtime` | backend | Socket.io rooms + presence + message history |
| `audit-log` | backend | Immutable audit trail + filtering + export |
| `feature-flags` | backend | Feature flag system with rollout percentage |
| `rate-limiter-redis` | backend | Redis-backed sliding window rate limiter |

`generate(plan, config)` → flat `{ filePath: content }` dict ready to write to disk.

---

## 13. SOCKET.IO EVENT REFERENCE

### Orchestrator Events
| Event | Payload | When |
|-------|---------|------|
| `orchestrator:thinking` | `{jobId, task, message}` | Job starts |
| `orchestrator:route` | `{jobId, office, message}` | Office selected |
| `orchestrator:done` | `{jobId, office, result}` | Job complete |
| `orchestrator:error` | `{jobId, error}` | Job failed |

### Engine Events
| Event | Payload | When |
|-------|---------|------|
| `engine:start` | `{jobId, goal, selectedRoles, skippedRoles}` | Engine starts |
| `engine:mode` | `{jobId, mode: think/build/critic}` | Phase changes |
| `engine:think` | `{jobId, expandedFeatures, impliedRequirements, preemptedProblems}` | Think phase |
| `engine:critic` | `{jobId, score, verdict, gaps, iteration}` | Critic scores |
| `engine:iteration_complete` | `{jobId, iteration, score}` | Loop iteration done |
| `engine:complete` | `{jobId, finalScore, totalIterations, stable}` | Loop exits |
| `engine:log` | `{jobId, message}` | Debug logs |

### Agent Events
| Event | Payload | When |
|-------|---------|------|
| `agent:spawned` | `{jobId, role, name}` | Agent activates |
| `agent:executing` | `{jobId, role, name, task}` | Agent starts task |
| `agent:executed` | `{jobId, role, name, output}` | Agent finishes |
| `agent:scope_violation` | `{jobId, role, violation}` | Agent went out of role |
| `handoff_created` | `{from, to, task, jobId}` | Agent handoff |
| `task_completed` | `{step, agent, jobId}` | Step done |

### Intelligence Events
| Event | Payload | When |
|-------|---------|------|
| `tier:detected` | `{tier, reason, modules, jobId}` | Tier set |
| `engine:agent_selection` | `{selectedRoles, skippedRoles, archTier, reasoning}` | Agents chosen |
| `saas:plan` | `{category, modules, mvpModules, billingModel, templates}` | SaaS plan ready |
| `brain:global_loaded` | `{goldenPatterns}` | GlobalBrain loaded |

### Collaboration Events
| Event | Payload | When |
|-------|---------|------|
| `collaboration:review_start` | `{jobId, author, reviewer}` | Peer review starts |
| `collaboration:review_complete` | `{jobId, author, reviewer, approved, score}` | Review done |
| `collaboration:refining` | `{jobId, role}` | Agent refining based on review |
| `collaboration:refined` | `{jobId, role}` | Refinement done |

### Validation Events
| Event | Payload | When |
|-------|---------|------|
| `validation:start` | `{jobId, message}` | Validation starts |
| `validation:errors` | `{jobId, errors[]}` | Errors found |
| `validation:fixed` | `{jobId, filesFixed[], message}` | Auto-fix applied |
| `validation:result` | `{jobId, success, checks, errors, warnings}` | Final result |

### Project Events
| Event | Payload | When |
|-------|---------|------|
| `project_saved` | `{jobId, projectDir, projectName, zipPath}` | Files written |
| `pm:clarify` | `{jobId, questions[]}` | PM needs clarification |

### AI Solutions Events
| Event | Payload | When |
|-------|---------|------|
| `solutions:strategy` | `{strategy, complexity, tools, assumptions}` | Nova done |
| `solutions:design` | `{architecture, tierRecommendation, components}` | Echo done |
| `solutions:built` | `{filesGenerated, runCommand, envVars, hasN8nWorkflow}` | Zara done |
| `solutions:validated` | `{qualityScore, readiness, criticalIssues, warnings}` | Rex done |

---

## 14. REST API

**Base URL:** `http://localhost:3001`

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/task` | Submit a new job `{task, office?}` |
| `GET` | `/api/jobs` | List all jobs |
| `GET` | `/api/jobs/:id` | Get job by ID |
| `POST` | `/api/continue` | Continue existing project `{originalJobId, instruction}` |
| `GET` | `/api/status` | Office + agent status |
| `GET` | `/api/download/:jobId` | Download project zip |
| `POST` | `/api/open-folder/:jobId` | Open project in Finder (Mac) |
| `GET` | `/api/sandbox/files/:jobId` | List sandbox files |
| `POST` | `/api/sandbox/execute/:jobId` | Run code in sandbox |

---

## 15. FILE OUTPUT STRUCTURE

Every job writes to: `~/Desktop/AI Office/projects/{slug}-{YYYY-MM-DD}/`

```
my-task-name-2026-03-23/
├── index.html              (for static projects)
├── style.css
├── script.js
├── src/                    (for backend projects)
│   ├── app.js
│   ├── routes/
│   ├── middleware/
│   └── models/
├── frontend/               (for fullstack projects)
│   ├── src/
│   └── package.json
├── package.json
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── README.md
├── INFRASTRUCTURE.md       (tier-aware infra docs)
└── reports/
    ├── 01-victor-ceo.md
    ├── 02-lisa-pm.md
    ├── 03-alex-architect.md
    ├── 04-marcus-backend.md
    ├── 05-priya-frontend.md
    ├── 06-sam-qa.md
    └── 07-jordan-devops.md
```

---

## 16. CURRENT STATE (as of 2026-03-23)

### ✅ Fully Working
- All 4 office types (Fullstack, AI Solutions, Content, Solution Architect)
- THINK → BUILD → CRITIC autonomous loop (max 4 iterations, threshold 7.5/10)
- TierSelector with 4 tiers (static / basic / production / scale)
- Static tier detection — "hello world" / "html only" / "no backend" → pure HTML/CSS/JS, no Node.js
- DecisionEngine stack locking
- AgentSelector minimum viable team
- ProblemClassifier complexity scoring
- ArchitectureGovernor overengineering prevention
- ForgeOrchestrator DAG pipeline
- AgentCollaboration peer review (non-blocking)
- FeatureExpander with static bypass
- LLMAdapter supporting ollama, openai, groq, anthropic
- promptOptimizer (compact prompts for small models, Claude always gets full prompts)
- FileWriter to disk with code extraction
- ProjectValidator (npm install + syntax check)
- FixerAgent (auto-patch, max 3 attempts)
- SaaSEngine product decomposition
- GlobalBrain cross-project patterns
- AgentSpecialization skill profiles
- ForgeIntelligence global learning
- LongTermMemory cross-project persistence
- SaaSTemplateEngine with 12 templates
- Frontend: React + Socket.io, real-time updates, game-engine office visualization
- Frontend socket handlers for all events including collaboration, saas:plan, brain:global_loaded

### ⚙️ Active LLM Config
```
LLM_PROVIDER=ollama
LLM_MODEL=mistral
LLM_BASE_URL=http://localhost:11434
# To switch to Claude: LLM_PROVIDER=anthropic, LLM_MODEL=claude-haiku-4-5-20251001
```
> **Note:** Ollama must be running: `ollama serve` before starting backend

### 🐛 Known Issues
- None currently blocking

### 📋 Recent Bug Fixes
1. **Over-engineering static projects** — "hello world" was generating Express + JWT + MongoDB. Fixed with static tier + FeatureExpander bypass + DecisionEngine static config
2. **PM asking scaling questions on trivial tasks** — Fixed: PM only runs for moderate/complex complexity
3. **`agentSpecialization.recordTask().catch`** — Fixed: wrapped in `Promise.resolve().catch()` check
4. **Targeted rebuild returning empty agents `[]`** — Fixed: fallback to full gap-agent set when selection filter wipes all agents
5. **`_gapsToAgents` not matching** — Fixed: replaced object-key matching with keyword-array matching
6. **Claude models getting compact prompts** — Fixed: added FULL_PROMPT_MODELS whitelist in promptOptimizer
7. **Anthropic max_tokens** — Fixed: claude-haiku-4-5 gets 8192 tokens instead of 4096

---

## 17. KEY DESIGN RULES

1. **Orchestrator = routing + lifecycle. Agents = execution. LLM = reasoning.** Never mix these layers.
2. **DecisionEngine decides tech stack once. It is LOCKED. No agent may override it.** StackLock enforces this.
3. **Tier detection happens before agents run.** TierSelector output is injected into every agent's prompt.
4. **Static projects NEVER get backend code.** Enforced at tier, FeatureExpander, DecisionEngine, and ProblemClassifier layers.
5. **Agents return structured JSON only.** OutputContract validates the schema.
6. **LLM is not allowed to control execution flow.** The orchestrator is deterministic.
7. **No hard dependency on paid APIs.** Ollama is default. Cloud providers are opt-in via .env.
8. **Real outputs first.** Files are written to disk, validated, and fixed before delivery.
9. **Learning accumulates.** Every job feeds ForgeIntelligence, GlobalBrain, and LongTermMemory.
10. **Minimalism over completeness.** ArchitectureGovernor actively prevents overengineering.

---

## 18. STARTING THE SYSTEM

```bash
# 1. Start Ollama (required for local LLM)
ollama serve

# 2. Pull a model (if not already done)
ollama pull mistral

# 3. Start backend
cd backend
npm install
npm start     # port 3001

# 4. Start frontend
cd frontend
npm install
npm run dev   # port 5173

# Or use the convenience script:
./start.sh
```

**Or switch to Claude (faster, better quality):**
```bash
# Edit backend/.env:
LLM_PROVIDER=anthropic
LLM_MODEL=claude-haiku-4-5-20251001
LLM_API_KEY=sk-ant-...your key...
```
