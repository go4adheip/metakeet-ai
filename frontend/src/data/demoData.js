// Realistic Demonstration Dataset for METAKEET AI
// All dates are anchored relative to the current date so analytics and
// "Last 7 Days" charts remain accurate whenever the app is demonstrated.

const createRelativeDate = (daysOffset, hour = 10, minute = 0) => {
  const date = new Date();
  date.setDate(date.getDate() + daysOffset);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
};

export const DEMO_COMPANY = {
  id: "comp_vervecloud",
  name: "VerveCloud Technologies",
  domain: "vervecloud.in",
  industry: "Enterprise SaaS & Cloud Services",
  headquarters: "Bengaluru, India",
  plan: "Pro Plan (₹199/user/month)",
  seatsUsed: 18,
  seatsTotal: 25,
  teamsTenantConnected: false,
  demoMode: true,
};

export const INITIAL_DEPARTMENTS = [
  { id: "dept_ops", name: "Operations", lead: "Aarav Sharma", memberCount: 5 },
  { id: "dept_eng", name: "Engineering", lead: "Priya Nair", memberCount: 9 },
  { id: "dept_prod", name: "Product Management", lead: "Vikram Mehta", memberCount: 4 },
  { id: "dept_sales", name: "Sales & BD", lead: "Sneha Kapoor", memberCount: 7 },
];

export const DEMO_USERS = [
  {
    id: "usr_aarav",
    name: "Aarav Sharma",
    initials: "AS",
    role: "Company Admin",
    title: "Head of Operations",
    department: "Operations",
    email: "aarav.sharma@vervecloud.in",
    status: "Active",
  },
  {
    id: "usr_rahul",
    name: "Rahul Verma",
    initials: "RV",
    role: "Manager",
    title: "Senior Frontend Lead",
    department: "Engineering",
    email: "rahul.verma@vervecloud.in",
    status: "Active",
  },
  {
    id: "usr_priya",
    name: "Priya Nair",
    initials: "PN",
    role: "Manager",
    title: "Backend & API Architect",
    department: "Engineering",
    email: "priya.nair@vervecloud.in",
    status: "Active",
  },
  {
    id: "usr_vikram",
    name: "Vikram Mehta",
    initials: "VM",
    role: "Manager",
    title: "Product Manager",
    department: "Product Management",
    email: "vikram.mehta@vervecloud.in",
    status: "Active",
  },
  {
    id: "usr_sneha",
    name: "Sneha Kapoor",
    initials: "SK",
    role: "Employee",
    title: "Enterprise Sales Lead",
    department: "Sales & BD",
    email: "sneha.kapoor@vervecloud.in",
    status: "Active",
  },
  {
    id: "usr_ananya",
    name: "Ananya Iyer",
    initials: "AI",
    role: "Employee",
    title: "QA & Delivery Lead",
    department: "Engineering",
    email: "ananya.iyer@vervecloud.in",
    status: "Active",
  },
];

export const DEMO_SIMULATION_STEPS = [
  {
    second: 1,
    time: "10:01 AM",
    speaker: "Aarav Sharma",
    role: "Head of Operations",
    text: "Good morning team. Let's review our Q4 Client Portal progress and confirm Friday delivery commitments.",
    important: false,
    visualSlide: {
      title: "Agenda — Weekly Business Operations Review",
      type: "Presentation Slide",
      completionPct: 72,
      highlights: ["Q4 Client Portal Delivery", "API Staging Freeze", "Acme FinServe Onboarding"],
    },
  },
  {
    second: 3,
    time: "10:03 AM",
    speaker: "Rahul Verma",
    role: "Senior Frontend Lead",
    text: "I am sharing the live Jira Sprint Dashboard now. We are currently at 72% completion across 18 sprint stories, and we need to complete the remaining client dashboard work by Friday.",
    important: true,
    visualSlide: {
      title: "Screen Share: Client Portal Sprint Tracker",
      type: "Project Dashboard (OCR Extracted)",
      completionPct: 72,
      storiesDone: "13 / 18 stories completed",
      highlights: [
        "Visual OCR: Project completion displayed as 72%",
        "Frontend Analytics Widgets: 85% complete",
        "Blocker flagged: Billing Invoice PDF formatting",
      ],
    },
    discussionPoint: "Shared sprint dashboard displays 72% completion across 18 deliverables.",
    extractedAction: {
      title: "Complete remaining client dashboard analytics widgets",
      assignee: "Rahul Verma",
      deadlineLabel: "This Friday, 5:00 PM",
      priority: "High",
    },
  },
  {
    second: 5,
    time: "10:06 AM",
    speaker: "Priya Nair",
    role: "Backend & API Architect",
    text: "I will handle the API integration and freeze the staging schema by Thursday 4:00 PM so Ananya can run QA regression.",
    important: true,
    decision: "Staging API schema freeze approved for Thursday 4:00 PM.",
    extractedAction: {
      title: "Deploy OAuth & webhook API integration to staging",
      assignee: "Priya Nair",
      deadlineLabel: "Tomorrow, 4:00 PM",
      priority: "High",
    },
  },
  {
    second: 7,
    time: "10:08 AM",
    speaker: "Vikram Mehta",
    role: "Product Manager",
    text: "Finance requested additional GST tax-line columns on the invoice PDF export. Let's postpone billing export automation to next Wednesday, though the exact QA sign-off hour still needs confirmation.",
    important: false,
    visualSlide: {
      title: "Slide 4: Acme FinServe (₹14.5L ARR) Onboarding Timeline",
      type: "PowerPoint Presentation",
      completionPct: 78,
      highlights: [
        "Visual OCR: Acme FinServe UAT kickoff scheduled Monday 10:00 AM",
        "Postponed: Automated GST invoice PDF export -> Next Wednesday",
      ],
    },
    discussionPoint: "GST billing invoice PDF export postponed to next Wednesday pending Finance confirmation.",
  },
  {
    second: 9,
    time: "10:11 AM",
    speaker: "Aarav Sharma",
    role: "Head of Operations",
    text: "Decision locked: remaining dashboard development must finish before Friday 5:00 PM, and let's keep the unresolved Safari SSO 45-minute timeout issue escalated until resolved.",
    important: true,
    decision: "Remaining client dashboard development must be completed before Friday 5:00 PM.",
    discussionPoint: "Unresolved Safari SSO 45-minute session timeout escalated for urgent fix.",
  },
];

