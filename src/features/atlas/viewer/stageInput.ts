/** Mouse, touch and pen on the 3D view. */

import { $, noMenu } from "../app/dom";
import { state, tr } from "../app/state";
import { board } from "../board/board";
import { frameInBody } from "../board/inBody";
import { noteOpen, placeMark, selectedMark, selectMark } from "../practice/marks";
import { presenting } from "../practice/controller";
import { connecting, framing, panning, placing, setTool } from "../practice/tools";
import { stageMenu } from "../practice/workspace";
import { handleCommentCanvasClick, isCommentPinning } from "../ui/comments";
import { bothNames } from "../ui/names";
import { quizPick } from "../ui/quiz";
import {
  clearCloneSelection,
  cloneAt,
  cloneAtScreen,
  commitClones,
  inspectClone,
  selectClone,
  setHoverClone,
  setStagePointer,
} from "./clones";
import { drawFrame, dropInFrame, focusFrame, frameAtScreen, movePicked, moveFrameBy, selectFrame, setDropFrame, setHoverFrame, showBand } from "./frames";
import { findStageFlowSource, isStageFlowDragging, startStageFlowDrag } from "./stageFlows";
import { clearSelection, select, unmark, visibleBox } from "./selection";
import { openSplit, splitBack, splitReady } from "./splitMode";
import { picked, stageClones } from "./stagePage";
import { updateSlideRange } from "./stageNav";

/** A frame drawn without its tool is at least this large either way, in pixels: less was a click. */
const LEAST_FRAME = 12;
/** How far a drag goes astray before it turns the body both ways. */
const LEAVE_AXIS = 36;
/** Two arrows going round: a drag from here turns what is under the pointer. */
const TURN = '<path d="M20 11a8.2 8.2 0 0 0-14.6-3.6M4 13a8.2 8.2 0 0 0 14.6 3.6"/><path d="M5 3.4v4.2h4.2M19 20.6v-4.2h-4.2"/>';
const TURN_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#fff" stroke-width="4.4">${TURN}</g><g stroke="#1e1e1e" stroke-width="1.9">${TURN}</g></svg>`,
)}") 12 12, grab`;

