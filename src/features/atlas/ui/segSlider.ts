/**
 * Smooth macOS-style sliding thumb for segmented tab controls (.home-tabs, .full-seg, .layout-btns).
 * Uses a FLIP-style memory map so the white indicator pill glides smoothly from the previous tab to
 * the newly active tab even when the parent view re-renders its DOM from scratch.
 */

interface RectPos {
  x: number;
  y: number;
  w: number;
  h: number;
}

const memory = new Map<string, RectPos>();

function applyRect(pill: HTMLElement, r: RectPos): void {
  pill.style.transform = `translate(${r.x}px, ${r.y}px)`;
  pill.style.width = `${r.w}px`;
  pill.style.height = `${r.h}px`;
}

/** Position (and smoothly glide) the active thumb pill inside a segmented control container. */
export function syncSegPill(container: HTMLElement, key: string): void {
  container.classList.add("seg-slide");
  const active = container.querySelector<HTMLElement>("button.on");
  let pill = container.querySelector<HTMLElement>(":scope > .seg-pill");
  if (!active) {
    pill?.remove();
    container.classList.remove("has-pill");
    return;
  }
  if (!pill) {
    pill = document.createElement("span");
    pill.className = "seg-pill";
    pill.setAttribute("aria-hidden", "true");
    container.prepend(pill);
  }

  let settled = false;
  let lastContainerWidth = 0;

  const measure = (): void => {
    if (!container.isConnected) return;
    const w = active.offsetWidth;
    const h = active.offsetHeight;
    if (w <= 0 || h <= 0) return;

    const target: RectPos = { x: active.offsetLeft, y: active.offsetTop, w, h };
    const prev = memory.get(key);
    memory.set(key, target);
    lastContainerWidth = container.clientWidth;
    container.classList.add("has-pill");

    const moved = Boolean(
      prev &&
        (Math.abs(prev.x - target.x) > 0.5 ||
          Math.abs(prev.y - target.y) > 0.5 ||
          Math.abs(prev.w - target.w) > 0.5 ||
          Math.abs(prev.h - target.h) > 0.5),
    );
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prev && moved && !reduced) {
      pill!.classList.add("instant");
      applyRect(pill!, prev);
      void pill!.offsetWidth; // commit starting geometry before gliding
      requestAnimationFrame(() => {
        if (!pill!.isConnected) return;
        pill!.classList.remove("instant");
        applyRect(pill!, target);
        settled = true;
      });
    } else {
      pill!.classList.add("instant");
      applyRect(pill!, target);
      void pill!.offsetWidth;
      pill!.classList.remove("instant");
      settled = true;
    }
  };

  if (active.offsetWidth > 0) {
    measure();
  } else {
    const prev = memory.get(key);
    if (prev) {
      container.classList.add("has-pill");
      pill.classList.add("instant");
      applyRect(pill, prev);
    }
    requestAnimationFrame(measure);
  }

  if (typeof ResizeObserver !== "undefined" && !container.dataset.segObserved) {
    container.dataset.segObserved = "1";
    const ro = new ResizeObserver(() => {
      if (!container.isConnected) {
        ro.disconnect();
        return;
      }
      if (!settled || container.clientWidth === lastContainerWidth) return;
      lastContainerWidth = container.clientWidth;
      const cur = container.querySelector<HTMLElement>("button.on");
      const curPill = container.querySelector<HTMLElement>(":scope > .seg-pill");
      if (!cur || !curPill || cur.offsetWidth <= 0) return;
      const r: RectPos = { x: cur.offsetLeft, y: cur.offsetTop, w: cur.offsetWidth, h: cur.offsetHeight };
      memory.set(key, r);
      curPill.classList.add("instant");
      applyRect(curPill, r);
      void curPill.offsetWidth;
      curPill.classList.remove("instant");
    });
    ro.observe(container);
  }
}
