/**
 * TaskGraph — Dependency-based task execution graph (DAG).
 *
 * Inspired by Ruflo's workflow orchestration patterns.
 * Defines tasks as first-class objects with explicit dependency declarations.
 *
 * The graph engine:
 *   - Computes topological execution order
 *   - Identifies stages of parallel-safe tasks
 *   - Detects cycles before execution begins
 *   - Filters to a subset of roles (from AgentSelector)
 *   - Expands target roles to include all downstream dependents
 *
 * Usage:
 *   const graph = buildFullstackGraph(agentSelection)
 *   const stages = graph.getStages()
 *   // stages = [[{ id:'ceo', agent:'ceo' }], [{ id:'pm' }], ..., [{ id:'backend' }, { id:'frontend' }], ...]
 *
 *                         ┌─────────────────────────────────┐
 *   goal_analysis(ceo) ──►│ planning(pm) ──► plan_review    │──► architecture(architect)
 *                         └─────────────────────────────────┘
 *                                   architecture(architect)
 *                                          │
 *                           ┌──────────────┴──────────────┐
 *                           ▼                             ▼
 *                      backend(backend)           frontend(frontend)    ← PARALLEL
 *                           │                             │
 *                           └──────────────┬──────────────┘
 *                                          ▼
 *                                     qa(qa) ──► devops(devops)
 */

export class TaskGraph {
  /**
   * @param {string} name  — human-readable graph name (for logging)
   */
  constructor(name = 'unnamed') {
    this.name  = name
    this.tasks = new Map()   // taskId → TaskNode
  }

  // ── Builder API (fluent) ──────────────────────────────────────────────────

  /**
   * Add a task node to the graph.
   *
   * @param {string} id            — unique task identifier (e.g. 'backend')
   * @param {object} opts
   * @param {string} opts.agent    — agent role key (e.g. 'backend')
   * @param {string[]} opts.deps   — task IDs this task depends on
   * @param {string} opts.description
   * @param {string} opts.taskText — override for the task prompt (optional)
   * @param {object} opts.meta     — any extra metadata
   */
  add(id, { agent, deps = [], description = '', taskText = null, meta = {} } = {}) {
    if (this.tasks.has(id)) {
      throw new Error(`TaskGraph "${this.name}": duplicate task id "${id}"`)
    }
    this.tasks.set(id, { id, agent, deps, description, taskText, meta })
    return this   // fluent
  }

  // ── Query API ─────────────────────────────────────────────────────────────

  /**
   * Get a task by id.
   */
  get(id) {
    return this.tasks.get(id) || null
  }

  /**
   * Return all tasks whose dependencies are fully in `completed`.
   * This is the "runnable set" at any point during execution.
   *
   * @param {Set<string>} completed  — set of already-completed task ids
   * @returns {TaskNode[]}
   */
  getReady(completed = new Set()) {
    return [...this.tasks.values()].filter(task => {
      if (completed.has(task.id)) return false
      return task.deps.every(dep => completed.has(dep) || !this.tasks.has(dep))
    })
  }

  /**
   * Compute ALL parallel execution stages via topological sort.
   * Returns an ordered array of task groups — tasks within the same group
   * have no inter-dependencies and can safely run in parallel.
   *
   * Throws if the graph contains a cycle.
   *
   * @returns {TaskNode[][]}
   */
  getStages() {
    const stages    = []
    const completed = new Set()
    let   remaining = [...this.tasks.values()]

    while (remaining.length > 0) {
      const ready = remaining.filter(task =>
        task.deps.every(dep => completed.has(dep) || !this.tasks.has(dep))
      )

      if (ready.length === 0) {
        const unresolved = remaining.map(t => t.id).join(', ')
        throw new Error(
          `TaskGraph "${this.name}": cycle or unresolvable dependency — unresolved: [${unresolved}]`
        )
      }

      stages.push(ready)
      ready.forEach(t => completed.add(t.id))
      remaining = remaining.filter(t => !completed.has(t.id))
    }

    return stages
  }

  /**
   * Return the topologically sorted list of task ids.
   */
  getOrder() {
    return this.getStages().flat().map(t => t.id)
  }

  /**
   * Given a set of target task ids, return them PLUS all downstream dependents.
   * Used for targeted rebuilds: if we re-run 'backend', we must also re-run 'qa' and 'devops'.
   *
   * @param {string[]} targetIds
   * @returns {string[]}
   */
  getDependents(targetIds) {
    const result = new Set(targetIds)
    let changed  = true

    while (changed) {
      changed = false
      for (const task of this.tasks.values()) {
        if (!result.has(task.id) && task.deps.some(d => result.has(d))) {
          result.add(task.id)
          changed = true
        }
      }
    }

    return [...result]
  }

