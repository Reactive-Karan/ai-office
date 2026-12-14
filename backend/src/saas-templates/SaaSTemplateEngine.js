/**
 * SaaSTemplateEngine — Registry and code generator for all SaaS templates.
 *
 * Responsibilities:
 *   1. Registry  — maintains the catalog of available templates
 *   2. Selection — picks the right templates given a SaaSProductPlan
 *   3. Generation — substitutes project-specific values, returns file maps
 *   4. Manifest  — emits a structured generation report for the orchestrator
 *
 * ── USAGE ─────────────────────────────────────────────────────────────────────
 *
 *   const engine = new SaaSTemplateEngine()
 *   const result = engine.generate(plan, { projectName: 'Acme', projectSlug: 'acme' })
 *
 *   result.files       — flat { filePath: content } map ready to write to disk
 *   result.manifest    — metadata about what was generated
 *   result.setupSteps  — ordered install + run instructions
 *
 * ── TEMPLATE CATALOG ──────────────────────────────────────────────────────────
 *
 *   auth-jwt-rbac-workspace  → AuthTemplate
 *   auth-jwt-email           → AuthTemplate (email-only variant)
 *   billing-stripe-*         → BillingTemplate
 *   dashboard-react-sidebar  → DashboardTemplate
 *   core-express-rest        → BackendStructureTemplate
 */

import path from 'path'

import { AuthTemplate }             from './auth/AuthTemplate.js'
import { BillingTemplate }          from './billing/BillingTemplate.js'
import { DashboardTemplate }        from './dashboard/DashboardTemplate.js'
import { BackendStructureTemplate } from './backend/BackendStructureTemplate.js'

// ── Template registry ─────────────────────────────────────────────────────────

/**
 * Maps template IDs (from SaaSEngine.MODULE_TEMPLATES) to their class,
 * the layer they belong to, and any generation options.
 */
const TEMPLATE_REGISTRY = {
  // Auth
  'auth-jwt-email':            { Class: AuthTemplate,             layer: 'backend', variant: 'email' },
  'auth-jwt-social':           { Class: AuthTemplate,             layer: 'backend', variant: 'social' },
  'auth-jwt-rbac-workspace':   { Class: AuthTemplate,             layer: 'backend', variant: 'workspace' },
  'auth-api-key-jwt':          { Class: AuthTemplate,             layer: 'backend', variant: 'api-key' },
  'auth-jwt-multi-role':       { Class: AuthTemplate,             layer: 'backend', variant: 'multi-role' },
  'auth-jwt-google':           { Class: AuthTemplate,             layer: 'backend', variant: 'google' },

  // Billing
  'billing-stripe-subscription': { Class: BillingTemplate,        layer: 'backend', variant: 'subscription' },
  'billing-stripe-per-seat':     { Class: BillingTemplate,        layer: 'backend', variant: 'per-seat' },
  'billing-stripe-metered':      { Class: BillingTemplate,        layer: 'backend', variant: 'metered' },
  'billing-stripe-connect':      { Class: BillingTemplate,        layer: 'backend', variant: 'connect' },
  'billing-stripe-checkout':     { Class: BillingTemplate,        layer: 'backend', variant: 'checkout' },

  // Frontend
  'dashboard-react-sidebar':   { Class: DashboardTemplate,        layer: 'frontend', variant: 'sidebar' },

  // Core backend structure (always included)
  'core-express-rest':         { Class: BackendStructureTemplate,  layer: 'backend', variant: 'default' },

  // Infra (passthrough — no dedicated class yet, generates docker files via BackendStructureTemplate)
  'infra-docker-compose':      { Class: BackendStructureTemplate,  layer: 'infra', variant: 'docker' },
}

// ── File destination roots ────────────────────────────────────────────────────

const LAYER_ROOTS = {
  backend:  'backend',
  frontend: 'frontend',
  infra:    '.',       // docker-compose, Dockerfile live in project root
}

// ── SaaSTemplateEngine ────────────────────────────────────────────────────────

