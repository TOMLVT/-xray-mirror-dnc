/**
 * Pictures, videos and other files of a comment: the "+" menu, the tray of files waiting above the
 * input, the upload, and how they look inside a bubble. Modelled on the chat of asset.nctu.edu.vn.
 */

import { el } from "../app/dom";
import { state, tr } from "../app/state";
import { ImageViewer } from "../imageViewer/imageViewer";

export interface CommentAttachment {
  id: string;
  name: string;
  type: string;
  size: number;
  width?: number;
  height?: number;
}

type Kind = "image" | "video" | "file";
type Tone = "excel" | "word" | "pdf" | "slides" | "archive" | "other";

interface StagedFile {
  file: File;
  kind: Kind;
  /** Object URL of a picture or video, for the preview. */
  preview: string | null;
  /** Set once it is in the bucket, so that trying again does not send it twice. */
  sent?: CommentAttachment;
}

const FILE_API = "/api/atlas/comments/file";
/** Same numbers as in server/commentFiles.ts. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_FILES = 10;
/** Pictures are stored as WebP no larger than this, as api-asset does. */
const MAX_SIDE = 1920;
const WEBP_QUALITY = 0.82;

/** What every browser can show; the rest is offered as a download. */
const IMAGES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/bmp"]);
const VIDEOS = new Set(["video/mp4", "video/webm", "video/quicktime", "video/ogg"]);

const svg = (body: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICON = {
  image: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M8 9h2M8 13h8M8 17h8"/>',
  pin: '<path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
};

export const kindOf = (type: string): Kind => (IMAGES.has(type) ? "image" : VIDEOS.has(type) ? "video" : "file");

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Extension for the paper icon and its colour. */
export function documentType(name: string): { ext: string; tone: Tone } {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(name.trim())?.[1].toLowerCase() ?? "file";
  const tones: [Tone, string[]][] = [
    ["excel", ["xls", "xlsx", "csv", "ods"]],
    ["word", ["doc", "docx", "odt"]],
    ["slides", ["ppt", "pptx", "odp"]],
    ["pdf", ["pdf"]],
    ["archive", ["zip", "rar", "7z", "tar", "gz"]],
  ];
  return { ext, tone: tones.find(([, list]) => list.includes(ext))?.[0] ?? "other" };
}

/** Largest size within MAX_SIDE, never enlarged. */
export function fitSize(width: number, height: number): [number, number] {
  const k = Math.min(1, MAX_SIDE / Math.max(width, height));
  return [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))];
}

const fileUrl = (id: string, download = false): string => `${FILE_API}?id=${encodeURIComponent(id)}${download ? "&download=1" : ""}`;

// ---- Files waiting to be sent ----

let staged: StagedFile[] = [];
/** Share sent so far, 0 to 1, while an upload runs. */
let progress: number | null = null;
let notice = "";
let changed: () => void = () => undefined;
/** Kept here so that the browser does not drop it while its window is open. */
let picker: HTMLInputElement | null = null;

export const stagedCount = (): number => staged.length;
export const isUploading = (): boolean => progress !== null;
/** Called whenever the tray has to be drawn again. */
export const onStagedChange = (fn: () => void): void => {
  changed = fn;
};

function drop(items: StagedFile[]): void {
  for (const it of items) if (it.preview) URL.revokeObjectURL(it.preview);
  staged = staged.filter((it) => !items.includes(it));
}

export function clearStaged(): void {
  drop(staged);
  notice = "";
  changed();
}

export function showNotice(text: string): void {
  notice = text;
  changed();
}

export function stageFiles(files: Iterable<File>): void {
  if (isUploading()) return;
  notice = "";
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) {
      notice = tr("comments.fileTooBig", { name: file.name, max: formatFileSize(MAX_FILE_BYTES) });
    } else if (!file.size) {
      notice = tr("comments.fileEmpty", { name: file.name });
    } else if (staged.length >= MAX_FILES) {
      notice = tr("comments.tooManyFiles", { n: MAX_FILES });
      break;
    } else {
      const kind = kindOf(file.type);
      staged.push({ file, kind, preview: kind === "file" ? null : URL.createObjectURL(file) });
    }
  }
  changed();
}

function pickFiles(accept: string): void {
  picker = el("input", { type: "file", multiple: "", ...(accept ? { accept } : {}) });
  picker.addEventListener("change", () => {
    if (picker?.files?.length) stageFiles(picker.files);
    picker = null;
  });
  picker.click();
}

/** Content of the menu over the "+" button. */
export function attachMenu(close: () => void, pinOnModel: () => void): HTMLElement {
  const item = (cls: string, icon: string, label: string, run: () => void): HTMLElement =>
    el("button", {
      type: "button",
      class: `cmt-attach-item ${cls}`,
      role: "menuitem",
      html: svg(icon),
      onclick: () => {
        close();
        run();
      },
    }, el("span", { text: label }));
  const menu = el("div", { class: "cmt-attach-menu", role: "menu", "aria-label": tr("comments.attach") }, [
    item("is-image", ICON.image, tr("comments.attachMedia"), () => pickFiles("image/*,video/*")),
    item("is-file", ICON.file, tr("comments.attachFile"), () => pickFiles("")),
    item("is-pin", ICON.pin, tr("comments.pinBtn"), pinOnModel),
  ]);
  menu.addEventListener("keydown", (e) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const items = [...menu.querySelectorAll<HTMLElement>(".cmt-attach-item")];
    items[(items.indexOf(document.activeElement as HTMLElement) + step + items.length) % items.length].focus();
  });
  return menu;
}

