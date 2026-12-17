import { useEffect, useMemo, useRef, useState } from "react";
import { AppContext } from "./appContextStore";
import { apiClient } from "../services/api";
import {
  DEMO_COMPANY,
  DEMO_SIMULATION_STEPS,
  DEMO_USERS,
  INITIAL_ACTION_ITEMS,
  INITIAL_AUDIT_LOGS,
  INITIAL_DEPARTMENTS,
  INITIAL_EMAIL_DRAFTS,
  INITIAL_INTEGRATIONS,
  INITIAL_MEETINGS,
  INITIAL_SETTINGS,
} from "../data/demoData";
import {
  computeActionProgressSeries,
  computeAIInsights,
  computeDashboardMetrics,
  computeWeeklyActivitySeries,
} from "../utils/metrics";

export function AppProvider({ children }) {
  const [activePage, setActivePage] = useState("Dashboard");
  const [demoMode, setDemoMode] = useState(true);
  const [company, setCompany] = useState(DEMO_COMPANY);
  const [departments, setDepartments] = useState(INITIAL_DEPARTMENTS);
  const [users, setUsers] = useState(DEMO_USERS);
  const [currentUser, setCurrentUser] = useState(DEMO_USERS[0]);
  const [meetings, setMeetings] = useState(INITIAL_MEETINGS);
  const [actionItems, setActionItems] = useState(INITIAL_ACTION_ITEMS);
  const [emailDrafts, setEmailDrafts] = useState(INITIAL_EMAIL_DRAFTS);
  const [integrations, setIntegrations] = useState(INITIAL_INTEGRATIONS);
  const [settings, setSettings] = useState(INITIAL_SETTINGS);
  const [auditLogs, setAuditLogs] = useState(INITIAL_AUDIT_LOGS);

  const [selectedMeetingId, setSelectedMeetingId] = useState(
    INITIAL_MEETINGS[0].id
  );
  const [selectedEmailId, setSelectedEmailId] = useState(
    INITIAL_EMAIL_DRAFTS[0].id
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [backendStatus, setBackendStatus] = useState({
    reachable: false,
    databaseConnected: false,
    mode: "frontend-demo",
  });

  // Live microphone recording state (local device mic only)
  const [meetingStatus, setMeetingStatus] = useState("Not Recording");
  const [recordingTime, setRecordingTime] = useState(0);
  const [recordingError, setRecordingError] = useState("");
  const [audioUrl, setAudioUrl] = useState(null);

  // Live Demonstration Simulation state (Weekly Business Operations Review)
  const [simStatus, setSimStatus] = useState("Idle"); // Idle | Running | Paused | Completed
  const [simSeconds, setSimSeconds] = useState(0);

  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioChunksRef = useRef([]);
  const timerRef = useRef(null);
  const simTimerRef = useRef(null);

  const addAuditLog = (action, target, detail) => {
    setAuditLogs((prev) => [
      {
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        actor: currentUser.name,
        role: currentUser.role,
        action,
        target,
        detail,
      },
      ...prev,
    ]);
  };

  // Probe backend health on startup without blocking Demo Mode
  useEffect(() => {
    let active = true;
    apiClient
      .health()
      .then((health) => {
        if (!active) return;
        setBackendStatus({
          reachable: true,
          databaseConnected: Boolean(health.databaseConnected),
          mode: health.mode || "backend",
        });
      })
      .catch(() => {
        if (!active) return;
        setBackendStatus({
          reachable: false,
          databaseConnected: false,
          mode: "frontend-demo",
        });
      });
    return () => {
      active = false;
    };
  }, []);

  // Real microphone timer
  useEffect(() => {
    if (meetingStatus === "Recording") {
      timerRef.current = setInterval(() => {
        setRecordingTime((prev) => prev + 1);
      }, 1000);
    } else {
      clearInterval(timerRef.current);
    }
    return () => clearInterval(timerRef.current);
  }, [meetingStatus]);

  // Demo simulation timer
  useEffect(() => {
    if (simStatus === "Running") {
      simTimerRef.current = setInterval(() => {
        setSimSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      clearInterval(simTimerRef.current);
    }
    return () => clearInterval(simTimerRef.current);
  }, [simStatus]);

  // Derive simulated stream deterministically from simSeconds and simStatus
  const simDerived = useMemo(() => {
    if (simStatus === "Idle") {
      return {
        transcript: [],
        visualSlide: null,
        discussionPoints: [],
        decisions: [],
        extractedActions: [],
      };
    }

    const activeSteps =
      simStatus === "Completed"
        ? DEMO_SIMULATION_STEPS
        : DEMO_SIMULATION_STEPS.filter((s) => s.second <= simSeconds);

    const transcript = activeSteps.map((step) => ({
      id: `sim_tr_${step.second}`,
      time: step.time,
      speaker: step.speaker,
      role: step.role,
      text: step.text,
      important: step.important,
    }));

    const slides = activeSteps.filter((s) => s.visualSlide).map((s) => s.visualSlide);
    const visualSlide = slides.length > 0 ? slides[slides.length - 1] : null;
    const discussionPoints = activeSteps
      .filter((s) => s.discussionPoint)
      .map((s) => s.discussionPoint);
    const decisions = activeSteps
      .filter((s) => s.decision)
      .map((s) => s.decision);
    const extractedActions = activeSteps
      .filter((s) => s.extractedAction)
      .map((s) => s.extractedAction);

    return {
      transcript,
      visualSlide,
      discussionPoints,
      decisions,
      extractedActions,
    };
  }, [simSeconds, simStatus]);

  // Cleanup audio tracks on unmount
  useEffect(() => {
    return () => {
      clearInterval(timerRef.current);
      clearInterval(simTimerRef.current);
      if (mediaRecorderRef.current?.state !== "inactive") {
        mediaRecorderRef.current?.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const visibleMeetings = useMemo(
    () => (demoMode ? meetings : meetings.filter((m) => m.isLiveRecorded)),
    [demoMode, meetings]
  );

  const visibleActionItems = useMemo(
    () => (demoMode ? actionItems : actionItems.filter((t) => t.isLiveCreated)),
    [demoMode, actionItems]
  );

  const dashboardMetrics = useMemo(
    () => computeDashboardMetrics(visibleMeetings, visibleActionItems),
    [visibleMeetings, visibleActionItems]
  );

  const weeklyActivity = useMemo(
    () => computeWeeklyActivitySeries(visibleMeetings),
    [visibleMeetings]
  );

  const actionProgress = useMemo(
    () => computeActionProgressSeries(visibleActionItems),
    [visibleActionItems]
  );

  const aiInsights = useMemo(
    () => computeAIInsights(visibleMeetings, visibleActionItems),
    [visibleMeetings, visibleActionItems]
  );

  const selectedMeeting = useMemo(
    () =>
      visibleMeetings.find((m) => m.id === selectedMeetingId) ||
      visibleMeetings[0] ||
      null,
    [visibleMeetings, selectedMeetingId]
  );

  const navigateTo = (page) => {
    setActivePage(page);
    setMobileMenuOpen(false);
  };

  const openMeetingSummary = (meetingId) => {
    setSelectedMeetingId(meetingId);
    setActivePage("AI Summaries");
  };

  const openMeetingTranscript = (meetingId) => {
    setSelectedMeetingId(meetingId);
    setActivePage("Transcripts");
  };

  // Simulation controls
  const startSimulation = () => {
    setSimSeconds(0);
    setSimStatus("Running");
    addAuditLog(
      "DEMO_SIMULATION_STARTED",
      "Weekly Business Operations Review",
      "Started simulated Audio + Screen-Share meeting workflow"
    );
  };

  const pauseSimulation = () => {
    if (simStatus === "Running") setSimStatus("Paused");
  };

  const resumeSimulation = () => {
    if (simStatus === "Paused") setSimStatus("Running");
  };

  const stopSimulation = () => {
    setSimStatus("Completed");
    setSelectedMeetingId("mtg_weekly_ops_current");
    addAuditLog(
      "DEMO_SIMULATION_COMPLETED",
      "Weekly Business Operations Review",
      "Completed simulated capture and prepared AI summary & email actions"
    );
  };

  const resetSimulation = () => {
    setSimStatus("Idle");
    setSimSeconds(0);
  };

  // Transcript highlighting
  const toggleTranscriptHighlight = (meetingId, lineId) => {
    setMeetings((prev) =>
      prev.map((m) => {
        if (m.id !== meetingId) return m;
        return {
          ...m,
          transcriptPreview: (m.transcriptPreview || []).map((line) =>
            line.id === lineId ? { ...line, important: !line.important } : line
          ),
        };
      })
    );
  };

  // Summary CRUD
  const updateMeetingSummary = (meetingId, updatedSummary) => {
    setMeetings((prev) =>
      prev.map((m) =>
        m.id === meetingId
          ? { ...m, hasSummary: true, summary: updatedSummary }
          : m
      )
    );
    const mtg = meetings.find((m) => m.id === meetingId);
    addAuditLog(
      "SUMMARY_EDITED",
      mtg?.title || meetingId,
      "Updated structured AI meeting report"
    );
  };

  const regenerateMeetingSummary = (meetingId) => {
    const mtg = meetings.find((m) => m.id === meetingId);
    if (!mtg) return;
    const baseSummary = mtg.summary || {
      overview: `Structured synthesis generated from ${mtg.title}.`,
      objective: "Review operational milestones and assign accountable owners.",
      keyPoints:
        mtg.transcriptPreview?.map((l) => `${l.speaker}: ${l.text}`) || [
          "No transcript lines recorded yet — Needs confirmation.",
        ],
      decisions: mtg.decisions?.length
        ? mtg.decisions
        : ["No explicit decisions confirmed."],
      operationalControls: ["Standard team delivery tracking applied."],
      businessDevelopment: ["Not specified"],
      issuesAndChallenges: mtg.unresolvedIssues?.length
        ? mtg.unresolvedIssues
        : ["None reported in transcript."],
      agreedActionItems: actionItems
        .filter((t) => t.meetingId === meetingId)
        .map((t) => ({
          task: t.title,
          owner: t.assignee || "Not specified",
          deadline: t.deadlineLabel || "Needs confirmation",
        })),
      pendingDiscussions: ["Needs confirmation"],
      nextSteps: ["Distribute approved follow-up email to meeting participants."],
      visualObservations: [],
      combinedFindings: [],
      continuity: null,
    };

    setMeetings((prev) =>
      prev.map((m) =>
        m.id === meetingId
          ? {
              ...m,
              hasSummary: true,
              summary: {
                ...baseSummary,
                lastRegeneratedAt: new Date().toISOString(),
              },
            }
          : m
      )
    );
    addAuditLog(
      "SUMMARY_REGENERATED",
      mtg.title,
      "Regenerated structured AI summary preserving verified facts"
    );
  };

  const analyzeAndSyncMeetingSummary = async (meetingId) => {
    const mtg = meetings.find((m) => m.id === meetingId);
    if (!mtg) return null;

    try {
      const auth = await apiClient.demoLogin(currentUser.email);
      apiClient.setToken(auth.token);
      const analysis = await apiClient.analyzeIntelligence({
        title: mtg.title,
        participants: mtg.participants || [],
        segments: mtg.transcriptPreview || [],
        visualObservations: mtg.summary?.visualObservations || [],
      });

      const mergedSummary = {
        ...analysis.summary,
        continuity: mtg.summary?.continuity || null,
        lastAnalyzedProvider: analysis.provider,
      };

      await apiClient.saveMeetingSummary(mtg.id, mergedSummary).catch(() => {});
      updateMeetingSummary(mtg.id, mergedSummary);
      return {
        provider: analysis.provider,
        syncedToBackend: true,
        summary: mergedSummary,
      };
    } catch {
      regenerateMeetingSummary(meetingId);
      return {
        provider: "local-demo-synthesis",
        syncedToBackend: false,
        summary: mtg.summary,
      };
    }
  };

  const syncExtractedActionsToTracker = (meetingId) => {
    const mtg = meetings.find((m) => m.id === meetingId);
    const agreed = mtg?.summary?.agreedActionItems || [];
    if (!mtg || agreed.length === 0) return 0;

    let addedCount = 0;
    agreed.forEach((act) => {
      const exists = actionItems.some(
        (existing) =>
          existing.meetingId === mtg.id &&
          existing.title.toLowerCase() === act.task.toLowerCase()
      );
      if (!exists) {
        addActionItem({
          title: act.task,
          description: `Extracted from ${mtg.title}`,
          assignee: act.owner || "Not specified",
          department: mtg.department || currentUser.department,
          meetingId: mtg.id,
          meetingTitle: mtg.title,
          deadlineLabel: act.deadline || "Needs confirmation",
          priority: "Medium",
          status: "Pending",
        });
        addedCount += 1;
      }
    });

    if (addedCount > 0) {
      addAuditLog(
        "COMMITMENTS_SYNCED",
        mtg.title,
        `Synced ${addedCount} extracted action item(s) to Action Items tracker`
      );
    }
    return addedCount;
  };

  // Action Items CRUD
  const addActionItem = (taskInput) => {
    const newItem = {
      id: `tsk_${Date.now()}`,
      title: taskInput.title,
      description: taskInput.description || "",
      assignee: taskInput.assignee || "Not specified",
      department: taskInput.department || currentUser.department,
      meetingId: taskInput.meetingId || selectedMeeting?.id || "",
      meetingTitle:
        taskInput.meetingTitle || selectedMeeting?.title || "Manual Entry",
      deadline: taskInput.deadline || new Date().toISOString(),
      deadlineLabel: taskInput.deadlineLabel || "Needs confirmation",
      priority: taskInput.priority || "Medium",
      status: taskInput.status || "Pending",
      isLiveCreated: !demoMode,
    };
    setActionItems((prev) => [newItem, ...prev]);
    addAuditLog("ACTION_ITEM_CREATED", newItem.title, `Assigned to ${newItem.assignee}`);
  };

  const updateActionItem = (taskId, patch) => {
    setActionItems((prev) =>
      prev.map((item) => (item.id === taskId ? { ...item, ...patch } : item))
    );
  };

  const deleteActionItem = (taskId) => {
    const found = actionItems.find((t) => t.id === taskId);
    setActionItems((prev) => prev.filter((item) => item.id !== taskId));
    if (found) {
      addAuditLog("ACTION_ITEM_DELETED", found.title, "Removed task from workspace");
    }
  };

  const toggleTaskStatus = (taskId) => {
    setActionItems((prev) =>
      prev.map((item) => {
        if (item.id !== taskId) return item;
        const nextStatus =
          item.status === "Completed" ? "Pending" : "Completed";
        return { ...item, status: nextStatus };
      })
    );
  };

  // Email Center CRUD
  const generateEmailForMeeting = (meetingId, navigate = true) => {
    const mtg = meetings.find((m) => m.id === meetingId) || selectedMeeting;
    if (!mtg) return;

    const meetingTasks = actionItems.filter((t) => t.meetingId === mtg.id);
    const groupedByOwner = meetingTasks.reduce((acc, task) => {
      const owner = task.assignee || "Needs confirmation";
      if (!acc[owner]) acc[owner] = [];
      acc[owner].push(task);
      return acc;
    }, {});

    const actionText =
      Object.keys(groupedByOwner).length > 0
        ? Object.entries(groupedByOwner)
            .map(
              ([owner, tasks]) =>
                `${owner}:\n${tasks
                  .map(
                    (t) =>
                      `- ${t.title}.\n- Deadline: ${
                        t.deadlineLabel || "Needs confirmation"
                      }.`
                  )
                  .join("\n")}`
            )
            .join("\n\n")
        : "No action items extracted yet — Needs confirmation.";

    const keyPointsText = (mtg.summary?.keyPoints || ["Discussion points pending review."])
      .map((pt) => `- ${pt}`)
      .join("\n");

    const nextStepsText = (mtg.summary?.nextSteps || ["Review open items in next sync."])
      .map((st) => `- ${st}`)
      .join("\n");

    const participantEmails = mtg.participants
      .map((name) => users.find((u) => u.name === name)?.email)
      .filter(Boolean);

    const newDraft = {
      id: `eml_${Date.now()}`,
      meetingId: mtg.id,
      meetingTitle: mtg.title,
      subject: `Meeting Summary and Agreed Action Items — ${mtg.title}`,
      recipients:
        participantEmails.length > 0
          ? participantEmails
          : [currentUser.email],
      status: "Draft (Approval Required)",
      provider: "Not Sent",
      updatedAt: new Date().toISOString(),
      body: `Dear Team,\n\nThank you for attending today's ${mtg.title}.\n\nKey Discussion Points:\n${keyPointsText}\n\nAgreed Action Items:\n\n${actionText}\n\nNext Steps:\n${nextStepsText}\n\n${settings.emailSignature}`,
    };

    setEmailDrafts((prev) => [newDraft, ...prev]);
    setSelectedEmailId(newDraft.id);
    addAuditLog(
      "EMAIL_DRAFT_GENERATED",
      mtg.title,
      "Generated follow-up email draft awaiting explicit human approval"
    );

    if (navigate) {
      setActivePage("Email Center");
    }
  };

  const updateEmailDraft = (draftId, patch) => {
    setEmailDrafts((prev) =>
      prev.map((d) =>
        d.id === draftId
          ? { ...d, ...patch, updatedAt: new Date().toISOString() }
          : d
      )
    );
  };

  // Integrations configuration (honest status: never fakes Connected)
  const saveIntegrationConfig = (integrationId, config) => {
    setIntegrations((prev) =>
      prev.map((item) =>
        item.id === integrationId
          ? {
              ...item,
              config,
              status: "Configuration Saved (OAuth Pending)",
            }
          : item
      )
    );
    const target = integrations.find((i) => i.id === integrationId);
    addAuditLog(
      "INTEGRATION_CONFIG_UPDATED",
      target?.name || integrationId,
      "Saved client configuration; OAuth verification still required before Connected status"
    );
  };

  // Company & User Management
  const updateCompany = (patch) => {
    setCompany((prev) => ({ ...prev, ...patch }));
    addAuditLog("COMPANY_UPDATED", company.name, "Updated company workspace settings");
  };

  const addDepartment = (name, lead) => {
    if (!name.trim()) return;
    setDepartments((prev) => [
      ...prev,
      { id: `dept_${Date.now()}`, name: name.trim(), lead: lead || "Unassigned", memberCount: 1 },
    ]);
    addAuditLog("DEPARTMENT_ADDED", name.trim(), `Lead: ${lead || "Unassigned"}`);
  };

  const inviteEmployee = ({ name, email, role, department, title }) => {
    const initials = name
      .split(" ")
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
    const newUser = {
      id: `usr_${Date.now()}`,
      name,
      initials: initials || "EM",
      role,
      title: title || "Team Member",
      department,
      email,
      status: "Invited (Demo)",
    };
    setUsers((prev) => [...prev, newUser]);
    setCompany((prev) => ({ ...prev, seatsUsed: prev.seatsUsed + 1 }));
    addAuditLog("EMPLOYEE_INVITED", email, `Role: ${role}, Department: ${department}`);
  };

  const updateUserRole = (userId, newRole) => {
    setUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, role: newRole } : u))
    );
    if (currentUser.id === userId) {
      setCurrentUser((prev) => ({ ...prev, role: newRole }));
    }
    const target = users.find((u) => u.id === userId);
    addAuditLog("RBAC_ROLE_CHANGED", target?.name || userId, `Assigned role ${newRole}`);
  };

  const updateSettings = (patch) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    addAuditLog("SETTINGS_UPDATED", "Workspace Preferences", "Updated configuration preferences");
  };

  // Preserved local microphone recording
  const startMeeting = async () => {
    try {
      setRecordingError("");
      setAudioUrl(null);
      setRecordingTime(0);
      audioChunksRef.current = [];

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Microphone access is not supported in this environment."
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const audioBlob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });

        if (audioBlob.size > 0) {
          const url = URL.createObjectURL(audioBlob);
          setAudioUrl(url);
        }

        stream.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
      };

      recorder.start();
      setMeetingStatus("Recording");
      addAuditLog("MIC_RECORDING_STARTED", "Local Microphone", "Started device microphone recording");
    } catch (error) {
      setRecordingError(error.message || "Unable to access your microphone.");
      setMeetingStatus("Not Recording");
    }
  };

  const pauseMeeting = () => {
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.pause();
      setMeetingStatus("Paused");
    }
  };

  const resumeMeeting = () => {
    if (mediaRecorderRef.current?.state === "paused") {
      mediaRecorderRef.current.resume();
      setMeetingStatus("Recording");
    }
  };

  const stopMeeting = () => {
    const durationMins = Math.max(1, Math.round(recordingTime / 60));

    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    }

    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
    setMeetingStatus("Not Recording");

    if (recordingTime > 0) {
      const newMeeting = {
        id: `mtg_live_${Date.now()}`,
        title: `Live Microphone Capture (${new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })})`,
        department: currentUser.department,
        project: "Local Audio Capture",
        date: new Date().toISOString(),
        durationMinutes: durationMins,
        status: "Recorded (Mic Only)",
        source: "Local Microphone",
        isLiveRecorded: true,
        hasTranscript: false,
        hasSummary: false,
        hasVisualObservations: false,
        participants: [currentUser.name],
        decisions: [],
        unresolvedIssues: [],
        postponedItems: [],
        summary: null,
        transcriptPreview: [],
      };
      setMeetings((prev) => [newMeeting, ...prev]);
      addAuditLog(
        "MIC_RECORDING_SAVED",
        newMeeting.title,
        `Saved ${durationMins} min local microphone recording`
      );
    }
  };

  const downloadRecording = () => {
    if (!audioUrl) return;
    const link = document.createElement("a");
    link.href = audioUrl;
    link.download = `METAKEET-Meeting-${Date.now()}.webm`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const value = {
    activePage,
    navigateTo,
    demoMode,
    setDemoMode,
    company,
    updateCompany,
    departments,
    addDepartment,
    users,
    inviteEmployee,
    updateUserRole,
    currentUser,
    setCurrentUser,
    meetings: visibleMeetings,
    actionItems: visibleActionItems,
    emailDrafts,
    selectedEmailId,
    setSelectedEmailId,
    integrations,
    saveIntegrationConfig,
    settings,
    updateSettings,
    auditLogs,
    addAuditLog,
    dashboardMetrics,
    weeklyActivity,
    actionProgress,
    aiInsights,
    selectedMeetingId,
    selectedMeeting,
    openMeetingSummary,
    openMeetingTranscript,
    setSelectedMeetingId,
    toggleTranscriptHighlight,
    updateMeetingSummary,
    regenerateMeetingSummary,
    analyzeAndSyncMeetingSummary,
    syncExtractedActionsToTracker,
    addActionItem,
    updateActionItem,
    deleteActionItem,
    toggleTaskStatus,
    generateEmailForMeeting,
    updateEmailDraft,
    searchQuery,
    setSearchQuery,
    mobileMenuOpen,
    setMobileMenuOpen,
    backendStatus,
    meetingStatus,
    recordingTime,
    recordingError,
    audioUrl,
    startMeeting,
    pauseMeeting,
    resumeMeeting,
    stopMeeting,
    downloadRecording,
    simStatus,
    simSeconds,
    simTranscript: simDerived.transcript,
    simVisualSlide: simDerived.visualSlide,
    simDiscussionPoints: simDerived.discussionPoints,
    simDecisions: simDerived.decisions,
    simExtractedActions: simDerived.extractedActions,
    startSimulation,
    pauseSimulation,
    resumeSimulation,
    stopSimulation,
    resetSimulation,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