export class SaaSTemplateEngine {

  constructor() {
    this._registry = TEMPLATE_REGISTRY
  }

  // ── Public API ───────────────────────────────────────────────────────────────

  /**
   * Generate all files for a SaaS product plan.
   *
   * @param {SaaSProductPlan} plan        — from SaaSEngine.decompose()
   * @param {ProjectConfig}   config      — { projectName, projectSlug, port, apiUrl, ... }
   * @returns {GenerationResult}
   */
  generate(plan, config = {}) {
    const resolved = this._resolveConfig(plan, config)

    // Ensure core backend is always included
    const templateIds = this._ensureCoreTemplates(plan.templates)

    const allFiles    = {}
    const generated   = []
    const skipped     = []
    const errors      = []

    for (const templateId of templateIds) {
      const entry = this._registry[templateId]
      if (!entry) {
        skipped.push({ templateId, reason: 'not in registry' })
        continue
      }

      // Skip duplicate layers (e.g. don't generate BackendStructureTemplate twice)
      const alreadyGeneratedLayer = generated.find(
        g => g.layer === entry.layer && g.Class === entry.Class.name
      )
      if (alreadyGeneratedLayer && templateId !== 'core-express-rest') {
        skipped.push({ templateId, reason: `layer '${entry.layer}' already covered by ${alreadyGeneratedLayer.templateId}` })
        continue
      }

      try {
        const instance  = new entry.Class()
        const result    = instance.generate({ ...resolved, variant: entry.variant })
        const layerRoot = LAYER_ROOTS[entry.layer] || entry.layer

        // Prefix files with their layer root
        for (const [filePath, content] of Object.entries(result.files)) {
          const dest = layerRoot === '.' ? filePath : path.posix.join(layerRoot, filePath)
          allFiles[dest] = content
        }

        generated.push({
          templateId,
          layer:        entry.layer,
          Class:        entry.Class.name,
          fileCount:    Object.keys(result.files).length,
          setupSteps:   result.setupSteps || [],
        })
      } catch (err) {
        errors.push({ templateId, error: err.message })
      }
    }

    const manifest = this._buildManifest(plan, resolved, generated, skipped, errors, allFiles)

    return {
      files:      allFiles,
      manifest,
      setupSteps: this._mergeSetupSteps(generated, resolved),
      success:    errors.length === 0,
      errors,
    }
  }

  /**
   * List all registered template IDs.
   * @returns {string[]}
   */
  listTemplates() {
    return Object.keys(this._registry)
  }

  /**
   * Get the file list for a specific template without generating content.
   * Useful for previewing what a template will produce.
   *
   * @param {string} templateId
   * @returns {{ files: string[], layer: string } | null}
   */
  getTemplateInfo(templateId) {
    const entry = this._registry[templateId]
    if (!entry) return null

    const instance = new entry.Class()
    return {
      templateId,
      layer:     entry.layer,
      variant:   entry.variant,
      files:     instance.getFileList?.() || [],
    }
  }

  /**
   * Generate only a single template (for incremental generation / patching).
   *
   * @param {string}        templateId
   * @param {ProjectConfig} config
   * @returns {{ files: Record<string, string>, setupSteps: string[] } | null}
   */
  generateOne(templateId, config = {}) {
    const entry = this._registry[templateId]
    if (!entry) return null

    const instance  = new entry.Class()
    const result    = instance.generate(config)
    const layerRoot = LAYER_ROOTS[entry.layer] || entry.layer

    const files = {}
    for (const [filePath, content] of Object.entries(result.files)) {
      const dest = layerRoot === '.' ? filePath : path.posix.join(layerRoot, filePath)
      files[dest] = content
    }

    return { files, setupSteps: result.setupSteps || [] }
  }

