import { env } from "../../config/env.js";

/**
 * Independent Meeting Intelligence Module.
 * Combines audio transcript segments + screen-share visual observations
 * into a 10-section structured report without fabricating missing facts.
 */
export async function analyzeMeetingContent({
  title = "Untitled Meeting",
  participants = [],
  segments = [],
  visualObservations = [],
}) {
  // Attempt configurable LLM endpoint when reachable
  if (env.llmApiUrl) {
    try {
      const prompt = [
        "Return ONLY valid JSON with keys: overview, objective, keyPoints, decisions, operationalControls, businessDevelopment, issuesAndChallenges, agreedActionItems (array of {task, owner, deadline}), pendingDiscussions, nextSteps, visualObservations, combinedFindings.",
        "Never invent facts. If owner or deadline is missing, use 'Not specified' or 'Needs confirmation'.",
        `Meeting: ${title}`,
        `Participants: ${participants.join(", ") || "Not specified"}`,
        `Transcript:\n${segments.map((s) => `${s.time || ""} ${s.speaker}: ${s.text}`).join("\n")}`,
        `Visual Observations:\n${visualObservations.join("\n") || "None"}`,
      ].join("\n\n");

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`${env.llmApiUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(env.llmApiKey ? { Authorization: `Bearer ${env.llmApiKey}` } : {}),
        },
        body: JSON.stringify({
          model: env.llmModel,
          temperature: 0.1,
          messages: [{ role: "user", content: prompt }],
          response_format: { type: "json_object" },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const payload = await res.json();
        const rawText = payload?.choices?.[0]?.message?.content;
        if (rawText) {
          const parsed = JSON.parse(rawText);
          return {
            provider: env.llmProvider,
            model: env.llmModel,
            isFallback: false,
            summary: parsed,
          };
        }
      }
    } catch {
      // Fall back cleanly to deterministic structured extraction
    }
  }

  // Deterministic extraction strictly from provided transcript & visual observations
  const keyPoints =
    segments.length > 0
      ? segments.slice(0, 6).map((s) => `${s.speaker || "Speaker"}: ${s.text}`)
      : ["No transcript statements provided — Needs confirmation."];

  const decisionRegex = /\b(decided|agreed|approved|locked|confirm|confirmed|must)\b/i;
  const actionRegex = /\b(will|need to|should|complete|finish|deploy|send|handle)\b/i;
  const deadlineRegex = /\b(friday|monday|tuesday|wednesday|thursday|tomorrow|next week|\d{1,2}:\d{2})\b/i;

  const decisions = segments
    .filter((s) => decisionRegex.test(s.text || ""))
    .map((s) => s.text);

  const agreedActionItems = segments
    .filter((s) => actionRegex.test(s.text || ""))
    .map((s) => {
      const deadlineMatch = (s.text || "").match(deadlineRegex);
      return {
        task: s.text,
        owner: s.speaker || "Not specified",
        deadline: deadlineMatch ? deadlineMatch[0] : "Needs confirmation",
      };
    });

  const combinedFindings = [];
  if (visualObservations.length > 0 && agreedActionItems.length > 0) {
    combinedFindings.push({
      topic: title,
      audioFinding: agreedActionItems[0].task,
      visualFinding: visualObservations[0],
      decision: decisions[0] || "Needs confirmation",
      owner: agreedActionItems[0].owner,
      deadline: agreedActionItems[0].deadline,
    });
  }

  return {
    provider: "deterministic-extractor",
    model: "rule-based-v1",
    isFallback: true,
    summary: {
      overview: `Structured analysis of "${title}" across ${segments.length} transcript statements and ${visualObservations.length} visual observations.`,
      objective: "Capture verified discussion points, decisions, and commitments.",
      keyPoints,
      decisions: decisions.length > 0 ? decisions : ["Not specified"],
      operationalControls: ["Preserve exact figures and explicit participant commitments."],
      businessDevelopment: ["Not specified"],
      issuesAndChallenges: segments
        .filter((s) => /\b(issue|timeout|blocker|delay|postpone)\b/i.test(s.text || ""))
        .map((s) => s.text),
      agreedActionItems,
      pendingDiscussions: ["Review any items marked 'Needs confirmation'."],
      nextSteps: agreedActionItems.length
        ? agreedActionItems.map((a) => `${a.owner}: ${a.task} (${a.deadline})`)
        : ["Needs confirmation"],
      visualObservations,
      combinedFindings,
    },
  };
}