export const INITIAL_MEETINGS = [
  {
    id: "mtg_weekly_ops_current",
    title: "Weekly Business Operations Review",
    department: "Operations",
    project: "Client Analytics Portal",
    date: createRelativeDate(0, 10, 0),
    durationMinutes: 42,
    status: "Completed",
    source: "Demo Simulation (Teams Side Panel)",
    hasTranscript: true,
    hasSummary: true,
    hasVisualObservations: true,
    participants: ["Aarav Sharma", "Rahul Verma", "Priya Nair", "Vikram Mehta"],
    decisions: [
      "Remaining client dashboard development must be completed before Friday 5:00 PM.",
      "Staging API integration schema freeze approved for Thursday 4:00 PM.",
      "Acme FinServe UAT onboarding confirmed for next Monday after QA sign-off.",
    ],
    unresolvedIssues: [
      "SSO multi-tenant timeout edge case on Safari (45 min) remains unresolved.",
    ],
    postponedItems: [
      "Automated GST billing invoice PDF export moved from this Friday to next Wednesday.",
    ],
    summary: {
      overview:
        "Operations, Product, and Engineering reviewed delivery readiness for the Client Analytics Portal ahead of Monday's enterprise UAT kickoff with Acme FinServe. Screen-shared sprint metrics confirmed 72% completion across 18 deliverables.",
      objective:
        "Align frontend dashboard completion, staging API freeze, and QA sign-off deadlines while resolving scope changes on GST billing exports.",
      keyPoints: [
        "Shared Jira Sprint Dashboard showed 72% overall completion (13/18 stories done).",
        "Frontend analytics widgets are at 85% completion under Rahul Verma.",
        "OAuth token refresh and webhook endpoints passed backend unit testing under Priya Nair.",
        "Finance requested additional GST tax-line formatting on automated PDF invoices.",
      ],
      decisions: [
        "Remaining client dashboard development must be completed before Friday 5:00 PM.",
        "Freeze staging API schema by Thursday 4:00 PM for QA regression.",
        "Defer automated GST invoice PDF export to next Wednesday.",
      ],
      operationalControls: [
        "Mandatory staging smoke test checklist required prior to Acme FinServe UAT access.",
        "Daily 15-minute blocker standup enforced through Friday release.",
      ],
      businessDevelopment: [
        "Acme FinServe (₹14.5L ARR enterprise pilot) UAT onboarding depends on Friday's portal delivery.",
      ],
      issuesAndChallenges: [
        "Enterprise SSO session timeout occurs intermittently after 45 minutes on Safari.",
        "GST invoice formatting specification awaiting final Finance approval.",
      ],
      agreedActionItems: [
        {
          task: "Complete remaining client dashboard analytics widgets",
          owner: "Rahul Verma",
          deadline: "This Friday, 5:00 PM",
        },
        {
          task: "Deploy OAuth & webhook API integration to staging",
          owner: "Priya Nair",
          deadline: "Thursday, 4:00 PM",
        },
        {
          task: "Confirm revised GST invoice PDF export deadline with Finance",
          owner: "Vikram Mehta",
          deadline: "Needs confirmation",
        },
      ],
      pendingDiscussions: [
        "Exact QA regression sign-off window on Friday morning — Needs confirmation.",
        "Long-term Safari WebKit silent token refresh fallback architecture.",
      ],
      nextSteps: [
        "Rahul Verma to finalize dashboard widgets by Friday 5:00 PM.",
        "Priya Nair to deploy staging API endpoints by Thursday 4:00 PM.",
        "Aarav Sharma to chair Monday UAT readiness review.",
      ],
      visualObservations: [
        "Screen Share (10:03 AM): Jira Sprint Tracker displayed 72% completion (13/18 stories done).",
        "Slide 4 (10:08 AM): Acme FinServe Q4 Onboarding Timeline highlighted Monday 10:00 AM UAT kickoff.",
      ],
      combinedFindings: [
        {
          topic: "Client Dashboard Delivery",
          audioFinding: "Rahul stated remaining client dashboard work must be completed by Friday.",
          visualFinding: "Shared project dashboard displayed 72% overall completion.",
          decision: "Remaining development work must be completed before Friday 5:00 PM.",
          owner: "Rahul Verma",
          deadline: "This Friday, 5:00 PM",
        },
      ],
      continuity: {
        previousMeetingTitle: "Weekly Business Operations Review (Last Week)",
        previouslyAgreedTasks: [
          "Provision PostgreSQL read-replica for analytics queries (Priya Nair)",
          "Complete client dashboard UI wireframes & core widgets (Rahul Verma)",
          "Investigate Safari SSO timeout report (Priya Nair)",
        ],
        completedSinceLast: [
          "PostgreSQL read-replica setup completed on schedule by Priya Nair.",
        ],
        delayedFromLast: [
          "Client dashboard UI completion shifted from Wednesday to Friday 5:00 PM.",
        ],
        changedDeadlines: [
          "Automated GST invoice PDF export moved from This Friday to Next Wednesday.",
        ],
        unresolvedFromLast: [
          "Safari 45-minute SSO session timeout remains open across consecutive meetings.",
        ],
        repeatedTopics: [
          "Enterprise SSO session timeout discussion carried over for the second consecutive week.",
        ],
      },
    },
    transcriptPreview: [
      {
        id: "tr_1",
        time: "10:01 AM",
        speaker: "Aarav Sharma",
        text: "Good morning team. Let's review our Q4 Client Portal progress and confirm Friday delivery commitments.",
        important: false,
      },
      {
        id: "tr_2",
        time: "10:03 AM",
        speaker: "Rahul Verma",
        text: "Looking at the shared sprint dashboard, we are at 72% completion. We need to complete the client dashboard by Friday.",
        important: true,
      },
      {
        id: "tr_3",
        time: "10:06 AM",
        speaker: "Priya Nair",
        text: "I will handle the API integration and have the staging endpoints live by Thursday afternoon.",
        important: true,
      },
      {
        id: "tr_4",
        time: "10:08 AM",
        speaker: "Vikram Mehta",
        text: "Finance requested extra GST columns on the billing export, so we should postpone invoice PDF automation to next Wednesday.",
        important: false,
      },
      {
        id: "tr_5",
        time: "10:11 AM",
        speaker: "Aarav Sharma",
        text: "Agreed. Let's lock the dashboard for Friday and review UAT readiness in Monday's sync.",
        important: true,
      },
    ],
  },
  {
    id: "mtg_client_onboarding",
    title: "Q4 Client Onboarding & API Delivery Sync",
    department: "Engineering",
    project: "Enterprise Pilot Onboarding",
    date: createRelativeDate(-1, 14, 30),
    durationMinutes: 35,
    status: "Completed",
    source: "Demo Simulation",
    hasTranscript: true,
    hasSummary: true,
    hasVisualObservations: true,
    participants: ["Priya Nair", "Rahul Verma", "Ananya Iyer", "Sneha Kapoor"],
    decisions: [
      "Adopt isolated sandbox API keys for all new enterprise pilot tenants.",
    ],
    unresolvedIssues: [],
    postponedItems: [],
    summary: {
      overview:
        "Reviewed technical onboarding checklist for three Q4 enterprise pilot accounts and validated API rate-limiting thresholds.",
      objective:
        "Finalize onboarding playbooks and SLA monitoring alerts before pilot launch.",
      keyPoints: [
        "Pilot workspace provisioning script reduces setup time from 2 hours to 12 minutes.",
        "Rate limit set to 1,200 requests/minute for Tier-1 enterprise tenants.",
      ],
      decisions: [
        "Use isolated sandbox API keys during the 14-day pilot phase.",
      ],
      operationalControls: [
        "Automated Teams webhook alert if 5xx error rate exceeds 0.5%.",
      ],
      businessDevelopment: [
        "Three pilot accounts represent ₹32L in potential Q1 annual renewals.",
      ],
      issuesAndChallenges: [
        "One client requires custom IP allowlisting before production cutover.",
      ],
      agreedActionItems: [
        {
          task: "Run end-to-end API load test for pilot tenants",
          owner: "Ananya Iyer",
          deadline: "This Friday, 3:00 PM",
        },
        {
          task: "Create 12-minute pilot workspace provisioning script",
          owner: "Ananya Iyer",
          deadline: "Completed",
        },
      ],
      pendingDiscussions: [
        "IP allowlist automation timeline — Not specified.",
      ],
      nextSteps: [
        "Ananya Iyer to execute end-to-end API load test before Friday.",
      ],
      visualObservations: [
        "Architecture diagram showed API gateway + isolated tenant schema routing.",
      ],
      combinedFindings: [],
      continuity: null,
    },
    transcriptPreview: [
      {
        id: "tr_co_1",
        time: "02:32 PM",
        speaker: "Priya Nair",
        text: "Tier-1 tenant rate limiting is configured at 1,200 requests per minute with isolated PostgreSQL schema routing.",
        important: true,
      },
      {
        id: "tr_co_2",
        time: "02:39 PM",
        speaker: "Ananya Iyer",
        text: "The workspace provisioning script is ready and cuts onboarding setup from two hours down to 12 minutes.",
        important: true,
      },
      {
        id: "tr_co_3",
        time: "02:47 PM",
        speaker: "Sneha Kapoor",
        text: "Three pilot accounts worth ₹32L in annual potential are waiting on load test sign-off.",
        important: false,
      },
    ],
  },
  {
    id: "mtg_sales_pipeline",
    title: "Enterprise Sales Pipeline & Renewal Forecast",
    department: "Sales & BD",
    project: "Q4 Enterprise Revenue",
    date: createRelativeDate(-2, 11, 15),
    durationMinutes: 48,
    status: "Completed",
    source: "Demo Simulation",
    hasTranscript: true,
    hasSummary: true,
    hasVisualObservations: false,
    participants: ["Sneha Kapoor", "Aarav Sharma", "Vikram Mehta"],
    decisions: [
      "Approve 12% annual commitment discount for 50+ seat enterprise contracts.",
    ],
    unresolvedIssues: [
      "Procurement security questionnaire for Meridian Logistics awaiting legal clause review.",
    ],
    postponedItems: [],
    summary: {
      overview:
        "Evaluated 9 active mid-market and enterprise opportunities closing this month, focusing on security compliance and ₹199/user/month Pro tier pricing.",
      objective:
        "Confirm Q4 revenue forecast and unblock enterprise procurement reviews.",
      keyPoints: [
        "₹199/user/month Pro tier is resonating strongly with 20–80 seat operations teams.",
        "Meridian Logistics requested SOC-2 documentation and 90-day data retention controls.",
      ],
      decisions: [
        "Offer 12% annual-pay discount exclusively for 50+ seat agreements.",
      ],
      operationalControls: [
        "All custom SLA terms require Operations & Legal sign-off.",
      ],
      businessDevelopment: [
        "Projected Q4 pipeline stands at ₹68.4L across 9 qualified enterprise accounts.",
      ],
      issuesAndChallenges: [
        "Procurement legal turnaround averaging 9 business days.",
      ],
      agreedActionItems: [
        {
          task: "Send SOC-2 & data retention packet to Meridian Logistics",
          owner: "Sneha Kapoor",
          deadline: "Yesterday (Overdue)",
        },
      ],
      pendingDiscussions: [
        "Custom indemnification clause requested by Meridian Legal — Needs confirmation.",
      ],
      nextSteps: [
        "Sneha Kapoor to send updated security compliance packet to Meridian Logistics.",
      ],
      visualObservations: [],
      combinedFindings: [],
      continuity: null,
    },
    transcriptPreview: [
      {
        id: "tr_sp_1",
        time: "11:18 AM",
        speaker: "Sneha Kapoor",
        text: "Our Q4 pipeline stands at ₹68.4L across 9 qualified accounts, and the ₹199 per user Pro plan is converting quickly.",
        important: true,
      },
      {
        id: "tr_sp_2",
        time: "11:31 AM",
        speaker: "Aarav Sharma",
        text: "We can approve a 12% annual commitment discount for contracts above 50 seats.",
        important: true,
      },
    ],
  },
  {
    id: "mtg_product_roadmap",
    title: "Product Roadmap & Q1 Sprint Planning",
    department: "Product Management",
    project: "METAKEET Teams & AI v2",
    date: createRelativeDate(-3, 16, 0),
    durationMinutes: 55,
    status: "Completed",
    source: "Demo Simulation",
    hasTranscript: true,
    hasSummary: true,
    hasVisualObservations: true,
    participants: ["Vikram Mehta", "Rahul Verma", "Priya Nair", "Ananya Iyer"],
    decisions: [
      "Prioritize Microsoft Teams Meeting Side Panel and Previous-Meeting Continuity in Q1.",
    ],
    unresolvedIssues: [],
    postponedItems: [],
    summary: {
      overview:
        "Scoped Q1 engineering capacity across meeting intelligence, Teams integration, and multimodal slide OCR.",
      objective:
        "Lock Q1 top-3 product bets and assign engineering leads.",
      keyPoints: [
        "Customer interviews highlighted Previous-Meeting Continuity as the #1 differentiator.",
        "Faster-Whisper local transcription benchmarked at 0.35x real-time on T4 GPU.",
      ],
      decisions: [
        "Ship Teams Side Panel v1 and Continuity Engine in January sprint cycle.",
      ],
      operationalControls: [
        "Strict privacy boundary: no automated email sends without explicit human approval.",
      ],
      businessDevelopment: [
        "Teams AppSource listing expected to drive 3x inbound enterprise demos.",
      ],
      issuesAndChallenges: [
        "Real-time participant media bot requires dedicated Cloud Media hosting.",
      ],
      agreedActionItems: [
        {
          task: "Publish finalized Q1 Product Requirements Document",
          owner: "Vikram Mehta",
          deadline: "Next Monday",
        },
      ],
      pendingDiscussions: [
        "GPU inference cluster region selection — Not specified.",
      ],
      nextSteps: [
        "Vikram Mehta to publish finalized Q1 PRD by Monday.",
      ],
      visualObservations: [
        "Roadmap matrix showed 60% capacity allocated to Teams & Multimodal AI.",
      ],
      combinedFindings: [],
      continuity: null,
    },
    transcriptPreview: [
      {
        id: "tr_pr_1",
        time: "04:05 PM",
        speaker: "Vikram Mehta",
        text: "Enterprise prospects consistently rank Continuity from Previous Meetings as our strongest differentiator.",
        important: true,
      },
      {
        id: "tr_pr_2",
        time: "04:22 PM",
        speaker: "Priya Nair",
        text: "Faster-Whisper benchmarked cleanly at 0.35x real-time, keeping transcription costs predictable.",
        important: false,
      },
    ],
  },
  {
    id: "mtg_security_audit",
    title: "Cloud Infrastructure & Security Audit",
    department: "Engineering",
    project: "Tenant Isolation & Compliance",
    date: createRelativeDate(-5, 15, 0),
    durationMinutes: 30,
    status: "Completed",
    source: "Demo Simulation",
    hasTranscript: true,
    hasSummary: true,
    hasVisualObservations: false,
    participants: ["Priya Nair", "Aarav Sharma", "Ananya Iyer"],
    decisions: [
      "Enforce 90-day default media retention with automated lifecycle purge.",
    ],
    unresolvedIssues: [],
    postponedItems: [],
    summary: {
      overview:
        "Reviewed company-level PostgreSQL tenant isolation, encrypted token storage, and media retention policies.",
      objective:
        "Ensure zero cross-tenant data leakage and compliant recording storage.",
      keyPoints: [
        "All PostgreSQL queries scoped strictly by company_id.",
        "Audio/video blobs stored in object storage rather than PostgreSQL bytea.",
      ],
      decisions: [
        "Default recording retention set to 90 days with configurable admin override.",
      ],
      operationalControls: [
        "Audit log entries mandated for recording downloads, deletions, and email sends.",
      ],
      businessDevelopment: [
        "Supports enterprise security review requirements.",
      ],
      issuesAndChallenges: [
        "Need automated alert for expiring OAuth refresh tokens.",
      ],
      agreedActionItems: [
        {
          task: "Configure audit log middleware across Express routes",
          owner: "Priya Nair",
          deadline: "Next Tuesday",
        },
      ],
      pendingDiscussions: [],
      nextSteps: [
        "Priya Nair to add audit log middleware across all Express routes.",
      ],
      visualObservations: [],
      combinedFindings: [],
      continuity: null,
    },
    transcriptPreview: [
      {
        id: "tr_sa_1",
        time: "03:04 PM",
        speaker: "Priya Nair",
        text: "All media binaries stay in object storage while PostgreSQL holds metadata, retention timestamps, and tenant foreign keys.",
        important: true,
      },
    ],
  },
  {
    id: "mtg_weekly_ops_prev",
    title: "Weekly Business Operations Review (Last Week)",
    department: "Operations",
    project: "Client Analytics Portal",
    date: createRelativeDate(-7, 10, 0),
    durationMinutes: 40,
    status: "Completed",
    source: "Demo Simulation",
    hasTranscript: true,
    hasSummary: true,
    hasVisualObservations: false,
    participants: ["Aarav Sharma", "Rahul Verma", "Priya Nair", "Vikram Mehta"],
    decisions: [
      "Provision PostgreSQL read-replica before client pilot onboarding.",
    ],
    unresolvedIssues: [
      "Enterprise SSO session timeout investigation opened.",
    ],
    postponedItems: [],
    summary: {
      overview:
        "Baseline weekly operations review setting targets for PostgreSQL scaling and client portal UI delivery.",
      objective: "Track operational readiness for Q4 pilot accounts.",
      keyPoints: [
        "Target set for client dashboard UI completion by mid-week.",
        "Database read-replica approved for analytics workloads.",
      ],
      decisions: [
        "Provision PostgreSQL read-replica before pilot traffic.",
      ],
      operationalControls: ["Weekly continuity tracking enabled."],
      businessDevelopment: ["Acme FinServe pilot timeline reviewed."],
      issuesAndChallenges: ["Safari SSO timeout first reported."],
      agreedActionItems: [
        {
          task: "Provision PostgreSQL read-replica for analytics queries",
          owner: "Priya Nair",
          deadline: "Completed",
        },
      ],
      pendingDiscussions: ["Safari SSO timeout root cause."],
      nextSteps: ["Review progress in next week's operations sync."],
      visualObservations: [],
      combinedFindings: [],
      continuity: null,
    },
    transcriptPreview: [
      {
        id: "tr_prev_1",
        time: "10:05 AM",
        speaker: "Aarav Sharma",
        text: "Let's target mid-week for the client dashboard UI and get the PostgreSQL read-replica provisioned.",
        important: true,
      },
    ],
  },
  {
    id: "mtg_upcoming_uat",
    title: "Client Portal UAT Readiness & Sign-off",
    department: "Operations",
    project: "Client Analytics Portal",
    date: createRelativeDate(0, 16, 30),
    durationMinutes: 30,
    status: "Scheduled",
    source: "Microsoft Teams (Demo Schedule)",
    hasTranscript: false,
    hasSummary: false,
    hasVisualObservations: false,
    participants: ["Aarav Sharma", "Ananya Iyer", "Rahul Verma"],
    decisions: [],
    unresolvedIssues: [],
    postponedItems: [],
    summary: null,
    transcriptPreview: [],
  },
];