  /**
   * Return a sub-graph containing ONLY the specified task ids (and their deps).
   * Used by targeted rebuild to create a minimal execution graph.
   *
   * @param {string[]} ids
   * @returns {TaskGraph}
   */
  subGraph(ids) {
    const idSet   = new Set(ids)
    const sub     = new TaskGraph(`${this.name}:sub`)

    // Only include tasks that are in ids
    for (const id of this.getOrder()) {
      if (!idSet.has(id)) continue
      const task = this.tasks.get(id)
      // Filter deps to only those also in the sub-graph
      const filteredDeps = task.deps.filter(d => idSet.has(d))
      sub.add(id, { ...task, deps: filteredDeps })
    }

    return sub
  }

  /**
   * Validate the graph — checks for cycles.
   * @returns {{ valid: boolean, error?: string }}
   */
  validate() {
    try {
      this.getStages()
      return { valid: true }
    } catch (err) {
      return { valid: false, error: err.message }
    }
  }

  /**
   * Summarise the graph as a human-readable stage string for logging.
   */
  toString() {
    try {
      const stages = this.getStages()
      return stages
        .map((stage, i) =>
          `Stage ${i + 1}: [${stage.map(t => `${t.id}→${t.agent}`).join(' ∥ ')}]`
        )
        .join(' ► ')
    } catch (e) {
      return `[invalid graph: ${e.message}]`
    }
  }

  get size() { return this.tasks.size }
}

// ── Factory: build the default fullstack pipeline graph ──────────────────────

/**
 * Build the fullstack pipeline graph, filtered to only include
 * agents that were selected by AgentSelector.
 *
 * @param {AgentSelection|null} selection  — from AgentSelector.select()
 * @returns {TaskGraph}
 */
export function buildFullstackGraph(selection = null) {
  const roles = new Set(
    selection?.selectedRoles || ['ceo', 'pm', 'ceo_review', 'architect', 'backend', 'frontend', 'qa', 'devops']
  )
  const has = role => roles.has(role)

  const graph = new TaskGraph('fullstack')

  // ── CEO: always present ───────────────────────────────────────────────────
  graph.add('goal_analysis', {
    agent:       'ceo',
    deps:        [],
    description: 'Analyse goal, set strategic direction, define key constraints',
  })

  // ── PM: planning ─────────────────────────────────────────────────────────
  if (has('pm')) {
    graph.add('planning', {
      agent:       'pm',
      deps:        ['goal_analysis'],
      description: 'Break goal into tasks, acceptance criteria, effort estimates',
    })
  }

  // ── CEO Review: gates the plan before architecture ────────────────────────
  if (has('ceo_review') && has('pm')) {
    graph.add('plan_review', {
      agent:       'ceo_review',
      deps:        ['planning'],
      description: 'Approve or revise the PM plan before architecture begins',
    })
  }

  // ── Architect: data models, routes, folder structure ─────────────────────
  if (has('architect')) {
    const archDeps = has('ceo_review') && has('pm')
      ? ['plan_review']
      : has('pm')
      ? ['planning']
      : ['goal_analysis']

    graph.add('architecture', {
      agent:       'architect',
      deps:        archDeps,
      description: 'Data models + indexes, API routes, folder structure, env vars',
    })
  }

  // ── Backend + Frontend: PARALLEL (both depend only on architect) ──────────
  const implDeps = has('architect')
    ? ['architecture']
    : has('pm')
    ? ['planning']
    : ['goal_analysis']

  if (has('backend')) {
    graph.add('backend', {
      agent:       'backend',
      deps:        implDeps,
      description: 'API routes, DB models, auth middleware, business logic',
    })
  }

  if (has('frontend')) {
    graph.add('frontend', {
      agent:       'frontend',
      deps:        implDeps,           // same deps as backend → runs in PARALLEL
      description: 'UI components, routing, API integration, loading/error states',
    })
  }

  // ── QA: runs after BOTH backend AND frontend ──────────────────────────────
  if (has('qa')) {
    const qaDeps = [
      has('backend')  && 'backend',
      has('frontend') && 'frontend',
    ].filter(Boolean)

    if (qaDeps.length > 0) {
      graph.add('qa', {
        agent:       'qa',
        deps:        qaDeps,
        description: 'Auth flow tests, CRUD tests, error cases, quality score',
      })
    }
  }

  // ── DevOps: last step ─────────────────────────────────────────────────────
  if (has('devops')) {
    const devopsDeps = [
      has('qa')       && 'qa',
      !has('qa') && has('backend') && 'backend',
    ].filter(Boolean)

    graph.add('devops', {
      agent:       'devops',
      deps:        devopsDeps,
      description: 'Dockerfile, docker-compose, CI/CD pipeline, .env.example',
    })
  }

  return graph
}
