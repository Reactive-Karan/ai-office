import { create } from 'zustand'

export const useOfficeStore = create((set, get) => ({
  // Connection
  connected: false,
  setConnected: (v) => set({ connected: v }),

  // Activity feed
  feed: [],
  addFeedItem: (item) => set(state => ({
    feed: [{ ...item, id: Date.now() + Math.random() }, ...state.feed].slice(0, 200)
  })),

  // Agent statuses — includes thought process fields from new adaptive agents
  agents: {
    // fullstack office
    Victor:       { name: 'Victor',       role: 'CEO',               emoji: '👔', office: 'fullstack', status: 'idle' },
    VictorReview: { name: 'VictorReview', role: 'CEO (Review)',       emoji: '👔', office: 'fullstack', status: 'idle' },
    Lisa:         { name: 'Lisa',         role: 'Product Manager',   emoji: '📋', office: 'fullstack', status: 'idle' },
    Alex:         { name: 'Alex',         role: 'Architect',         emoji: '🏗️', office: 'fullstack', status: 'idle' },
    Priya:        { name: 'Priya',        role: 'Frontend Dev',      emoji: '🎨', office: 'fullstack', status: 'idle' },
    Marcus:       { name: 'Marcus',       role: 'Backend Dev',       emoji: '⚙️', office: 'fullstack', status: 'idle' },
    Sam:          { name: 'Sam',          role: 'QA Engineer',       emoji: '🧪', office: 'fullstack', status: 'idle' },
    Jordan:       { name: 'Jordan',       role: 'DevOps',            emoji: '🚀', office: 'fullstack', status: 'idle' },
    Felix:        { name: 'Felix',        role: 'Bug Fixer',         emoji: '🔧', office: 'fullstack', status: 'idle' },
    // solution architect office
    Diana:        { name: 'Diana',        role: 'Problem Analyst',   emoji: '🔎', office: 'solution-architect', status: 'idle' },
    Morgan:       { name: 'Morgan',       role: 'Solution Architect',emoji: '🏛️', office: 'solution-architect', status: 'idle' },
    // solutions & ai office
    Nova:         { name: 'Nova',         role: 'Solutions Analyst',    emoji: '🔬', office: 'ai-tools', status: 'idle' },
    Echo:         { name: 'Echo',         role: 'Integration Designer', emoji: '🔌', office: 'ai-tools', status: 'idle' },
    Zara:         { name: 'Zara',         role: 'Solutions Builder',    emoji: '🧠', office: 'ai-tools', status: 'idle' },
    Rex:          { name: 'Rex',          role: 'QA & Evaluator',       emoji: '📊', office: 'ai-tools', status: 'idle' },
    Sage:         { name: 'Sage',         role: 'Documentation Lead',   emoji: '📝', office: 'ai-tools', status: 'idle' },
    // content factory
    Max:          { name: 'Max',          role: 'Creative Director',    emoji: '🎬', office: 'content', status: 'idle' },
    Ivy:          { name: 'Ivy',          role: 'Content Researcher',   emoji: '🔍', office: 'content', status: 'idle' },
    Blake:        { name: 'Blake',        role: 'Content Writer',       emoji: '✍️', office: 'content', status: 'idle' },
    Finn:         { name: 'Finn',         role: 'SEO Specialist',       emoji: '📈', office: 'content', status: 'idle' },
    Aria:         { name: 'Aria',         role: 'Social Media Writer',  emoji: '📱', office: 'content', status: 'idle' },
    Dana:         { name: 'Dana',         role: 'Editor',               emoji: '✅', office: 'content', status: 'idle' },
  },
  updateAgent: (name, updates) => set(state => ({
    agents: {
      ...state.agents,
      [name]: { ...(state.agents[name] || { name, status: 'idle' }), ...updates }
    }
  })),

  // Jobs
  jobs: [],
  currentJob: null,
  addJob: (job) => set(state => ({ jobs: [job, ...state.jobs] })),
  setCurrentJob: (job) => set({ currentJob: job }),
  updateJob: (jobId, updates) => set(state => ({
    jobs: state.jobs.map(j => j.id === jobId ? { ...j, ...updates } : j),
    currentJob: state.currentJob?.id === jobId ? { ...state.currentJob, ...updates } : state.currentJob
  })),

  // Results viewer
  selectedResult: null,
  setSelectedResult: (r) => set({ selectedResult: r }),

  // Active office highlight
  activeOffice: null,
  setActiveOffice: (o) => set({ activeOffice: o }),

  // Pipeline pulse — tracks active handoff for animated arrows
  activeHandoff: null, // { from: 'Victor', to: 'Lisa' }
  setActiveHandoff: (h) => {
    set({ activeHandoff: h })
    if (h) setTimeout(() => set({ activeHandoff: null }), 1200)
  },

  // PM Clarification state — set when Lisa needs to ask the user questions
  clarification: null, // { jobId, questions: string[], timeoutSeconds: number }
  setClarification: (c) => set({ clarification: c }),
  clearClarification: () => set({ clarification: null }),

  // ── Autonomous Engine state ─────────────────────────────────────────────
  engineMode: null,          // 'think' | 'build' | 'critic' | null
  engineIteration: 0,        // current iteration number
  engineMaxIterations: 4,    // max iterations from engine
  engineIterations: [],      // history: [{ iteration, score, verdict, improvements, gaps, agentsRan, parallelGroups }]
  engineCurrentScore: 0,     // latest score from critic
  engineStable: false,       // whether system reached stability threshold
  engineThinkData: null,     // { expandedFeatures, impliedRequirements, preemptedProblems }

  setEngineMode: (mode) => set({ engineMode: mode }),
  setEngineStart: ({ maxIterations }) => set({
    engineMode: 'think',
    engineIteration: 0,
    engineMaxIterations: maxIterations || 4,
    engineIterations: [],
    engineCurrentScore: 0,
    engineStable: false,
    engineThinkData: null,
  }),
  setEngineThink: (data) => set({ engineThinkData: data, engineMode: 'think' }),
  addEngineIteration: (record) => set(state => ({
    engineIteration: record.iteration,
    engineCurrentScore: record.score,
    engineIterations: [...state.engineIterations, record],
  })),
  setEngineComplete: ({ stable, finalScore, totalIterations }) => set({
    engineMode: null,
    engineStable: stable,
    engineCurrentScore: finalScore,
    engineIteration: totalIterations,
  }),
}))