export const INITIAL_ACTION_ITEMS = [
  {
    id: "tsk_1",
    title: "Complete remaining client dashboard analytics widgets",
    description:
      "Finish the 28% remaining frontend metrics widgets seen on the shared sprint board before Friday release.",
    assignee: "Rahul Verma",
    department: "Engineering",
    meetingId: "mtg_weekly_ops_current",
    meetingTitle: "Weekly Business Operations Review",
    deadline: createRelativeDate(2, 17, 0),
    deadlineLabel: "This Friday, 5:00 PM",
    priority: "High",
    status: "In Progress",
  },
  {
    id: "tsk_2",
    title: "Deploy OAuth & webhook API integration to staging",
    description:
      "Freeze staging API schema and publish integration endpoints for QA regression testing.",
    assignee: "Priya Nair",
    department: "Engineering",
    meetingId: "mtg_weekly_ops_current",
    meetingTitle: "Weekly Business Operations Review",
    deadline: createRelativeDate(1, 16, 0),
    deadlineLabel: "Tomorrow, 4:00 PM",
    priority: "High",
    status: "Pending",
  },
  {
    id: "tsk_3",
    title: "Send SOC-2 & data retention packet to Meridian Logistics",
    description:
      "Share updated security compliance questionnaire and 90-day retention policy.",
    assignee: "Sneha Kapoor",
    department: "Sales & BD",
    meetingId: "mtg_sales_pipeline",
    meetingTitle: "Enterprise Sales Pipeline & Renewal Forecast",
    deadline: createRelativeDate(-1, 18, 0),
    deadlineLabel: "Yesterday (Overdue)",
    priority: "High",
    status: "Overdue",
  },
  {
    id: "tsk_4",
    title: "Resolve Safari 45-minute enterprise SSO session timeout",
    description:
      "Investigate silent token refresh failure on WebKit browsers and deploy hotfix.",
    assignee: "Priya Nair",
    department: "Engineering",
    meetingId: "mtg_weekly_ops_prev",
    meetingTitle: "Weekly Business Operations Review (Last Week)",
    deadline: createRelativeDate(-2, 17, 0),
    deadlineLabel: "2 days ago (Overdue)",
    priority: "High",
    status: "Overdue",
  },
  {
    id: "tsk_5",
    title: "Confirm revised GST invoice PDF export deadline with Finance",
    description:
      "Validate tax-line formatting requirements and lock Wednesday delivery slot.",
    assignee: "Vikram Mehta",
    department: "Product Management",
    meetingId: "mtg_weekly_ops_current",
    meetingTitle: "Weekly Business Operations Review",
    deadline: createRelativeDate(-1, 12, 0),
    deadlineLabel: "Yesterday (Overdue)",
    priority: "Medium",
    status: "Overdue",
  },
  {
    id: "tsk_6",
    title: "Run end-to-end API load test for pilot tenants",
    description:
      "Simulate 1,200 req/min burst traffic across isolated tenant schemas.",
    assignee: "Ananya Iyer",
    department: "Engineering",
    meetingId: "mtg_client_onboarding",
    meetingTitle: "Q4 Client Onboarding & API Delivery Sync",
    deadline: createRelativeDate(2, 15, 0),
    deadlineLabel: "This Friday, 3:00 PM",
    priority: "Medium",
    status: "Pending",
  },
  {
    id: "tsk_7",
    title: "Publish finalized Q1 Product Requirements Document",
    description:
      "Include Teams Side Panel v1 scope and Continuity Engine acceptance criteria.",
    assignee: "Vikram Mehta",
    department: "Product Management",
    meetingId: "mtg_product_roadmap",
    meetingTitle: "Product Roadmap & Q1 Sprint Planning",
    deadline: createRelativeDate(3, 18, 0),
    deadlineLabel: "Next Monday",
    priority: "Medium",
    status: "Pending",
  },
  {
    id: "tsk_8",
    title: "Configure audit log middleware across Express routes",
    description:
      "Log recording downloads, deletions, and follow-up email dispatches.",
    assignee: "Priya Nair",
    department: "Engineering",
    meetingId: "mtg_security_audit",
    meetingTitle: "Cloud Infrastructure & Security Audit",
    deadline: createRelativeDate(4, 17, 0),
    deadlineLabel: "Next Tuesday",
    priority: "Low",
    status: "Pending",
  },
  {
    id: "tsk_9",
    title: "Provision PostgreSQL read-replica for analytics queries",
    description: "Completed ahead of Q4 pilot onboarding.",
    assignee: "Priya Nair",
    department: "Engineering",
    meetingId: "mtg_weekly_ops_prev",
    meetingTitle: "Weekly Business Operations Review (Last Week)",
    deadline: createRelativeDate(-3, 17, 0),
    deadlineLabel: "Completed",
    priority: "High",
    status: "Completed",
  },
  {
    id: "tsk_10",
    title: "Create 12-minute pilot workspace provisioning script",
    description: "Automated onboarding checklist verified on staging.",
    assignee: "Ananya Iyer",
    department: "Engineering",
    meetingId: "mtg_client_onboarding",
    meetingTitle: "Q4 Client Onboarding & API Delivery Sync",
    deadline: createRelativeDate(-1, 17, 0),
    deadlineLabel: "Completed",
    priority: "Medium",
    status: "Completed",
  },
  {
    id: "tsk_11",
    title: "Approve 12% annual enterprise discount tier sheet",
    description: "Signed off for 50+ seat contracts in Q4.",
    assignee: "Aarav Sharma",
    department: "Operations",
    meetingId: "mtg_sales_pipeline",
    meetingTitle: "Enterprise Sales Pipeline & Renewal Forecast",
    deadline: createRelativeDate(-2, 16, 0),
    deadlineLabel: "Completed",
    priority: "Medium",
    status: "Completed",
  },
  {
    id: "tsk_12",
    title: "Finalize 90-day media retention & lifecycle policy",
    description: "Approved by Operations and Security leads.",
    assignee: "Aarav Sharma",
    department: "Operations",
    meetingId: "mtg_security_audit",
    meetingTitle: "Cloud Infrastructure & Security Audit",
    deadline: createRelativeDate(-4, 17, 0),
    deadlineLabel: "Completed",
    priority: "High",
    status: "Completed",
  },
];

