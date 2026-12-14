# 🏢 AI Office

A multi-agent orchestration platform that simulates a real software company.
Give it a goal — watch your AI team build it.

---

## Quick Start

### 1. Install Ollama (free, local LLM)
```bash
# Mac
brew install ollama

# Or download from https://ollama.com
ollama pull llama3        # general reasoning
ollama pull codellama     # coding tasks (optional)
```

### 2. Start the AI Office
```bash
chmod +x start.sh
./start.sh
```

That's it. Opens at **http://localhost:3000**

---

## Manual Start

```bash
# Terminal 1 — Backend
cd backend
cp .env.example .env
npm install
npm run dev

# Terminal 2 — Frontend
cd frontend
npm install
npm run dev
```

---

## Switching LLM Providers

Edit `backend/.env`:

```env
# Local (free, default)
LLM_PROVIDER=ollama
LLM_MODEL=llama3

# Groq (free tier, fast)
LLM_PROVIDER=groq
LLM_MODEL=llama3-8b-8192
LLM_API_KEY=your_groq_key

# OpenAI
LLM_PROVIDER=openai
LLM_MODEL=gpt-4o-mini
LLM_API_KEY=your_openai_key

# Claude (when funded 😄)
LLM_PROVIDER=anthropic
LLM_MODEL=claude-3-haiku-20240307
LLM_API_KEY=your_anthropic_key
```

---

## Office Types

| Office | Pipeline | Best For |
|--------|----------|----------|
| 💻 Fullstack Dev | CEO → PM → Architect → Frontend → Backend → QA → DevOps | Web apps, APIs, dashboards |
| 🤖 AI Tools | Research → Prompts → Architecture → Evaluate → Docs | AI tools, chatbots, pipelines |

Auto-detect: just describe your goal and the orchestrator picks the right office.

---

## Architecture

```
User Goal → Orchestrator → Office → Agents → Output
                ↑
          LLM Adapter (swap anytime)
          Ollama / Groq / OpenAI / Claude
```

**Core Principles (from CLAUDE.md):**
- Orchestrator = logic (deterministic)
- Agents = execution
- LLM = reasoning (swappable)
- No LLM-to-LLM communication without orchestrator
- Event-driven: agent_started → task_completed → handoff_created

---

## How the work is checked

AI Office runs a **THINK → BUILD → CRITIC** loop:

1. **THINK:** the goal is expanded into a spec (CEO, PM and Architect agents).
2. **BUILD:** builder agents work through the spec stage by stage; Backend and Frontend run in parallel.
3. **CRITIC:** a critic agent (`backend/src/agents/CriticAgent.js`) scores the result out of 10 across five criteria and lists gaps. Only the agents responsible for those gaps are re-run.

The loop stops at a score of 7.5 or after 4 iterations (`backend/src/engine/autonomousEngine.js`). After that, the generated project goes through an `npm install` check, and a fixer agent gets up to 3 attempts to repair errors.

---

## Status: honest version

This is a working prototype, not a finished product.

**Working**
- Orchestrator, agent pipeline and office auto-detection
- Live visual office UI (React + Canvas) showing each agent's progress
- Critic scoring with targeted re-runs, and a fixer pass after install errors
- Swappable LLM providers (Ollama, Groq, OpenAI, Anthropic) and ChromaDB memory

**Not good enough yet**
- **The generated apps often don't run.** In my test runs, even "hello world" goals produced over-engineered or broken projects: wrong file types, missing entry points, or code the extractor failed to pull out of the agents' answers.
- Code extraction from LLM output is regex-based and brittle.
- The critic only sees part of each output, and its pass bar is lenient (missing gaps or a failed critic call can still end the loop).
- Jobs are kept in memory only, one at a time; there are no tests for AI Office itself.

**What I'd fix next**
- Make agents return structured file lists instead of free text, so nothing depends on regex extraction.
- Make "it actually runs" the critic's first gate: install, start and smoke-test the app in the sandbox before any LLM scoring.
- Add a test suite and persist jobs.

The design docs in [`docs/`](docs/) record how the system was planned. Parts of them are more optimistic than the state above, which is the current, accurate one.

---

## Roadmap

- [x] Phase 1 — The Brain (orchestrator + agents)
- [x] Phase 2 — The Face (visual office GUI)
- [ ] Phase 3 — The Hands (GitHub integration, file system, code execution)

---

*Built by Karan. Powered by Ollama + open-source LLMs.*