/** A sheet of paper with a folded corner and the extension on it. */
function paperIcon(name: string): HTMLElement {
  const { ext, tone } = documentType(name);
  return el("span", { class: `cmt-paper ${tone}${ext.length > 4 ? " long" : ""}`, "aria-hidden": "true" }, [
    el("span", {
      html:
        '<svg viewBox="0 0 36 44"><path class="sheet" d="M4 .5h21.5l10 10V40A3.5 3.5 0 0 1 32 43.5H4A3.5 3.5 0 0 1 .5 40V4A3.5 3.5 0 0 1 4 .5Z"/>' +
        '<path class="fold" d="M25.5.5v6.5a3.5 3.5 0 0 0 3.5 3.5h6.5"/></svg>',
    }),
    el("b", { text: ext }),
  ]);
}

const fileLabel = (name: string, size: number): HTMLElement =>
  el("span", { class: "cmt-file-text" }, [
    el("span", { class: "cmt-file-name", text: name }),
    el("span", { class: "cmt-file-sub", text: `${documentType(name).ext.toUpperCase()} · ${formatFileSize(size)}` }),
  ]);

/** Draws the waiting files into the tray above the input. */
export function renderTray(tray: HTMLElement): void {
  // Drawing again would send a long row of files back to its start.
  const left = tray.querySelector(".cmt-tray-list")?.scrollLeft ?? 0;
  tray.textContent = "";
  tray.hidden = !staged.length && !notice;
  if (tray.hidden) return;
  if (staged.length) {
    const title =
      progress !== null
        ? tr("comments.uploading", { n: Math.round(progress * 100) })
        : staged.length === 1
          ? tr("comments.attached")
          : tr("comments.attachedN", { n: staged.length });
    const head = el("div", { class: "cmt-tray-head" }, el("span", { class: "cmt-tray-title", role: "status", text: title }));
    if (staged.length > 1 && !isUploading()) {
      head.append(el("button", { type: "button", class: "cmt-tray-clear", text: tr("comments.clearFiles"), onclick: clearStaged }));
    }
    const list = el("ul", { class: "cmt-tray-list" });
    for (const it of staged) {
      const li = el("li", { class: it.preview ? "media" : "doc", title: it.file.name });
      if (it.preview && it.kind === "video") {
        const video = el("video", { src: `${it.preview}#t=0.1`, preload: "metadata", playsinline: "" });
        video.muted = true;
        li.append(video, el("span", { class: "cmt-play", html: svg(ICON.play) }));
      } else if (it.preview) {
        li.append(el("img", { src: it.preview, alt: it.file.name }));
      } else {
        li.append(paperIcon(it.file.name), fileLabel(it.file.name, it.file.size));
      }
      if (!isUploading()) {
        const label = tr("comments.removeFile", { name: it.file.name });
        li.append(
          el("button", {
            type: "button",
            class: "cmt-tray-x",
            title: label,
            "aria-label": label,
            html: svg(ICON.close),
            onclick: () => {
              drop([it]);
              notice = "";
              changed();
            },
          }),
        );
      }
      list.append(li);
    }
    tray.append(head, list);
    list.scrollLeft = left;
    if (progress !== null) {
      const bar = el("span", { class: "cmt-tray-bar", "aria-hidden": "true" });
      bar.style.setProperty("--done", String(progress));
      tray.append(bar);
    }
  }
  if (notice) tray.append(el("p", { class: "cmt-tray-note", role: "alert", text: notice }));
}

// ---- Upload ----

const encode = (canvas: HTMLCanvasElement, type: string): Promise<Blob | null> =>
  new Promise((ok) => canvas.toBlob((b) => ok(b?.type === type ? b : null), type, WEBP_QUALITY));

interface Prepared {
  blob: Blob;
  name: string;
  width?: number;
  height?: number;
}