export const INITIAL_EMAIL_DRAFTS = [
  {
    id: "eml_1",
    meetingId: "mtg_weekly_ops_current",
    meetingTitle: "Weekly Business Operations Review",
    subject: "Meeting Summary and Agreed Action Items — Weekly Business Operations Review",
    recipients: [
      "aarav.sharma@vervecloud.in",
      "rahul.verma@vervecloud.in",
      "priya.nair@vervecloud.in",
      "vikram.mehta@vervecloud.in",
    ],
    status: "Draft (Approval Required)",
    provider: "Not Sent",
    updatedAt: createRelativeDate(0, 10, 48),
    body: `Dear Team,

Thank you for attending today's Weekly Business Operations Review.

Key Discussion Points:
- Client Analytics Portal sprint board showed 72% completion (13/18 stories done).
- Backend OAuth & webhook API integration endpoints passed unit tests and are ready for staging.
- Automated GST billing invoice PDF export moved to next Wednesday pending Finance formatting sign-off.
- Acme FinServe (₹14.5L ARR) UAT kickoff confirmed for Monday 10:00 AM.

Agreed Action Items:

Rahul Verma:
- Complete remaining client dashboard analytics widgets.
- Deadline: This Friday, 5:00 PM.

Priya Nair:
- Deploy OAuth & webhook API integration to staging.
- Deadline: Thursday, 4:00 PM.

Vikram Mehta:
- Confirm revised GST invoice PDF export deadline with Finance.
- Deadline: Needs confirmation.

Next Steps:
- Complete staging QA smoke tests prior to Monday UAT.
- Continue daily 15-minute blocker standups until Friday release.

Regards,
METAKEET AI`,
  },
];

