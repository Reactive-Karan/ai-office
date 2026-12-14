import { create } from 'zustand'

// ── Constants ────────────────────────────────────────────────────
const XP_BY_ROLE = {
  'CEO': 25, 'Product Manager': 30, 'Architect': 35,
  'Frontend Dev': 40, 'Backend Dev': 45, 'QA Engineer': 35,
  'DevOps': 40, 'Bug Fixer': 50, 'Solutions Analyst': 30,
  'Integration Designer': 35, 'Solutions Builder': 45,
  'QA & Evaluator': 35, 'Documentation Lead': 25,
  'Creative Director': 30, 'Content Researcher': 30,
  'Content Writer': 40, 'SEO Specialist': 35,
  'Social Media Writer': 35, 'Editor': 30,
}

const XP_TO_NEXT_LEVEL = [0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200]

export const getXpForLevel = (level) => XP_TO_NEXT_LEVEL[Math.min(level, XP_TO_NEXT_LEVEL.length-1)] || 3200

const ALL_AGENTS = [
  { name:'Victor',role:'CEO'},{ name:'Lisa',role:'Product Manager'},
  { name:'Alex',role:'Architect'},{ name:'Priya',role:'Frontend Dev'},
  { name:'Marcus',role:'Backend Dev'},{ name:'Sam',role:'QA Engineer'},
  { name:'Jordan',role:'DevOps'},{ name:'Felix',role:'Bug Fixer'},
  { name:'Nova',role:'Solutions Analyst'},{ name:'Echo',role:'Integration Designer'},
  { name:'Zara',role:'Solutions Builder'},{ name:'Rex',role:'QA & Evaluator'},
  { name:'Sage',role:'Documentation Lead'},{ name:'Max',role:'Creative Director'},
  { name:'Ivy',role:'Content Researcher'},{ name:'Blake',role:'Content Writer'},
  { name:'Finn',role:'SEO Specialist'},{ name:'Aria',role:'Social Media Writer'},
  { name:'Dana',role:'Editor'},
]

const initAgentLevels = () => {
  const levels = {}
  ALL_AGENTS.forEach(a => { levels[a.name] = { level:1, xp:0, totalXP:0, role:a.role, leveledUpAt:0 } })
  return levels
}

// ── Client request pool ──────────────────────────────────────────
const COMPANIES = [
  { name:'TechFlow', emoji:'🚀', tag:'SaaS' },
  { name:'DataHub',  emoji:'📊', tag:'Analytics' },
  { name:'ShopEasy', emoji:'🛍️', tag:'E-Commerce' },
  { name:'SupportAI',emoji:'🤖', tag:'AI' },
  { name:'AutoFlow', emoji:'⚡', tag:'Automation' },
  { name:'HealthPlus',emoji:'🏥',tag:'HealthTech' },
  { name:'EduLearn', emoji:'📚', tag:'EdTech' },
  { name:'FinTrack', emoji:'💰', tag:'FinTech' },
  { name:'GrowthCo', emoji:'📈', tag:'Marketing' },
  { name:'BuildApp', emoji:'🏗️', tag:'Startup' },
]

const TASKS = {
  fullstack: [
    { title:'SaaS Dashboard',       desc:'React + Node.js dashboard with auth, real-time data, and billing integration.' },
    { title:'E-Commerce Platform',  desc:'Full stack shop with cart, Stripe payments, and inventory management.' },
    { title:'Team Collaboration App',desc:'Real-time project management tool with websockets and file uploads.' },
    { title:'Booking System',       desc:'Online scheduling platform with calendar sync and email notifications.' },
    { title:'Social Feed API',      desc:'Twitter-like backend with feed algorithm, likes, and media uploads.' },
  ],
  'ai-tools': [
    { title:'WhatsApp Support Bot', desc:'GPT-powered customer support bot with FAQ handling and escalation.' },
    { title:'Lead Gen Automation',  desc:'n8n workflow: scrape leads → enrich → CRM sync → email sequence.' },
    { title:'Document AI Pipeline', desc:'Upload PDFs → extract data → summarize → export to spreadsheet.' },
    { title:'Voice Assistant API',  desc:'Speech-to-text → GPT processing → TTS response pipeline.' },
    { title:'Smart Email Responder',desc:'AI agent that reads, categorizes, and drafts replies to your inbox.' },
  ],
  content: [
    { title:'SEO Blog Package',     desc:'10 long-form SEO articles with keyword research and meta optimization.' },
    { title:'Social Media Calendar',desc:'30-day content calendar with captions, hashtags, and posting schedule.' },
    { title:'Product Launch Copy',  desc:'Landing page, email sequence, press release, and ad creatives.' },
    { title:'Email Newsletter Kit', desc:'5 branded email templates with welcome sequence and onboarding flow.' },
    { title:'Brand Storytelling',   desc:'Company story, mission statement, founder bio, and values page.' },
  ],
}