  /**
   * Build a prompt section summarising what was / will be generated.
   * Injected into agent prompts so agents know the scaffold structure.
   *
   * @param {GenerationResult} result
   * @returns {string}
   */
  buildPromptSection(result) {
    const { manifest } = result
    if (!manifest) return ''

    const lines = [
      `[SAAS TEMPLATE GENERATION]`,
      `Project: ${manifest.projectName} (${manifest.projectSlug})`,
      ``,
      `FILES GENERATED: ${manifest.totalFiles}`,
      `TEMPLATES USED:`,
      manifest.generated.map(g =>
        `  • ${g.templateId} [${g.layer}] → ${g.fileCount} files`
      ).join('\n'),
    ]

    if (manifest.skipped.length) {
      lines.push(``, `SKIPPED:`)
      manifest.skipped.forEach(s => lines.push(`  ⏭ ${s.templateId}: ${s.reason}`))
    }

    if (manifest.errors.length) {
      lines.push(``, `ERRORS:`)
      manifest.errors.forEach(e => lines.push(`  ✗ ${e.templateId}: ${e.error}`))
    }

    lines.push(``, `KEY FILES:`)
    const keyFiles = _pickKeyFiles(result.files)
    keyFiles.forEach(f => lines.push(`  📄 ${f}`))

    lines.push(``, `SETUP:`)
    result.setupSteps.forEach((s, i) => lines.push(`  ${i + 1}. ${s}`))

    return lines.join('\n')
  }

  // ── Private ───────────────────────────────────────────────────────────────────

  _resolveConfig(plan, config) {
    const slug = config.projectSlug || _slugify(config.projectName || plan?.goal || 'myapp')
    return {
      projectName:  config.projectName  || slug,
      projectSlug:  slug,
      port:         config.port         || 3001,
      frontendPort: config.frontendPort || 5173,
      apiUrl:       config.apiUrl       || `http://localhost:${config.port || 3001}/api`,
      billingModel: plan?.billingModel  || 'subscription',
      authStrategy: plan?.authStrategy  || 'email',
      category:     plan?.category      || 'b2b-saas',
    }
  }

  _ensureCoreTemplates(templates) {
    const out = [...templates]
    if (!out.includes('core-express-rest')) out.unshift('core-express-rest')
    return out
  }

  _buildManifest(plan, config, generated, skipped, errors, files) {
    return {
      projectName:  config.projectName,
      projectSlug:  config.projectSlug,
      category:     plan.category || 'unknown',
      billingModel: plan.billingModel,
      authStrategy: plan.authStrategy,
      totalFiles:   Object.keys(files).length,
      generated,
      skipped,
      errors,
      generatedAt:  new Date().toISOString(),
    }
  }

  _mergeSetupSteps(generated, config) {
    const steps = [
      `# ${config.projectName} — Setup`,
      ``,
      `## Backend`,
      `cd backend`,
      `cp .env.example .env   # fill DATABASE_URL, JWT_SECRET, etc.`,
      `npm install`,
      `npx prisma db push`,
      `npm run dev            # starts on port ${config.port}`,
      ``,
      `## Frontend`,
      `cd frontend`,
      `npm install`,
      `npm run dev            # starts on port ${config.frontendPort}`,
    ]

    const hasDocker = generated.some(g => g.layer === 'infra')
    if (hasDocker) {
      steps.push(``, `## Docker (alternative)`)
      steps.push(`docker-compose up -d`)
    }

    return steps
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function _slugify(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
}

function _pickKeyFiles(files) {
  const priority = [
    'backend/src/server.js',
    'backend/src/app.js',
    'backend/src/routes/index.js',
    'backend/src/services/auth.service.js',
    'backend/src/services/billing.service.js',
    'backend/prisma/schema.prisma',
    'frontend/src/App.jsx',
    'frontend/src/api/client.js',
    'frontend/src/store/authStore.js',
    'docker-compose.yml',
  ]

  const found = priority.filter(f => files[f])
  const others = Object.keys(files)
    .filter(f => !found.includes(f))
    .slice(0, Math.max(0, 8 - found.length))

  return [...found, ...others]
}

// Export singleton
export const saasTemplateEngine = new SaaSTemplateEngine()