export const INITIAL_INTEGRATIONS = [
  {
    id: "int_teams",
    name: "Microsoft Teams",
    category: "Meetings & Side Panel",
    status: "Configuration Required",
    description:
      "Embed METAKEET AI inside the Teams meetingSidePanel and read permitted meeting metadata via Microsoft Graph.",
    permissions: [
      "OnlineMeetings.Read",
      "OnlineMeetingTranscript.Read.All",
      "OnlineMeetingRecording.Read.All",
      "Calls.JoinGroupCall.All (Media Bot only)",
    ],
    adminApproval: "Microsoft Entra ID Global/Teams Administrator consent required.",
    hostingNote:
      "Side panel runs on HTTPS React app; real-time participant media bot requires Windows Cloud Media platform.",
  },
  {
    id: "int_m365",
    name: "Microsoft 365 & Entra ID",
    category: "Identity & Tenant SSO",
    status: "Not Connected",
    description:
      "Authenticate employees via Microsoft Entra ID OAuth 2.0 and sync organization directory & departments.",
    permissions: ["User.Read", "Directory.Read.All", "Group.Read.All"],
    adminApproval: "Tenant Admin consent required for directory sync.",
    hostingNote: "Uses OAuth 2.0 Authorization Code flow with PKCE.",
  },
  {
    id: "int_outlook",
    name: "Microsoft Outlook",
    category: "Email Delivery",
    status: "Not Connected",
    description:
      "Send user-approved meeting follow-up emails directly through Microsoft Graph Mail API.",
    permissions: ["Mail.Send", "Mail.ReadWrite"],
    adminApproval: "Delegated user OAuth consent required before sending.",
    hostingNote: "Never sends automatically without explicit user approval.",
  },
  {
    id: "int_gmail",
    name: "Gmail (Google Workspace)",
    category: "Email Delivery",
    status: "Not Connected",
    description:
      "Create drafts and send user-approved meeting follow-ups through Gmail API OAuth.",
    permissions: ["https://www.googleapis.com/auth/gmail.send", "gmail.compose"],
    adminApproval: "Google Cloud OAuth verification required for production external users.",
    hostingNote: "Tokens encrypted server-side; explicit Send confirmation required.",
  },
  {
    id: "int_gcal",
    name: "Google Calendar",
    category: "Calendar Sync",
    status: "Not Connected",
    description:
      "Import upcoming meeting schedules, participant lists, and agenda context automatically.",
    permissions: ["https://www.googleapis.com/auth/calendar.readonly"],
    adminApproval: "Standard Google OAuth user consent.",
    hostingNote: "Syncs upcoming schedule metadata without accessing private body attachments.",
  },
];