export function bindStage(): void {
  const canvas = $<HTMLCanvasElement>("#viewport");
  const pointers = new Map<number, { x: number; y: number }>();
  // Left drag on the body: turns it where it stands, sideways all the way round.
  // Left drag on empty space (or middle drag, Ctrl+drag, or Hand tool): pans freely in any direction.
  // Right drag or Shift+drag: turns it too; from empty space, in an open file, it draws a frame at once.
  // On a card: left drag anywhere on it moves it (into or out of a frame). It is never turned, only made larger or
  // smaller by its corners and edges.
  // On a frame: left drag moves it with its cards. With the frame tool: left drag draws one.
  let drag: {
    x: number;
    y: number;
    btn: number;
    tilt: boolean;
    moved: boolean;
    axis: "h" | "v" | "both" | null;
    /** Gone since the start, either way: a sideways spin only starts to tilt once it is meant to. */
    sum: { x: number; y: number };
    pan: boolean;
    /** What the body turns about: its own middle, as high up as it was taken hold of. */
    about: [number, number, number] | null;
    layer: number;
    cloneId: string | null;
    frameId: string | null;
    /** Where a new frame is being drawn from. */
    draw: { x: number; y: number } | null;
  } | null = null;
  let pinch: { dist: number; mx: number; my: number } | null = null;
  let hoverTimer = 0;
  let hoverAt = { x: 0, y: 0 };
  let splitTimer = 0;
  let lastTap = { t: 0, x: 0, y: 0 };

  const bodyMiddle = (clientY: number): [number, number, number] | null => {
    const b = visibleBox();
    if (!b) return null;
    const mid: [number, number, number] = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
    const p = state.renderer.project(mid);
    if (!p) return mid;
    const up = p[1] - (clientY - canvas.getBoundingClientRect().top);
    mid[1] = Math.max(b[1], Math.min(b[4], mid[1] + (up * state.renderer.worldPerPixel(mid)) / Math.max(0.3, Math.cos(state.renderer.camera.pitch))));
    return mid;
  };

  const pinchState = (): { dist: number; mx: number; my: number } => {
    const [a, b] = [...pointers.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  };

  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointerdown", (e) => {
    canvas.focus({ preventScroll: true });
    if (e.button === 0 && connecting() && !presenting && !state.split.open && state.mode === "explore" && !board.inBody) {
      const src = findStageFlowSource(e.clientX, e.clientY);
      if (src) {
        startStageFlowDrag(e, { kind: "new", fromId: src.id, fromPort: src.port, fromTool: true });
        return;
      }
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    clearTimeout(splitTimer);
    $("#hoverTip").hidden = true;
    if (pointers.size === 2) {
      pinch = pinchState();
      state.split.drop();
      if (drag) {
        drag.moved = true; // a second finger cancels the tap
        drag.draw = null;
        showBand(null);
      }
      return;
    }
    // With the layers laid out: a drag on one takes it along, one beside them (or with the middle button) moves over
    // them, and one with the right button or Shift turns them. A layer looked at on its own turns with any drag on it.
    const plain = state.split.open && e.button === 0 && !e.shiftKey && !panning();
    const hit = state.atlas ? state.renderer.pickHit(e.clientX, e.clientY) : null;
    const bodyHit = hit ?? (state.atlas && state.renderer.xray ? state.renderer.pickHit(e.clientX, e.clientY, true) : null);
    const under = plain && hit?.kind === "body" ? hit.mesh : -1;
    const s = canvas.getBoundingClientRect();
    const layer = plain && state.split.active < 0 ? state.split.layerUnder(under, e.clientX - s.left, e.clientY - s.top) : -1;
    const allowClone = !state.split.open && state.mode === "explore" && !board.inBody && !panning(); // with a note or label in hand too: only a click puts it down
    const clone = allowClone ? (hit?.kind === "extra" ? cloneAt(hit.index) : cloneAtScreen(e.clientX, e.clientY)) : null;
    const cloneId = clone && (e.button === 0 || e.button === 2) ? clone.id : null;
    const frame = allowClone && !clone ? frameAtScreen(e.clientX, e.clientY) : null;
    const straight = state.file !== null && !presenting && !bodyHit && !clone && !frame && (e.button === 2 || (e.button === 0 && e.shiftKey));
    const draw = allowClone && ((framing() && e.button === 0) || straight) ? { x: e.clientX, y: e.clientY } : null;
    const frameId = frame && !presenting && e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey ? frame.id : null;
    const emptyPan = !state.split.open && e.button === 0 && !e.shiftKey && (!bodyHit || frame !== null) && !clone;
    const pan =
      !cloneId &&
      !frameId &&
      (e.button === 1 ||
        (e.button === 0 && (panning() || e.ctrlKey || e.metaKey || emptyPan)) ||
        (plain && (state.split.active < 0 || under < 0)));
    if (e.button === 1) e.preventDefault(); // no autoscroll
    drag = {
      x: e.clientX,
      y: e.clientY,
      btn: e.button,
      tilt: e.button !== 0 || e.shiftKey || state.split.open,
      moved: false,
      axis: null,
      sum: { x: 0, y: 0 },
      pan,
      about: bodyHit?.kind === "body" && !state.split.open ? bodyMiddle(e.clientY) : null,
      layer,
      cloneId,
      frameId,
      draw,
    };
    updateSlideRange();
  });
  canvas.addEventListener("pointermove", (e) => {
    setStagePointer({ x: e.clientX, y: e.clientY });
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const s = pinchState();
      if (state.split.open) {
        const r = canvas.getBoundingClientRect();
        state.split.moveBy(s.mx - pinch.mx, s.my - pinch.my);
        if (s.dist > 0 && pinch.dist > 0) state.split.zoomAt(pinch.dist / s.dist, s.mx - r.left, s.my - r.top);
        pinch = s;
        return;
      }
      state.renderer.pan(s.mx - pinch.mx, s.my - pinch.my); // two fingers: pan freely in any direction and pinch to zoom toward fingers
      if (s.dist > 0 && pinch.dist > 0) state.renderer.zoomAt(pinch.dist / s.dist, s.mx, s.my);
      pinch = s;
      return;
    }
    if (drag) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < (e.pointerType === "touch" ? 8 : 3)) return;
      if (!drag.moved && drag.layer >= 0 && !state.split.grab(drag.layer)) drag.layer = -1;
      if (!drag.moved && !drag.draw) {
        // One of several that are picked takes the others along.
        if (drag.cloneId && !picked.clones.has(drag.cloneId)) selectClone(drag.cloneId);
        else if (drag.frameId) selectFrame(drag.frameId);
      }
      if (!drag.moved) canvas.style.cursor = drag.draw ? "crosshair" : drag.about && !drag.pan && !drag.cloneId && !drag.frameId && !drag.draw ? TURN_CURSOR : "";
      drag.moved = true;
      canvas.classList.add("dragging");
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.draw) showBand(drag.draw, { x: e.clientX, y: e.clientY });
      else if (drag.cloneId) {
        if (drag.btn !== 0) return; // the right button only opens the menu
        movePicked(dx, dy);
        setDropFrame(frameAtScreen(e.clientX, e.clientY)?.id ?? null);
      } else if (drag.frameId) moveFrameBy(drag.frameId, dx, dy);
      else if (drag.layer >= 0) state.split.carry(dx, dy);
      else if (drag.pan && state.split.open) state.split.moveBy(dx, dy);
      else if (drag.pan) state.renderer.pan(dx, dy);
      else if (drag.tilt) state.renderer.tilt(dx, dy, drag.about);
      else {
        // Keep to the axis the gesture starts along, so a sideways spin doesn't drift up or down, until it clearly leaves it.
        if (!drag.axis) {
          const ax = Math.abs(dx);
          const ay = Math.abs(dy);
          drag.axis = ax > ay * 1.6 ? "h" : ay > ax * 1.6 ? "v" : "both";
        }
        drag.sum.x += dx;
        drag.sum.y += dy;
        if ((drag.axis === "h" && Math.abs(drag.sum.y) > LEAVE_AXIS) || (drag.axis === "v" && Math.abs(drag.sum.x) > LEAVE_AXIS)) drag.axis = "both";
        state.renderer.tilt(drag.axis === "v" ? 0 : dx, drag.axis === "h" ? 0 : dy, drag.about);
      }
      return;
    }
    if ((state.mode !== "explore" && state.mode !== "catalog") || !state.atlas || e.pointerType === "touch") return; // hovering would give quiz answers away, and cover a film
    clearTimeout(splitTimer);
    hoverAt = { x: e.clientX, y: e.clientY };
    // With the layers apart they follow the pointer as it moves; otherwise names wait until it rests.
    if (state.split.open && hoverTimer) return;
    clearTimeout(hoverTimer);
    const heavy = state.atlas.index.counts.triangles > 4e6;
    hoverTimer = window.setTimeout(
      () => {
        hoverTimer = 0;
        if (!state.atlas || drag || isStageFlowDragging()) return;
        const { x, y } = hoverAt;
        if (framing()) {
          setHoverClone(null);
          setHoverFrame(null);
          canvas.style.cursor = "";
          $("#hoverTip").hidden = true;
          return;
        }
        const hit = state.renderer.pickHit(x, y);
        const i = hit?.kind === "body" ? hit.mesh : -1;
        const tip = $("#hoverTip");
        const r = canvas.getBoundingClientRect();
        if (state.split.open) state.split.over(i, x - r.left, y - r.top);
        const underEl = document.elementFromPoint(x, y) as HTMLElement | null;
        const portNode = underEl?.closest<HTMLElement>("[data-stage-port-node]")?.dataset.stagePortNode ?? null;
        const hoverClone =
          !state.split.open && state.mode === "explore" && !board.inBody
            ? (portNode ? stageClones().find((c) => c.id === portNode) ?? null : null) ??
              (hit?.kind === "extra" ? cloneAt(hit.index) : cloneAtScreen(x, y))
            : null;
        setHoverClone(hoverClone?.id ?? null);
        if (hoverClone) {
          setHoverFrame(null);
          const ci = state.atlas.findById(hoverClone.concept);
          canvas.style.cursor = placing() || panning() || connecting() ? "" : "move";
          if (ci >= 0) {
            tip.textContent = `${bothNames(ci)} (${tr("clone.badge")})`;
            tip.style.left = `${x - r.left}px`;
            tip.style.top = `${y - r.top}px`;
            tip.hidden = false;
          } else tip.hidden = true;
          return;
        }
        const hoverFr = !state.split.open && state.mode === "explore" && !board.inBody && !placing() ? frameAtScreen(x, y) : null;
        const frameIdHover = portNode && !hoverClone ? portNode : hoverFr?.id ?? null;
        setHoverFrame(frameIdHover);
        const onFrame = frameIdHover !== null;
        const onBodyHover = i >= 0 || (!onFrame && state.renderer.xray && state.renderer.pickHit(x, y, true)?.kind === "body");
        canvas.style.cursor = placing() || panning() || connecting() ? "" : onFrame ? "default" : onBodyHover ? TURN_CURSOR : "";
        if (i < 0 || onFrame) {
          tip.hidden = true;
          return;
        }
        // Resting the pointer on an isolated structure takes it apart, until it is put back by hand.
        if (splitReady() && !placing() && !panning()) splitTimer = window.setTimeout(() => splitReady() && !drag && openSplit(state.isolated), 260);
        const ci = state.atlas.conceptOf(i);
        tip.textContent = (state.mode === "catalog" && state.catalog.elementName(state.atlas.elements[i].k)) || bothNames(ci);
        tip.style.left = `${x - r.left}px`;
        tip.style.top = `${y - r.top}px`;
        tip.hidden = false;
      },
      state.split.open ? (heavy ? 60 : 24) : heavy ? 220 : 80,
    );
  });
  canvas.addEventListener("pointerleave", () => {
    setStagePointer(null);
    clearTimeout(hoverTimer);
    hoverTimer = 0;
    clearTimeout(splitTimer);
    state.split.setHover(-1);
    setHoverClone(null);
    setHoverFrame(null);
    canvas.style.cursor = "";
    $("#hoverTip").hidden = true;
  });
  const end = (e: PointerEvent): void => {
    pointers.delete(e.pointerId);
    state.split.drop();
    if (pointers.size < 2) pinch = null;
    canvas.classList.remove("dragging");
    if (pointers.size > 0) return;
    if (drag?.draw) {
      const from = drag.draw;
      const withTool = framing() && drag.btn === 0;
      const large = Math.min(Math.abs(e.clientX - from.x), Math.abs(e.clientY - from.y)) >= LEAST_FRAME;
      showBand(null);
      if (e.type !== "pointerup" || withTool || large) {
        if (e.type === "pointerup") {
          drawFrame(from, { x: e.clientX, y: e.clientY });
          if (withTool) setTool("select");
          if (drag.btn === 2) noMenu();
        }
        drag = null;
        return;
      }
      // Hardly a drag: the click it was meant to be.
      drag.draw = null;
      drag.moved = false;
    }
    if ((drag?.cloneId || drag?.frameId) && drag.moved) {
      if (drag.cloneId && drag.btn === 0) dropInFrame(stageClones().filter((c) => picked.clones.has(c.id)), e.clientX, e.clientY);
      commitClones();
      drag = null;
      return;
    }
    if (drag && !drag.moved && drag.btn === 2 && e.type === "pointerup" && state.atlas) {
      const hit = state.renderer.pickHit(e.clientX, e.clientY);
      const cardClone = !state.split.open && hit?.kind !== "extra" ? cloneAtScreen(e.clientX, e.clientY) : null;
      const frame = !state.split.open && !cardClone && hit?.kind !== "extra" && !board.inBody ? frameAtScreen(e.clientX, e.clientY) : null;
      stageMenu(cardClone ? { kind: "clone", id: cardClone.id } : frame ? { kind: "frame", id: frame.id } : hit, { x: e.clientX, y: e.clientY });
    }
    const put = placing();
    if (put && state.mode === "explore") {
      if (drag && !drag.moved && drag.btn === 0 && e.type === "pointerup") placeMark(put, state.renderer.pick(e.clientX, e.clientY), e.clientX, e.clientY);
      drag = null;
      return;
    }
    if (drag && !drag.moved && drag.btn === 0 && panning()) {
      drag = null;
      return;
    }
    if (drag && !drag.moved && (noteOpen() || selectedMark())) selectMark(null); // a click beside a note puts it away
    if (drag && !drag.moved && drag.btn === 0 && state.atlas && e.type === "pointerup") {
      const hit = state.renderer.pickHit(e.clientX, e.clientY);
      const i = hit?.kind === "body" ? hit.mesh : -1;
      if (isCommentPinning() && handleCommentCanvasClick(i, e.clientX, e.clientY)) {
        drag = null;
        return;
      }
      const now = performance.now();
      const dbl = e.pointerType === "touch" && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30;
      lastTap = { t: now, x: e.clientX, y: e.clientY };
      if (board.inBody) {
        if (dbl) frameInBody();
      } else if (state.mode === "film") {
        /* the film decides what is lit; turning the body is still free */
      } else if (state.mode === "quiz") quizPick(i);
      else if (state.mode === "catalog") {
        if (i >= 0) state.catalog.pickElement(state.atlas.elements[i].k);
      } else if (state.split.open) {
        // In card mode, clicking a layer opens the interactive 3D detail popup; in stack mode, opens full layer view.
        const s = canvas.getBoundingClientRect();
        const layer = state.split.active < 0 ? state.split.layerUnder(i, e.clientX - s.left, e.clientY - s.top) : -1;
        if (layer >= 0) {
          if (state.split.cardsMode) state.split.inspectLayer(layer);
          else state.split.show(layer);
        } else if (state.split.active >= 0 && i >= 0) select(state.atlas.conceptOf(i));
        else splitBack();
      } else if (hit?.kind === "extra" || cloneAtScreen(e.clientX, e.clientY)) {
        const clone = hit?.kind === "extra" ? cloneAt(hit.index) : cloneAtScreen(e.clientX, e.clientY);
        if (clone) {
          selectClone(clone.id, e.shiftKey || e.ctrlKey || e.metaKey);
          if (dbl) inspectClone(clone.id);
        }
      } else if (drag.frameId) {
        selectFrame(drag.frameId);
        if (dbl) focusFrame(drag.frameId);
      } else if (e.pointerType === "touch" && i >= 0 && splitReady()) openSplit(state.isolated);
      else if (dbl) {
        if (i >= 0) select(state.atlas.conceptOf(i), { focus: true });
        else state.renderer.frame(visibleBox(), true, true);
      } else if (i < 0) {
        clearCloneSelection();
        // While isolated the structure stays, with its panel: only the mark on a part of it goes.
        if (state.isolateSnap) unmark();
        else clearSelection();
      } else select(state.atlas.conceptOf(i));
    }
    drag = null;
  };
  // Escape gives up the frame being drawn, and does nothing else.
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !drag?.draw) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    showBand(null);
    drag = null;
    canvas.classList.remove("dragging");
    canvas.style.cursor = "";
    if (framing()) setTool("select");
  }, true);
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("dblclick", (e) => {
    if (state.mode !== "explore" || !state.atlas || state.split.open || panning() || placing()) return;
    if (board.inBody) {
      frameInBody();
      return;
    }
    const hit = state.renderer.pickHit(e.clientX, e.clientY);
    const clone = hit?.kind === "extra" ? cloneAt(hit.index) : cloneAtScreen(e.clientX, e.clientY);
    if (clone) {
      inspectClone(clone.id);
      return;
    }
    const frame = frameAtScreen(e.clientX, e.clientY);
    if (frame) {
      focusFrame(frame.id);
      return;
    }
    const i = hit?.kind === "body" ? hit.mesh : -1;
    if (i >= 0) select(state.atlas.conceptOf(i), { focus: true });
    else state.renderer.frame(visibleBox(), true, true);
  });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = Math.exp(e.deltaY * 0.0012);
      if (!state.split.open) state.renderer.zoomAt(factor, e.clientX, e.clientY);
      else if (!e.ctrlKey && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
        // Shift and the wheel, or a sideways swipe: from layer to layer.
        state.split.scrollBy((e.deltaX || e.deltaY) * (e.deltaMode === 1 ? 30 : 1));
      } else {
        const r = canvas.getBoundingClientRect();
        state.split.zoomAt(factor, e.clientX - r.left, e.clientY - r.top);
      }
    },
    { passive: false },
  );
}