const URGENCY_LEVELS = [
  { label:'🔴 Urgent',  value:'urgent',  multiplier:1.4, deadline:'2 days'  },
  { label:'🟡 Medium',  value:'medium',  multiplier:1.0, deadline:'1 week'  },
  { label:'🟢 Flexible',value:'flexible',multiplier:0.85,deadline:'2 weeks' },
]

let _clientIdCounter = 1
const generateRequest = () => {
  const company = COMPANIES[Math.floor(Math.random()*COMPANIES.length)]
  const type    = ['fullstack','ai-tools','content'][Math.floor(Math.random()*3)]
  const taskPool= TASKS[type]
  const task    = taskPool[Math.floor(Math.random()*taskPool.length)]
  const urgency = URGENCY_LEVELS[Math.floor(Math.random()*URGENCY_LEVELS.length)]
  const baseBudget = 1500 + Math.floor(Math.random() * 8500)
  return {
    id: `client_${_clientIdCounter++}`,
    company: company.name,
    emoji: company.emoji,
    tag: company.tag,
    title: task.title,
    description: task.desc,
    type,
    urgency: urgency.value,
    urgencyLabel: urgency.label,
    deadline: urgency.deadline,
    budget: Math.round(baseBudget * urgency.multiplier),
    receivedAt: Date.now(),
  }
}

// ── Standup messages by agent ────────────────────────────────────
export const STANDUP_MESSAGES = {
  Victor: ['Good morning team! Big sprint today.',`No blockers. Reviewing the product roadmap.`,'Let\'s ship something great today! 🚀'],
  Lisa:   ['Design review at 11, sprint planning at 3.','Task board updated. Check your assignments!','Clarifying client requirements this morning.'],
  Alex:   ['Architecture diagrams updated. Starting system design.','No blockers. DB schema review done.','Planning the microservices split today.'],
  Priya:  ['Working on UI components. No blockers.','CSS fixes done. On to new features.','Component library PR up for review.'],
  Marcus: ['API routes clean. Running integration tests.','Auth module PR ready for review.','Debugging async handlers — done by noon.'],
  Sam:    ['Running regression suite. Found 2 minor issues.','Test coverage at 82%. On track for 90%.','All critical paths green! Looking good.'],
  Jordan: ['CI/CD pipeline green. Ready to deploy. ✅','Monitoring alerts configured. No incidents.','Docker containers healthy, all good.'],
  Felix:  ['Standing by to squash any bugs! 🔧','Reviewed packages — all clean.','No errors in last 3 deployments! 🎉'],
  Nova:   ['Requirements analysis in progress.','Client brief reviewed. No blockers.','Discovery session notes shared.'],
  Echo:   ['Integration spec drafted.','No blockers. API mappings done.','Webhook setup complete.'],
  Zara:   ['Building core logic. Making good progress.','No blockers. Tests passing.','Core module ready for review.'],
  Rex:    ['Evaluation framework set up.','No blockers. Metrics baseline established.','Quality checks passing.'],
  Sage:   ['Documentation draft 60% complete.','No blockers. API docs updated.','README and guides updated.'],
  Max:    ['Content brief reviewed with client.','Creative direction locked in.','No blockers. Mood board approved.'],
  Ivy:    ['Research phase complete.','No blockers. Sources compiled.','Data gathered. Starting outline.'],
  Blake:  ['Draft 1 in progress. Writing smoothly.','No blockers. Structure locked.','Core content written. Editing next.'],
  Finn:   ['Keyword research done.','No blockers. On-page SEO mapped.','Meta tags and schema ready.'],
  Aria:   ['Social captions ready for review.','No blockers. Hashtag strategy done.','Engagement hooks written.'],
  Dana:   ['Final edit round in progress.','No blockers. Grammar pass done.','All copy polished and ready to ship! ✅'],
}