export const INITIAL_SETTINGS = {
  audioVideoMode: "audio_video",
  screenShareAnalysis: true,
  transcriptionLanguage: "en-IN",
  speakerIdentification: true,
  recordingQuality: "high_1080p",
  retentionDays: 90,
  autoDeleteExpired: true,
  requireParticipantConsent: true,
  aiProvider: "configurable_open_llm",
  whisperModel: "faster-whisper-medium",
  notifyOverdueTasks: true,
  notifySummaryReady: true,
  emailSignature: "Regards,\nMETAKEET AI",
};

export const INITIAL_AUDIT_LOGS = [
  {
    id: "aud_1",
    timestamp: createRelativeDate(0, 10, 45),
    actor: "Aarav Sharma",
    role: "Company Admin",
    action: "SUMMARY_GENERATED",
    target: "Weekly Business Operations Review",
    detail: "Generated 10-section AI summary & Continuity report (Demo Mode)",
  },
  {
    id: "aud_2",
    timestamp: createRelativeDate(0, 10, 48),
    actor: "Aarav Sharma",
    role: "Company Admin",
    action: "EMAIL_DRAFT_CREATED",
    target: "Weekly Business Operations Review",
    detail: "Prepared follow-up draft for 4 recipients (Pending human approval)",
  },
  {
    id: "aud_3",
    timestamp: createRelativeDate(-1, 15, 10),
    actor: "Priya Nair",
    role: "Manager",
    action: "RETENTION_POLICY_UPDATED",
    target: "Organization Security Settings",
    detail: "Configured 90-day media retention with automated purge",
  },
];

