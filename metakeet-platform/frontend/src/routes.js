export const PAGE_TO_PATH = {
  Dashboard: "/",
  "Universal Voice-to-Text": "/voice-to-text",
  "Live Meeting Intelligence": "/live-meetings",
  "AI Transcription": "/transcription",
  "Audio & Video Intelligence": "/media-intelligence",
  "AI Meeting Summaries": "/summaries",
  "Meeting Memory": "/meeting-memory",
  "Action Items": "/action-items",
  "Commitment Tracker": "/commitments",
  "AI Writer": "/ai-writer",
  "Email Center": "/email-center",
  "Company Management": "/company",
  Integrations: "/integrations",
  Settings: "/settings",
};

export const PATH_TO_PAGE = Object.fromEntries(
  Object.entries(PAGE_TO_PATH).map(([page, path]) => [path, page])
);

export function resolvePageFromPath(pathname = "/") {
  if (!pathname || pathname === "/") return "Dashboard";
  if (pathname.startsWith("/meetings/")) return "Meeting Memory";
  return PATH_TO_PAGE[pathname] || "Dashboard";
}

export function resolveBreadcrumbLabel(pathname = "/") {
  if (pathname.startsWith("/meetings/")) return "Meeting Details";
  return resolvePageFromPath(pathname);
}