// ── Store ────────────────────────────────────────────────────────
export const useGameStore = create((set, get) => ({
  // HUD stats
  officeLevel: 1,
  officeName: 'Startup Studio',
  officeXP: 0,
  officeXPToNext: 500,
  credits: 2500, // start with some credits
  reputation: 3.5,
  jobsCompleted: 0,

  // Agent levels
  agentLevels: initAgentLevels(),
  recentLevelUp: null, // { name, newLevel }

  // Client inbox
  incomingRequests: [generateRequest(), generateRequest(), generateRequest()],
  acceptedRequests: {},

  // Standup
  standupActive: false,
  standupMessages: {},
  lastStandupDay: null,

  // Walking agents
  walkingAgents: [], // [{ id, agentName, emoji, fromX, fromY, toX, toY, startedAt }]

  // Desk positions (measured from DOM by OfficeMap)
  deskPositions: {}, // { Victor: {x, y}, ... }
  setDeskPositions: (positions) => set({ deskPositions: positions }),

  // ── Agent XP ─────────────────────────────────────────────────
  awardAgentXP: (agentName) => {
    const state = get()
    const agentLevel = state.agentLevels[agentName]
    if (!agentLevel) return
    const xpGain = XP_BY_ROLE[agentLevel.role] || 30
    const newXP   = agentLevel.xp + xpGain
    const newTotal= agentLevel.totalXP + xpGain
    const needed  = getXpForLevel(agentLevel.level)
    if (newXP >= needed) {
      const newLevel = agentLevel.level + 1
      set(s => ({
        agentLevels: { ...s.agentLevels, [agentName]: { ...agentLevel, level: newLevel, xp: newXP - needed, totalXP: newTotal, leveledUpAt: Date.now() } },
        recentLevelUp: { name: agentName, newLevel },
        reputation: Math.min(5, s.reputation + 0.1),
      }))
      setTimeout(() => set({ recentLevelUp: null }), 3000)
    } else {
      set(s => ({ agentLevels: { ...s.agentLevels, [agentName]: { ...agentLevel, xp: newXP, totalXP: newTotal } } }))
    }
  },

  // ── Job completion reward ─────────────────────────────────────
  rewardJobCompletion: (jobId, officeType) => {
    const state = get()
    const accepted = Object.values(state.acceptedRequests).find(r => r.jobId === jobId)
    const baseReward = accepted ? Math.round(accepted.budget * 0.8) : 300 + Math.floor(Math.random()*400)
    const reputationGain = accepted?.urgency === 'urgent' ? 0.15 : 0.08
    const xpGain = 50
    const newOfficeXP = state.officeXP + xpGain
    const levelUp = newOfficeXP >= state.officeXPToNext
    const OFFICE_NAMES = ['Startup Studio','Small Agency','Growth Studio','Pro Firm','Elite Agency','Market Leader']
    set(s => ({
      credits: s.credits + baseReward,
      jobsCompleted: s.jobsCompleted + 1,
      reputation: Math.min(5, s.reputation + reputationGain),
      officeXP: levelUp ? newOfficeXP - s.officeXPToNext : newOfficeXP,
      officeXPToNext: levelUp ? Math.round(s.officeXPToNext * 1.6) : s.officeXPToNext,
      officeLevel: levelUp ? s.officeLevel + 1 : s.officeLevel,
      officeName: OFFICE_NAMES[Math.min(levelUp ? s.officeLevel : s.officeLevel - 1, OFFICE_NAMES.length-1)],
    }))
    return baseReward
  },

  // ── Client inbox ──────────────────────────────────────────────
  addIncomingRequest: () => {
    const req = generateRequest()
    set(s => ({
      incomingRequests: [req, ...s.incomingRequests].slice(0, 8)
    }))
  },

  acceptRequest: (requestId, jobId) => {
    const state = get()
    const req = state.incomingRequests.find(r => r.id === requestId)
    if (!req) return
    set(s => ({
      incomingRequests: s.incomingRequests.filter(r => r.id !== requestId),
      acceptedRequests: { ...s.acceptedRequests, [requestId]: { ...req, jobId, acceptedAt: Date.now() } },
    }))
  },

  declineRequest: (requestId) => {
    set(s => ({ incomingRequests: s.incomingRequests.filter(r => r.id !== requestId) }))
  },

  // ── Standup ───────────────────────────────────────────────────
  triggerStandup: () => {
    const messages = {}
    ALL_AGENTS.forEach(a => {
      const pool = STANDUP_MESSAGES[a.name] || ['No blockers. All good!']
      messages[a.name] = pool[Math.floor(Math.random() * pool.length)]
    })
    set({ standupActive: true, standupMessages: messages, lastStandupDay: new Date().toDateString() })
  },

  endStandup: () => set({ standupActive: false }),

  // ── Walking agents ────────────────────────────────────────────
  addWalker: (agentName, emoji) => {
    const state = get()
    const fromPos = state.deskPositions[agentName]
    if (!fromPos) return
    const walkerId = Date.now()
    set(s => ({ walkingAgents: [...s.walkingAgents.filter(w => w.agentName !== agentName), { id: walkerId, agentName, emoji }] }))
    // auto-remove after 2s
    setTimeout(() => {
      set(s => ({ walkingAgents: s.walkingAgents.filter(w => w.id !== walkerId) }))
    }, 2200)
  },

  clearWalker: (walkerId) => {
    set(s => ({ walkingAgents: s.walkingAgents.filter(w => w.id !== walkerId) }))
  },
}))
