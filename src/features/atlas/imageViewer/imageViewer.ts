// Full-screen picture viewer: zoom, pan, turn, flip, download, copy. Same look and moves as the
// ImagePreviewDialog of the DNC admin site, written for plain DOM.
import type { AtlasKey } from "../i18n";

export interface ViewerImage {
  src: string;
  title: string;
  credit: string;
  /** Page of the picture, with its author and licence. */
  page: string;
  /** Name to save it under, for a picture that does not come from Commons. */
  fileName?: string;
}

export interface Pose {
  zoom: number;
  x: number;
  y: number;
  turn: number;
  flipX: boolean;
  flipY: boolean;
}

export const ZOOM_MIN = 0.4;
export const ZOOM_MAX = 6;
const ZOOM_STEP = 0.25;
const TAP_ZOOM = 2.25;
/** Width Wikimedia serves ready-made and that fills most screens. */
const LARGE = 1280;

export const restPose = (): Pose => ({ zoom: 1, x: 0, y: 0, turn: 0, flipX: false, flipY: false });

/** Left and right have changed places (two flips together are only half a turn). */
export const isMirrored = (p: Pose): boolean => p.flipX !== p.flipY;

/** Zooms so that the point (cx, cy), measured from the middle of the stage, stays where it is. */
export function zoomAt(p: Pose, zoom: number, cx = 0, cy = 0): Pose {
  const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));
  const k = z / p.zoom;
  return { ...p, zoom: z, x: cx - (cx - p.x) * k, y: cy - (cy - p.y) * k };
}

/** Turns by 90 degrees as seen on screen, also when the picture is flipped. */
export const turnBy = (p: Pose, deg: number): Pose => ({ ...p, turn: p.turn + (isMirrored(p) ? -deg : deg) });

/** Sharper versions of a Wikimedia thumbnail, best first; none for a picture that is already the original. */
export function largerVersions(src: string): string[] {
  const m = /^https:\/\/[a-z]+\.wikimedia\.org\/wikipedia\/commons\/thumb\/(\w\/\w\w\/([^/]+))\/\d+px-/.exec(src);
  if (!m) return [];
  // Wikimedia refuses to enlarge: a file narrower than this has only its original.
  return [src.replace(/\/\d+px-/, `/${LARGE}px-`), `https://upload.wikimedia.org/wikipedia/commons/${m[1]}`];
}

