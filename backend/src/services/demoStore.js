import bcrypt from "bcryptjs";

const relDate = (daysOffset, hour = 10, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};

export function createDemoSeedPayload() {
  const company = {
    id: "comp_vervecloud",
    name: "VerveCloud Technologies",
    domain: "vervecloud.in",
    industry: "Enterprise SaaS & Cloud Services",
    headquarters: "Bengaluru, India",
    plan: "Pro Plan (₹199/user/month)",
    seatsUsed: 18,
    seatsTotal: 25,
  };

  const departments = [
    { id: "dept_ops", companyId: company.id, name: "Operations", lead: "Aarav Sharma" },
    { id: "dept_eng", companyId: company.id, name: "Engineering", lead: "Priya Nair" },
    { id: "dept_prod", companyId: company.id, name: "Product Management", lead: "Vikram Mehta" },
    { id: "dept_sales", companyId: company.id, name: "Sales & BD", lead: "Sneha Kapoor" },
  ];

  const users = [
    {
      id: "usr_aarav",
      companyId: company.id,
      name: "Aarav Sharma",
      role: "Company Admin",
      title: "Head of Operations",
      department: "Operations",
      email: "aarav.sharma@vervecloud.in",
      status: "Active",
    },
    {
      id: "usr_rahul",
      companyId: company.id,
      name: "Rahul Verma",
      role: "Manager",
      title: "Senior Frontend Lead",
      department: "Engineering",
      email: "rahul.verma@vervecloud.in",
      status: "Active",
    },
    {
      id: "usr_priya",
      companyId: company.id,
      name: "Priya Nair",
      role: "Manager",
      title: "Backend & API Architect",
      department: "Engineering",
      email: "priya.nair@vervecloud.in",
      status: "Active",
    },
    {
      id: "usr_vikram",
      companyId: company.id,
      name: "Vikram Mehta",
      role: "Manager",
      title: "Product Manager",
      department: "Product Management",
      email: "vikram.mehta@vervecloud.in",
      status: "Active",
    },
    {
      id: "usr_sneha",
      companyId: company.id,
      name: "Sneha Kapoor",
      role: "Employee",
      title: "Enterprise Sales Lead",
      department: "Sales & BD",
      email: "sneha.kapoor@vervecloud.in",
      status: "Active",
    },
    {
      id: "usr_ananya",
      companyId: company.id,
      name: "Ananya Iyer",
      role: "Employee",
      title: "QA & Delivery Lead",
      department: "Engineering",
      email: "ananya.iyer@vervecloud.in",
      status: "Active",
    },
  ];

  const meetings = [
    {
      id: "mtg_weekly_ops_current",
      companyId: company.id,
      title: "Weekly Business Operations Review",
      department: "Operations",
      project: "Client Analytics Portal",
      date: relDate(0, 10, 0),
      durationMinutes: 42,
      status: "Completed",
      source: "Demo Simulation (Teams Side Panel)",
      participants: ["Aarav Sharma", "Rahul Verma", "Priya Nair", "Vikram Mehta"],
      decisions: [
        "Remaining client dashboard development must be completed before Friday 5:00 PM.",
        "Staging API integration schema freeze approved for Thursday 4:00 PM.",
      ],
      unresolvedIssues: [
        "SSO multi-tenant timeout edge case on Safari (45 min) remains unresolved.",
      ],
      postponedItems: [
        "Automated GST billing invoice PDF export moved from this Friday to next Wednesday.",
      ],
      summary: {
        overview:
          "Operations, Product, and Engineering reviewed delivery readiness for the Client Analytics Portal.",
        objective: "Align frontend dashboard completion and staging API freeze.",
        keyPoints: [
          "Shared Jira Sprint Dashboard showed 72% overall completion (13/18 stories done).",
          "Backend OAuth token refresh and webhook endpoints passed unit testing.",
        ],
        decisions: [
          "Remaining client dashboard development must be completed before Friday 5:00 PM.",
        ],
        operationalControls: ["Mandatory staging smoke test checklist required."],
        businessDevelopment: ["Acme FinServe (₹14.5L ARR) UAT depends on Friday delivery."],
        issuesAndChallenges: ["Enterprise SSO timeout on Safari after 45 minutes."],
        agreedActionItems: [
          {
            task: "Complete remaining client dashboard analytics widgets",
            owner: "Rahul Verma",
            deadline: "This Friday, 5:00 PM",
          },
        ],
        pendingDiscussions: ["Exact QA regression sign-off window — Needs confirmation."],
        nextSteps: ["Rahul Verma to finalize dashboard widgets by Friday 5:00 PM."],
        visualObservations: [
          "Screen Share (10:03 AM): Jira Sprint Tracker displayed 72% completion (13/18 stories done).",
        ],
        continuity: {
          previousMeetingTitle: "Weekly Business Operations Review (Last Week)",
          completedSinceLast: ["PostgreSQL read-replica setup completed on schedule."],
          delayedFromLast: ["Client dashboard UI completion shifted to Friday 5:00 PM."],
          repeatedTopics: ["Enterprise SSO timeout discussion carried over."],
        },
      },
      transcriptPreview: [
        {
          id: "tr_1",
          time: "10:01 AM",
          speaker: "Aarav Sharma",
          text: "Good morning team. Let's review our Q4 Client Portal progress.",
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
      ],
    },
    {
      id: "mtg_weekly_ops_prev",
      companyId: company.id,
      title: "Weekly Business Operations Review (Last Week)",
      department: "Operations",
      project: "Client Analytics Portal",
      date: relDate(-7, 10, 0),
      durationMinutes: 40,
      status: "Completed",
      source: "Demo Simulation",
      participants: ["Aarav Sharma", "Rahul Verma", "Priya Nair", "Vikram Mehta"],
      decisions: ["Provision PostgreSQL read-replica before pilot onboarding."],
      unresolvedIssues: ["Enterprise SSO session timeout investigation opened."],
      postponedItems: [],
      summary: {
        overview: "Baseline weekly operations review for PostgreSQL scaling and UI delivery.",
        objective: "Track operational readiness for Q4 pilot accounts.",
        keyPoints: ["Database read-replica approved for analytics workloads."],
        decisions: ["Provision PostgreSQL read-replica before pilot traffic."],
        operationalControls: ["Weekly continuity tracking enabled."],
        businessDevelopment: ["Acme FinServe pilot timeline reviewed."],
        issuesAndChallenges: ["Safari SSO timeout first reported."],
        agreedActionItems: [],
        pendingDiscussions: ["Safari SSO timeout root cause."],
        nextSteps: ["Review progress in next week's sync."],
      },
      transcriptPreview: [],
    },
  ];

  const actionItems = [
    {
      id: "tsk_1",
      companyId: company.id,
      title: "Complete remaining client dashboard analytics widgets",
      description: "Finish the 28% remaining frontend metrics widgets before Friday release.",
      assignee: "Rahul Verma",
      department: "Engineering",
      meetingId: "mtg_weekly_ops_current",
      meetingTitle: "Weekly Business Operations Review",
      deadline: relDate(2, 17, 0),
      deadlineLabel: "This Friday, 5:00 PM",
      priority: "High",
      status: "In Progress",
    },
    {
      id: "tsk_2",
      companyId: company.id,
      title: "Deploy OAuth & webhook API integration to staging",
      description: "Freeze staging API schema and publish integration endpoints.",
      assignee: "Priya Nair",
      department: "Engineering",
      meetingId: "mtg_weekly_ops_current",
      meetingTitle: "Weekly Business Operations Review",
      deadline: relDate(1, 16, 0),
      deadlineLabel: "Tomorrow, 4:00 PM",
      priority: "High",
      status: "Pending",
    },
    {
      id: "tsk_3",
      companyId: company.id,
      title: "Resolve Safari 45-minute enterprise SSO session timeout",
      description: "Investigate silent token refresh failure on WebKit browsers.",
      assignee: "Priya Nair",
      department: "Engineering",
      meetingId: "mtg_weekly_ops_prev",
      meetingTitle: "Weekly Business Operations Review (Last Week)",
      deadline: relDate(-2, 17, 0),
      deadlineLabel: "2 days ago (Overdue)",
      priority: "High",
      status: "Overdue",
    },
  ];

  const emailDrafts = [
    {
      id: "eml_1",
      companyId: company.id,
      meetingId: "mtg_weekly_ops_current",
      meetingTitle: "Weekly Business Operations Review",
      subject: "Meeting Summary and Agreed Action Items — Weekly Business Operations Review",
      recipients: ["aarav.sharma@vervecloud.in", "rahul.verma@vervecloud.in"],
      status: "Draft (Approval Required)",
      provider: "Not Sent",
      updatedAt: relDate(0, 10, 48),
      body: "Dear Team,\n\nThank you for attending today's Weekly Business Operations Review.\n\nRegards,\nMETAKEET AI",
    },
  ];

  const integrations = [
    {
      id: "int_teams",
      name: "Microsoft Teams",
      category: "Meetings & Side Panel",
      status: "Configuration Required",
    },
    {
      id: "int_m365",
      name: "Microsoft 365 & Entra ID",
      category: "Identity & Tenant SSO",
      status: "Not Connected",
    },
    {
      id: "int_outlook",
      name: "Microsoft Outlook",
      category: "Email Delivery",
      status: "Not Connected",
    },
    {
      id: "int_gmail",
      name: "Gmail (Google Workspace)",
      category: "Email Delivery",
      status: "Not Connected",
    },
    {
      id: "int_gcal",
      name: "Google Calendar",
      category: "Calendar Sync",
      status: "Not Connected",
    },
  ];

  const settings = {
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

  const auditLogs = [
    {
      id: "aud_1",
      companyId: company.id,
      timestamp: relDate(0, 10, 45),
      actor: "Aarav Sharma",
      role: "Company Admin",
      action: "SUMMARY_GENERATED",
      target: "Weekly Business Operations Review",
      detail: "Generated 10-section AI summary (Demo Mode)",
    },
  ];

  return {
    company,
    departments,
    users,
    meetings,
    actionItems,
    emailDrafts,
    integrations,
    settings,
    auditLogs,
  };
}

// In-memory store initialized with bcrypt password hash for Demo Mode fallback
export function createInMemoryDemoStore() {
  const seed = createDemoSeedPayload();
  const demoPasswordHash = bcrypt.hashSync("MetakeetDemo@2026", 8);

  return {
    companies: [
      {
        ...seed.company,
        settings: { ...seed.settings },
      },
    ],
    departments: [...seed.departments],
    users: seed.users.map((u) => ({ ...u, passwordHash: demoPasswordHash })),
    meetings: [...seed.meetings],
    recordings: [],
    actionItems: [...seed.actionItems],
    emailDrafts: [...seed.emailDrafts],
    integrations: seed.integrations.map((i) => ({
      ...i,
      companyId: seed.company.id,
      config: {},
    })),
    subscriptions: [
      {
        id: `sub_${seed.company.id}`,
        companyId: seed.company.id,
        planId: "plan_pro",
        planName: "Pro Plan",
        pricePerUserInr: 199,
        seatsPurchased: seed.company.seatsTotal,
        status: "proposed_demo",
      },
    ],
    auditLogs: [...seed.auditLogs],
  };
}
