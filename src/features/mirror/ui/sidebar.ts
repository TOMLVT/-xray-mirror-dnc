/** Slide-in sidebar and viewport height on mobile. */

import { mobileQuery, sidebarBackdrop, sidebarClose, sidebarEl, sidebarToggle } from "../app/dom";

let sidebarOpen = false;

/** Expose the real visible viewport height so 100dvh-like layouts also work with mobile browser bars. */
function syncAppHeight(): void {
  const height = window.visualViewport?.height ?? window.innerHeight;
  if (height > 0) document.documentElement.style.setProperty("--app-h", `${Math.round(height)}px`);
}

function setSidebarOpen(open: boolean, restoreFocus = false): void {
  const mobile = mobileQuery.matches;
  const next = mobile && open;
  const changed = next !== sidebarOpen;
  sidebarOpen = next;
  document.body.classList.toggle("sidebar-open", next);
  sidebarToggle.setAttribute("aria-expanded", String(next));
  sidebarBackdrop.setAttribute("aria-hidden", String(!next));
  if (!mobile) {
    sidebarEl.removeAttribute("inert");
    return;
  }
  if (next) {
    sidebarEl.removeAttribute("inert");
    if (changed) {
      requestAnimationFrame(() => {
        if (sidebarOpen) sidebarClose.focus({ preventScroll: true });
      });
    }
  } else {
    sidebarEl.setAttribute("inert", "");
    if (restoreFocus) sidebarToggle.focus({ preventScroll: true });
  }
}

export function bindSidebar(): void {
  sidebarToggle.addEventListener("click", () => {
    setSidebarOpen(!sidebarOpen);
  });
  sidebarClose.addEventListener("click", () => {
    setSidebarOpen(false, true);
  });
  sidebarBackdrop.addEventListener("click", () => {
    setSidebarOpen(false, true);
  });
  document.addEventListener("keydown", (event) => {
    if (!sidebarOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setSidebarOpen(false, true);
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      sidebarEl.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => !el.hidden && el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !sidebarEl.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !sidebarEl.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  });
  const onLayoutChange = () => {
    syncAppHeight();
    setSidebarOpen(sidebarOpen);
  };
  if (typeof mobileQuery.addEventListener === "function") mobileQuery.addEventListener("change", onLayoutChange);
  else mobileQuery.addListener(onLayoutChange);
  window.addEventListener("resize", onLayoutChange);
  window.addEventListener("orientationchange", () => window.setTimeout(onLayoutChange, 120));
  window.visualViewport?.addEventListener("resize", syncAppHeight);
  syncAppHeight();
  setSidebarOpen(false);
}