/** File name for a download: the name on Commons, with the type of what is really served. */
export function fileNameOf(img: Pick<ViewerImage, "page" | "fileName">, src: string): string {
  if (img.fileName) return img.fileName;
  const name = decodeURIComponent(img.page.split("/File:")[1] ?? "image").replace(/[\\/:*?"<>|]/g, "_");
  const ext = /\.(\w+)$/.exec(src)?.[1] ?? "png";
  return name.toLowerCase().endsWith(`.${ext.toLowerCase()}`) ? name : `${name}.${ext}`;
}

const ICONS = {
  zoomIn: '<circle cx="10.5" cy="10.5" r="7"/><path d="M15.7 15.7L21 21M10.5 7.5v6M7.5 10.5h6"/>',
  zoomOut: '<circle cx="10.5" cy="10.5" r="7"/><path d="M15.7 15.7L21 21M7.5 10.5h6"/>',
  left: '<path d="M4 4v5h5"/><path d="M4.6 9A8 8 0 1 1 8 18.9"/><circle cx="12" cy="12" r="1.2"/>',
  right: '<path d="M20 4v5h-5"/><path d="M19.4 9A8 8 0 1 0 16 18.9"/><circle cx="12" cy="12" r="1.2"/>',
  flipX: '<path d="M10 4v16H3z"/><path d="M14 4v16h7z" fill="currentColor"/>',
  flipY: '<path d="M4 10h16V3z"/><path d="M4 14h16v7z" fill="currentColor"/>',
  reset: '<path d="M8 3L4 7l4 4"/><path d="M4 7h9.5a6.5 6.5 0 1 1-6.5 6.5"/>',
  download: '<path d="M12 3v13M6.5 11L12 16.5 17.5 11M5 21h14"/>',
  copy: '<rect x="8" y="3" width="12" height="15" rx="2"/><path d="M16 21H7a3 3 0 0 1-3-3V7"/>',
  open: '<path d="M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/><path d="M15 3h6v6M21 3l-9 9"/>',
  close: '<path d="M5 5l14 14M19 5L5 19"/>',
};
type Act = keyof typeof ICONS;
const BAR: (Act | null)[] = ["zoomIn", "zoomOut", null, "left", "right", "flipX", "flipY", "reset", null, "download", "copy", "open"];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  n.className = cls;
  return n;
};

export class ImageViewer {
  private readonly dlg = el("dialog", "viewer");
  private readonly stage = el("div", "viewer-stage");
  private readonly img = el("img", "viewer-img");
  private readonly state = el("p", "viewer-state");
  private readonly title = el("b", "viewer-title");
  private readonly credit = el("a", "viewer-credit");
  private readonly mirrored = el("p", "viewer-mirrored");
  private readonly toast = el("p", "viewer-toast");
  private readonly buttons = new Map<Act, HTMLButtonElement>();
  private pose = restPose();
  private current: ViewerImage | null = null;
  /** Width and height the picture is laid out for, before any zoom. */
  private size: [number, number] | null = null;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private moved = false;
  private lastTap = { time: 0, x: 0, y: 0 };
  private toastTimer = 0;
  private closeTimer = 0;

  constructor(private readonly tr: (key: AtlasKey) => string) {
    this.img.draggable = false;
    this.img.hidden = true;
    this.stage.append(this.img, this.state);
    const head = el("div", "viewer-head");
    const text = el("div", "viewer-text");
    this.credit.target = "_blank";
    this.credit.rel = "noopener";
    text.append(this.title, this.credit);
    head.append(text, this.button("close"));
    const bar = el("div", "viewer-bar");
    bar.setAttribute("role", "toolbar");
    for (const a of BAR) bar.append(a ? this.button(a) : el("i", "viewer-sep"));
    this.mirrored.setAttribute("role", "status");
    this.toast.setAttribute("role", "status");
    const foot = el("div", "viewer-foot");
    foot.append(this.toast, this.mirrored, bar);
    this.dlg.append(this.stage, head, foot);
    document.body.append(this.dlg);
    this.dlg.addEventListener("cancel", (e) => {
      e.preventDefault(); // Escape: close with the same motion as the button
      this.close();
    });
    this.dlg.addEventListener("keydown", (e) => this.key(e));
    this.dlg.addEventListener("wheel", (e) => this.wheel(e), { passive: false });
    this.stage.addEventListener("pointerdown", (e) => this.down(e));
    this.stage.addEventListener("pointermove", (e) => this.move(e));
    this.stage.addEventListener("pointerup", (e) => this.up(e));
    this.stage.addEventListener("pointercancel", (e) => this.up(e));
    window.addEventListener("resize", () => this.dlg.open && this.layout());
  }

  open(image: ViewerImage): void {
    clearTimeout(this.closeTimer);
    this.dlg.classList.remove("closing");
    this.current = image;
    this.pose = restPose();
    this.size = null;
    this.pointers.clear();
    this.dlg.setAttribute("aria-label", image.title);
    this.title.textContent = image.title;
    this.credit.textContent = image.credit;
    this.credit.href = image.page;
    this.mirrored.textContent = "";
    this.toast.textContent = "";
    for (const [a, b] of this.buttons) b.title = b.ariaLabel = this.tr(`viewer.${a}`);
    this.ready(false, this.tr("viewer.loading"));
    if (!this.dlg.open) this.dlg.showModal();
    this.buttons.get("close")!.focus();
    void this.load(image);
  }

  close(): void {
    if (!this.dlg.open || this.dlg.classList.contains("closing")) return;
    const done = (): void => {
      this.dlg.classList.remove("closing");
      this.dlg.close();
      this.current = null;
      this.img.removeAttribute("src");
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
    this.dlg.classList.add("closing");
    this.closeTimer = window.setTimeout(done, 180);
  }

  private button(a: Act): HTMLButtonElement {
    const b = el("button", `viewer-btn ${a}`);
    b.type = "button";
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[a]}</svg>`;
    b.addEventListener("click", () => this.act(a));
    this.buttons.set(a, b);
    return b;
  }

  /** The small picture first, as the panel has it already; then a sharper one in its place. */
  private async load(image: ViewerImage): Promise<void> {
    const fetchImage = (src: string): Promise<HTMLImageElement> =>
      new Promise((ok, no) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = no;
        i.src = src;
      });
    const larger = largerVersions(image.src);
    for (const src of [image.src, ...larger]) {
      const got = await fetchImage(src).catch(() => null);
      if (this.current !== image) return;
      if (!got) continue;
      this.img.src = src;
      this.img.alt = image.title;
      if (!this.size) {
        // A small original is not blown up beyond twice its size.
        const w = larger.length ? Math.max(LARGE, got.naturalWidth) : got.naturalWidth * 2;
        this.size = [w, (w * got.naturalHeight) / got.naturalWidth];
        this.layout();
        this.ready(true);
      }
      if (src !== image.src) return;
    }
    if (!this.size) this.ready(false, this.tr("viewer.failed"));
  }

  private ready(on: boolean, message = ""): void {
    this.img.hidden = !on;
    this.state.textContent = message;
    for (const [a, b] of this.buttons) b.disabled = !on && a !== "close";
    if (on) this.paint();
  }

  private layout(): void {
    if (!this.size) return;
    const css = getComputedStyle(this.stage);
    const w = this.stage.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    const h = this.stage.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
    const k = Math.min(1, w / this.size[0], h / this.size[1]);
    this.img.style.width = `${this.size[0] * k}px`;
    this.img.style.height = `${this.size[1] * k}px`;
  }

  private paint(animate = false): void {
    const p = this.pose;
    this.img.classList.toggle("eased", animate);
    this.img.style.transform = `translate(${p.x}px, ${p.y}px) scale(${p.zoom * (p.flipX ? -1 : 1)}, ${p.zoom * (p.flipY ? -1 : 1)}) rotate(${p.turn}deg)`;
    this.buttons.get("zoomIn")!.disabled = p.zoom >= ZOOM_MAX;
    this.buttons.get("zoomOut")!.disabled = p.zoom <= ZOOM_MIN;
    const note = isMirrored(p) ? this.tr("viewer.mirrored") : "";
    if (this.mirrored.textContent !== note) this.mirrored.textContent = note;
  }

  private set(p: Pose, animate = false): void {
    this.pose = p;
    this.paint(animate);
  }

  private act(a: Act): void {
    const p = this.pose;
    if (a === "close") this.close();
    else if (!this.size) return;
    else if (a === "zoomIn") this.set(zoomAt(p, p.zoom + ZOOM_STEP), true);
    else if (a === "zoomOut") this.set(zoomAt(p, p.zoom - ZOOM_STEP), true);
    else if (a === "left") this.set(turnBy(p, -90), true);
    else if (a === "right") this.set(turnBy(p, 90), true);
    else if (a === "flipX") this.set({ ...p, flipX: !p.flipX }, true);
    else if (a === "flipY") this.set({ ...p, flipY: !p.flipY }, true);
    else if (a === "reset") this.set(restPose(), true);
    else if (a === "open") window.open(this.img.src, "_blank", "noopener,noreferrer");
    else if (a === "download") void this.download();
    else if (a === "copy") void this.copy();
  }

  private key(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const a = ({ "+": "zoomIn", "=": "zoomIn", "-": "zoomOut", _: "zoomOut", "0": "reset" } as Record<string, Act>)[e.key];
    if (!a) return;
    e.preventDefault();
    this.act(a);
  }

  private fromMiddle(x: number, y: number): [number, number] {
    // The picture rests in the middle of the padded stage, so measure from there.
    const r = this.stage.getBoundingClientRect();
    const css = getComputedStyle(this.stage);
    const dy = (parseFloat(css.paddingTop) - parseFloat(css.paddingBottom)) / 2;
    return [x - r.left - r.width / 2, y - r.top - r.height / 2 - dy];
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault(); // also keeps Ctrl+wheel and trackpad pinches from zooming the page
    if (!this.size) return;
    const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1);
    const rate = e.ctrlKey ? 0.01 : 0.002;
    this.set(zoomAt(this.pose, this.pose.zoom * Math.exp(-Math.max(-300, Math.min(300, px)) * rate), ...this.fromMiddle(e.clientX, e.clientY)));
  }

  private down(e: PointerEvent): void {
    if (!this.size || (e.pointerType === "mouse" && e.button !== 0)) return;
    this.stage.setPointerCapture(e.pointerId);
    if (!this.pointers.size) this.moved = false;
    else this.moved = true; // a pinch is no tap
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.stage.classList.add("dragging");
  }

  private move(e: PointerEvent): void {
    const was = this.pointers.get(e.pointerId);
    if (!was) return;
    const now = { x: e.clientX, y: e.clientY };
    const other = [...this.pointers].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const dist = (a: { x: number; y: number }): number => Math.max(1, Math.hypot(a.x - other.x, a.y - other.y));
      const p = { ...this.pose, x: this.pose.x + (now.x - was.x) / 2, y: this.pose.y + (now.y - was.y) / 2 };
      this.set(zoomAt(p, p.zoom * (dist(now) / dist(was)), ...this.fromMiddle((now.x + other.x) / 2, (now.y + other.y) / 2)));
    } else {
      // A hand is never quite still: a few pixels are still a tap.
      if (!this.moved && Math.hypot(now.x - was.x, now.y - was.y) < 4) return;
      this.moved = true;
      this.set({ ...this.pose, x: this.pose.x + now.x - was.x, y: this.pose.y + now.y - was.y });
    }
    this.pointers.set(e.pointerId, now);
  }

  private up(e: PointerEvent): void {
    if (!this.pointers.delete(e.pointerId)) return;
    if (!this.pointers.size) this.stage.classList.remove("dragging");
    if (this.moved || e.type === "pointercancel") return;
    const last = this.lastTap;
    this.lastTap = { time: e.timeStamp, x: e.clientX, y: e.clientY };
    if (e.timeStamp - last.time > 300 || Math.hypot(e.clientX - last.x, e.clientY - last.y) > 36) return;
    this.lastTap.time = 0;
    if (this.pose.zoom > 1.15) this.set({ ...this.pose, zoom: 1, x: 0, y: 0 }, true);
    else this.set(zoomAt(this.pose, TAP_ZOOM, ...this.fromMiddle(e.clientX, e.clientY)), true);
  }

  private async download(): Promise<void> {
    const image = this.current!;
    const src = this.img.src;
    try {
      const res = await fetch(src);
      if (!res.ok) throw new Error(String(res.status));
      const url = URL.createObjectURL(await res.blob());
      const a = el("a", "");
      a.href = url;
      a.download = fileNameOf(image, src);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      this.say("viewer.downloadFailed");
    }
  }

  private async copy(): Promise<void> {
    const src = this.img.src;
    // The clipboard takes PNG only; white goes under see-through pictures, as on screen.
    const png = async (): Promise<Blob> => {
      const res = await fetch(src);
      if (!res.ok) throw new Error(String(res.status));
      const bmp = await createImageBitmap(await res.blob());
      const c = el("canvas", "");
      c.width = bmp.width;
      c.height = bmp.height;
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, 0);
      return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no image"))), "image/png"));
    };
    try {
      // Handing over the promise keeps the click valid in Safari while the picture loads.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png() })]);
      this.say("viewer.copied");
    } catch {
      await navigator.clipboard?.writeText(src).then(
        () => this.say("viewer.copiedLink"),
        () => this.say("viewer.copyFailed"),
      ) ?? this.say("viewer.copyFailed");
    }
  }

  private say(key: AtlasKey): void {
    this.toast.textContent = this.tr(key);
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (this.toast.textContent = ""), 2200);
  }
}