export const PRICING_PLANS = [
  {
    id: "plan_free",
    name: "Free Plan",
    priceLabel: "₹0",
    cadence: "forever",
    description: "For small teams evaluating structured meeting summaries.",
    features: [
      "Up to 10 AI meeting summaries / month",
      "Basic speaker-labeled transcription",
      "Basic action item extraction",
      "Manual email draft copy & export",
    ],
    cta: "Current Evaluation Tier",
  },
  {
    id: "plan_pro",
    name: "Pro Plan",
    priceMonthlyInr: 199,
    priceLabel: "₹199",
    cadence: "/user/month",
    highlighted: true,
    description:
      "Full meeting intelligence, continuity tracking, and email workflows for growing teams.",
    features: [
      "Unlimited AI summaries & extended meeting history",
      "Continuity from Previous Meetings comparison",
      "Audio + Screen-Sharing multimodal intelligence",
      "Kanban & employee-wise action tracking",
      "Team & department insights analytics",
      "Gmail & Outlook OAuth draft & send workflows",
    ],
    cta: "Configure Pro Seats",
  },
  {
    id: "plan_enterprise",
    name: "Enterprise",
    priceLabel: "Custom",
    cadence: "annual agreement",
    description:
      "Dedicated infrastructure, custom deployment, and organization-wide Teams governance.",
    features: [
      "Full Company Admin, RBAC & audit log compliance",
      "Custom self-hosted Faster-Whisper & LLM endpoints",
      "Microsoft Teams Cloud Media real-time bot support",
      "Dedicated PostgreSQL & encrypted object storage",
      "Priority enterprise onboarding & SLA",
    ],
    cta: "Request Architecture Review",
  },
];
