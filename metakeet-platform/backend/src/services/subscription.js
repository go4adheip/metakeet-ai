/**
 * Single source of truth for METAKEET AI's standalone personal demo Free Unlimited plan.
 * All demonstration features are unlocked at ₹0/month with no artificial usage caps;
 * throughput is governed only by local or hosted hardware capacity.
 */

export const FREE_UNLIMITED_ENTITLEMENTS = Object.freeze({
  universalVoiceToText: true,
  liveMeetingIntelligence: true,
  aiTranscription: true,
  audioVideoIntelligence: true,
  aiMeetingSummaries: true,
  meetingMemory: true,
  actionItems: true,
  commitmentTracker: true,
  aiWriter: true,
  emailCenter: true,
  microsoftTeamsSync: true,
  companyManagement: true,
  unlimitedUsage: true,
});

export const FREE_UNLIMITED_FEATURES = Object.freeze([
  { key: "universalVoiceToText", label: "Universal Voice-to-Text & System Dictation", limit: "Unlimited" },
  { key: "liveMeetingIntelligence", label: "Live Meeting Recording & Screen Share Capture", limit: "Unlimited" },
  { key: "aiTranscription", label: "Faster-Whisper AI Transcription & Speaker Labels", limit: "Unlimited" },
  { key: "audioVideoIntelligence", label: "Audio, Video & PaddleOCR Screen Intelligence", limit: "Unlimited" },
  { key: "aiMeetingSummaries", label: "Structured AI Summaries & MOM Generation", limit: "Unlimited" },
  { key: "meetingMemory", label: "Workspace Searchable Meeting Memory", limit: "Unlimited" },
  { key: "actionItems", label: "Automated Action Items & Status Tracking", limit: "Unlimited" },
  { key: "commitmentTracker", label: "Cross-Meeting Commitment Tracker", limit: "Unlimited" },
  { key: "aiWriter", label: "AI Writer & Business Communication Assistant", limit: "Unlimited" },
  { key: "emailCenter", label: "Human-Approved MOM & Follow-Up Email Center", limit: "Unlimited" },
  { key: "microsoftTeamsSync", label: "Microsoft Teams OAuth, Graph Sync & Side Panel", limit: "Unlimited" },
  { key: "companyManagement", label: "Company Admin, RBAC & Multi-User Workspace", limit: "Unlimited seats" },
]);

/**
 * Normalizes a company row (or fallback) into the Free Unlimited subscription payload.
 * @param {object|null|undefined} companyRow
 */
export function buildFreeUnlimitedSubscription(companyRow = {}) {
  const mergedEntitlements = {
    ...FREE_UNLIMITED_ENTITLEMENTS,
    ...(companyRow?.entitlements || companyRow?.entitlements_json || {}),
  };
  for (const key of Object.keys(FREE_UNLIMITED_ENTITLEMENTS)) {
    mergedEntitlements[key] = true;
  }

  return {
    planTier: "free_unlimited",
    planName: companyRow?.planName || companyRow?.plan_name || "Free Unlimited",
    monthlyPriceInr: 0,
    priceLabel: "₹0",
    billingCycle: "Personal Demo Mode (Free)",
    seatLimit: null,
    seatLimitLabel: "Unlimited",
    usageCapLabel: "Unlimited (subject to local hardware capacity)",
    allFeaturesUnlocked: true,
    entitlements: mergedEntitlements,
    features: FREE_UNLIMITED_FEATURES,
  };
}

/**
 * Attaches normalized subscription metadata to a company API response object.
 * @param {object|null|undefined} company
 */
export function withCompanySubscription(company) {
  if (!company) return company;
  const subscription = buildFreeUnlimitedSubscription(company);
  return {
    ...company,
    planTier: subscription.planTier,
    planName: subscription.planName,
    monthlyPriceInr: subscription.monthlyPriceInr,
    seatLimit: subscription.seatLimit,
    subscription,
  };
}
