import "./auth-ui.css";
import { logoutAndRedirect, type AuthUser } from "./client";
import { authT, readAuthLocale, type AuthTextKey } from "./labels";

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ""}${words[words.length - 1]![0] ?? ""}`.toUpperCase();
}

function avatarGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const hue = hash % 360;
  return `linear-gradient(135deg, hsl(${hue} 58% 48%), hsl(${(hue + 28) % 360} 58% 38%))`;
}

function createAvatar(user: AuthUser): HTMLSpanElement {
  const avatar = document.createElement("span");
  avatar.className = "xr-avatar";
  avatar.setAttribute("aria-hidden", "true");
  const initials = initialsOf(user.fullName || user.email);
  const gradient = avatarGradient(user.email || user.id);
  // The initials stand in for a missing picture only: beside one they would push it out of the circle.
  const showInitials = (): void => {
    avatar.textContent = initials;
    avatar.style.background = gradient;
  };
  if (!user.avatar) showInitials();
  else {
    avatar.classList.add("has-photo");
    const img = document.createElement("img");
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.src = user.avatar;
    img.addEventListener("error", () => {
      avatar.classList.remove("has-photo");
      showInitials(); // takes the place of the picture
    });
    avatar.appendChild(img);
  }
  return avatar;
}

function roleText(user: AuthUser, key: (name: AuthTextKey) => string): string {
  if (user.provider === "guest") return key("roleGuest");
  if (user.isAdmin || user.portalAccessLevel) return key("roleAdmin");
  const role = user.roles.find((value) => value.trim().length > 0);
  return role || key("roleMember");
}

function lineIcon(d: string, className?: string): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  if (className) svg.classList.add(className);
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", d);
  svg.appendChild(path);
  return svg;
}

const logoutIcon = (): SVGSVGElement => lineIcon("M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9");
const caretIcon = (): SVGSVGElement => lineIcon("M6 9l6 6 6-6", "xr-account-caret");

function renderSidebarCard(slot: HTMLElement, user: AuthUser, locale: ReturnType<typeof readAuthLocale>): void {
  const t = (name: AuthTextKey) => authT(locale, name);
  const card = document.createElement("div");
  card.className = "xr-user-card";
  card.appendChild(createAvatar(user));

  const meta = document.createElement("div");
  meta.className = "xr-user-meta";
  const name = document.createElement("b");
  name.className = "xr-user-name";
  name.textContent = user.fullName;
  name.title = user.fullName;
  const email = document.createElement("span");
  email.className = "xr-user-email";
  email.textContent = user.email;
  email.title = user.email;
  const role = document.createElement("span");
  role.className = "xr-user-role";
  role.textContent = roleText(user, t);
  meta.append(name, email, role);
  card.appendChild(meta);

  const logout = document.createElement("button");
  logout.type = "button";
  logout.className = "xr-user-logout";
  logout.title = t("logout");
  logout.setAttribute("aria-label", t("logout"));
  logout.appendChild(logoutIcon());
  logout.addEventListener("click", () => {
    logout.disabled = true;
    logout.title = t("loggingOut");
    void logoutAndRedirect();
  });
  card.appendChild(logout);
  slot.replaceChildren(card);
}

function renderHeaderMenu(slot: HTMLElement, user: AuthUser, locale: ReturnType<typeof readAuthLocale>): void {
  const t = (name: AuthTextKey) => authT(locale, name);
  const root = document.createElement("div");
  root.className = "xr-account";

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "xr-account-btn";
  trigger.setAttribute("aria-haspopup", "menu");
  trigger.setAttribute("aria-expanded", "false");
  trigger.title = `${user.fullName} · ${user.email}`;
  trigger.appendChild(createAvatar(user));

  const text = document.createElement("span");
  text.className = "xr-account-text";
  const name = document.createElement("span");
  name.className = "xr-account-name";
  name.textContent = user.fullName;
  const role = document.createElement("span");
  role.className = "xr-account-role";
  role.textContent = roleText(user, t);
  text.append(name, role);
  trigger.append(text, caretIcon());

  const menu = document.createElement("div");
  menu.className = "xr-account-menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;

  const head = document.createElement("div");
  head.className = "xr-account-head";
  head.appendChild(createAvatar(user));
  const idBox = document.createElement("div");
  idBox.className = "xr-account-id";
  const headName = document.createElement("b");
  headName.textContent = user.fullName;
  const headEmail = document.createElement("span");
  headEmail.textContent = user.email;
  idBox.append(headName, headEmail);
  head.appendChild(idBox);
  menu.appendChild(head);

  const logout = document.createElement("button");
  logout.type = "button";
  logout.className = "xr-account-item danger";
  logout.setAttribute("role", "menuitem");
  logout.appendChild(logoutIcon());
  const logoutLabel = document.createElement("span");
  logoutLabel.dataset.authLogoutLabel = "";
  logoutLabel.textContent = t("logout");
  logout.appendChild(logoutLabel);
  logout.addEventListener("click", () => {
    logoutLabel.textContent = t("loggingOut");
    logout.disabled = true;
    void logoutAndRedirect();
  });

  const close = () => {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  };
  // The picture may stand anywhere in a narrow header: slide the menu back in from the window's edge.
  const keepInWindow = () => {
    const margin = 12;
    const left = root.getBoundingClientRect().left + menu.offsetLeft;
    const most = document.documentElement.clientWidth - margin - menu.offsetWidth;
    const shift = Math.max(margin, Math.min(left, most)) - left;
    menu.style.translate = shift ? `${shift}px 0` : "";
  };
  const leave = () => {
    close();
    trigger.focus();
  };

  const group = document.createElement("div");
  group.className = "xr-account-group";
  group.setAttribute("role", "none");
  group.appendChild(logout);
  menu.appendChild(group);

  trigger.addEventListener("click", (event) => {
    event.stopPropagation();
    const willOpen = menu.hidden;
    menu.hidden = !willOpen;
    trigger.setAttribute("aria-expanded", String(willOpen));
    if (willOpen) keepInWindow();
  });
  menu.addEventListener("click", (event) => event.stopPropagation());
  document.addEventListener("click", () => close());
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !menu.hidden) leave();
  });

  root.append(trigger, menu);
  slot.replaceChildren(root);
}

/** Insert the signed-in user card / account menu into the page header slot. */
export function mountAuthUserSlot(user: AuthUser): void {
  const slot = document.querySelector<HTMLElement>("#authUserSlot");
  if (!slot) return;
  const locale = readAuthLocale();
  const variant = slot.dataset.authVariant === "sidebar" ? "sidebar" : "header";
  if (variant === "sidebar") renderSidebarCard(slot, user, locale);
  else renderHeaderMenu(slot, user, locale);
}
