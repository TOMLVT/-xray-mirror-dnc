/** The page's elements, looked up once. */

export const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

export const stage = $<HTMLDivElement>("stage");
export const video = $<HTMLVideoElement>("video");
export const glCanvas = $<HTMLCanvasElement>("gl");
export const shadeCanvas = $<HTMLCanvasElement>("shade");
export const hudCanvas = $<HTMLCanvasElement>("hud");
export const intro = $<HTMLDivElement>("intro");
export const startBtn = $<HTMLButtonElement>("start");
export const statusEl = $<HTMLDivElement>("status");
export const statusPanel = statusEl.closest(".status-panel") as HTMLElement;
export const dataEl = $<HTMLPreElement>("data");
export const atlasList = $<HTMLDivElement>("atlasList");
export const atlasCount = $<HTMLSpanElement>("atlasCount");
export const stageBar = $<HTMLDivElement>("stageBar");
export const stageBadge = $<HTMLSpanElement>("stageBadge");
export const toastEl = $<HTMLDivElement>("toast");
export const sidebarToggle = $<HTMLButtonElement>("sidebarToggle");
export const sidebarClose = $<HTMLButtonElement>("sidebarClose");
export const sidebarBackdrop = $<HTMLDivElement>("sidebarBackdrop");
export const sidebarEl = $<HTMLElement>("controlsSidebar");
export const mobileQuery = window.matchMedia("(max-width: 980px)");
export const revealSelect = $<HTMLSelectElement>("reveal");
export const cutLabel = $<HTMLLabelElement>("cutlabel");
export const cutRow = $<HTMLDivElement>("cutrow");
export const aiAnalyzeBtn = $<HTMLButtonElement>("aiAnalyze");
export const aiApplyBtn = $<HTMLButtonElement>("aiApply");
export const aiAutoEl = $<HTMLInputElement>("aiAuto");
export const aiCalibrationEl = $<HTMLParagraphElement>("aiCalibration");
export const aiPointerEl = $<HTMLParagraphElement>("aiPointer");
export const aiModelEl = $<HTMLSpanElement>("aiModel");
export const aiStateEl = $<HTMLDivElement>("aiState");
export const aiResultEl = $<HTMLDivElement>("aiResult");
export const aiScoreEl = $<HTMLElement>("aiScore");
export const aiScoreBar = $<HTMLElement>("aiScoreBar");
export const aiSummaryEl = $<HTMLParagraphElement>("aiSummary");
export const aiBodyWrap = $<HTMLDivElement>("aiBodyWrap");
export const aiBodyStateEl = $<HTMLParagraphElement>("aiBodyState");
export const aiIssuesWrap = $<HTMLDivElement>("aiIssuesWrap");
export const aiIssuesEl = $<HTMLDivElement>("aiIssues");
export const aiNextWrap = $<HTMLDivElement>("aiNextWrap");
export const aiNextEl = $<HTMLParagraphElement>("aiNext");
export const aiStructuresWrap = $<HTMLDivElement>("aiStructuresWrap");
export const aiStructuresEl = $<HTMLDivElement>("aiStructures");
export const aiChangesWrap = $<HTMLDivElement>("aiChangesWrap");
export const aiChangesEl = $<HTMLUListElement>("aiChanges");
export const aiNoChangesEl = $<HTMLParagraphElement>("aiNoChanges");
export const themeToggle = $<HTMLButtonElement>("themeToggle");
export const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
export const organSourceButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-organ-source]"));
export const patientFilesInput = $<HTMLInputElement>("patientFiles");
export const patientStateEl = $<HTMLDivElement>("patientState");
export const patientInfoEl = $<HTMLDivElement>("patientInfo");
export const patientBadgeEl = $<HTMLParagraphElement>("patientBadge");
export const patientStatusEl = $<HTMLParagraphElement>("patientStatus");
export const patientBoxEl = $<HTMLDivElement>("patientBox");

// Only the camera picture is zoomed by CSS; the overlay layers are re-rendered at full resolution by the engine.
export const viewport = $<HTMLDivElement>("viewport");
export const viewResetBtn = $<HTMLButtonElement>("viewResetBtn");