/** Makes a picture smaller before it travels. Moving GIFs, and pictures that would only grow, stay as they are. */
async function shrink(file: File): Promise<Prepared> {
  const asIs: Prepared = { blob: file, name: file.name };
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") return asIs;
  const bmp = await createImageBitmap(file).catch(() => null); // a type this browser cannot read, such as HEIC in Chrome
  if (!bmp) return asIs;
  const [width, height] = fitSize(bmp.width, bmp.height);
  const original: Prepared = { ...asIs, width: bmp.width, height: bmp.height };
  if (file.type === "image/gif" || (file.type === "image/webp" && width === bmp.width)) {
    bmp.close();
    return original;
  }
  const canvas = el("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(bmp, 0, 0, width, height);
  bmp.close();
  // Safari cannot write WebP: JPEG then, unless the picture may be see-through.
  const blob = (await encode(canvas, "image/webp")) ?? (/png|webp|avif/.test(file.type) ? null : await encode(canvas, "image/jpeg"));
  if (!blob || (blob.size >= file.size && IMAGES.has(file.type))) return original;
  const ext = blob.type === "image/webp" ? "webp" : "jpg";
  return { blob, name: `${file.name.replace(/\.[^.]*$/, "")}.${ext}`, width, height };
}

/** Width and height of a video, so that its place in the bubble is right before it loads. */
function videoSize(url: string): Promise<{ width?: number; height?: number }> {
  return new Promise((ok) => {
    const v = el("video", { preload: "metadata" });
    const done = (): void => {
      clearTimeout(timer);
      ok(v.videoWidth ? { width: v.videoWidth, height: v.videoHeight } : {});
      v.removeAttribute("src");
    };
    const timer = setTimeout(done, 3000);
    v.onloadedmetadata = done;
    v.onerror = done;
    v.src = url;
  });
}

/** Sends the bytes straight to the bucket; fetch cannot tell how far it is. */
function put(url: string, type: string, blob: Blob, onProgress: (share: number) => void): Promise<void> {
  return new Promise((ok, no) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? ok() : no(new Error(`Upload failed: ${xhr.status}`)));
    xhr.onerror = () => no(new Error("Upload failed"));
    xhr.send(blob);
  });
}

class HttpError extends Error {
  constructor(readonly status: number) {
    super(String(status));
  }
}

async function send(it: StagedFile, onProgress: (share: number) => void): Promise<CommentAttachment> {
  const ready: Prepared = it.kind === "video" ? { blob: it.file, name: it.file.name, ...(await videoSize(it.preview!)) } : await shrink(it.file);
  const { blob, ...about } = ready;
  const res = await fetch(FILE_API, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...about, type: blob.type, size: blob.size }),
  });
  if (!res.ok) throw new HttpError(res.status);
  const { id, type, uploadUrl } = (await res.json()) as { id: string; type: string; uploadUrl: string };
  await put(uploadUrl, type, blob, onProgress);
  return { id, ...about, type, size: blob.size };
}

/** Uploads all waiting files; null when that failed, with the files still in the tray and the reason below them. */
export async function uploadStaged(): Promise<CommentAttachment[] | null> {
  const items = [...staged];
  const total = items.reduce((sum, it) => sum + it.file.size, 0);
  let before = 0;
  notice = "";
  progress = 0;
  changed();
  try {
    for (const it of items) {
      it.sent ??= await send(it, (share) => {
        progress = (before + share * it.file.size) / total;
        changed();
      });
      before += it.file.size;
    }
    return items.map((it) => it.sent!);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 0;
    notice = tr(status === 503 ? "comments.filesOff" : status === 507 ? "comments.storageFull" : "comments.uploadFailed");
    return null;
  } finally {
    progress = null;
    changed();
  }
}

// ---- Inside a bubble ----

function openImage(a: CommentAttachment): void {
  (state.viewer ??= new ImageViewer(tr)).open({
    src: fileUrl(a.id),
    page: fileUrl(a.id),
    title: a.name,
    credit: formatFileSize(a.size),
    fileName: a.name,
  });
}

const FRAME_MAX_H = 320;

function sizeFrame(node: HTMLElement, a: CommentAttachment, fallback: [number, number]): void {
  const [w, h] = a.width && a.height ? [a.width, a.height] : fallback;
  node.style.aspectRatio = `${w} / ${h}`;
  node.style.width = `${Math.round(Math.max(140, Math.min(w, (FRAME_MAX_H * w) / h)))}px`;
}

export const onlyImages = (list: CommentAttachment[]): boolean => list.every((a) => kindOf(a.type) === "image");

export function renderAttachments(list: CommentAttachment[]): HTMLElement {
  const wrap = el("div", { class: "cmt-files" });
  const images = list.filter((a) => kindOf(a.type) === "image");
  if (images.length) {
    const grid = el("div", { class: `cmt-images${images.length > 1 ? " many" : ""}` });
    for (const a of images) {
      const btn = el(
        "button",
        { type: "button", class: "cmt-image", title: a.name, "aria-label": tr("comments.viewImage", { name: a.name }), onclick: () => openImage(a) },
        el("img", { src: fileUrl(a.id), alt: a.name, loading: "lazy", decoding: "async" }),
      );
      if (images.length === 1) sizeFrame(btn, a, [4, 3]);
      grid.append(btn);
    }
    wrap.append(grid);
  }
  for (const a of list) {
    const kind = kindOf(a.type);
    if (kind === "video") {
      const video = el("video", { class: "cmt-video", src: fileUrl(a.id), controls: "", playsinline: "", preload: "metadata", title: a.name });
      sizeFrame(video, a, [16, 9]);
      wrap.append(video);
    } else if (kind === "file") {
      wrap.append(
        el("a", { class: "cmt-file", href: fileUrl(a.id, true), download: a.name, title: a.name }, [
          paperIcon(a.name),
          fileLabel(a.name, a.size),
          el("span", { class: "cmt-file-get", html: svg(ICON.download) }),
        ]),
      );
    }
  }
  return wrap;
}
