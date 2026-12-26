// Anatomy Atlas 3D: entry point. Behaviour follows Open Anatomy Atlas (MIT,
// Cognition Lab SNU Chennai) and adds what X-Ray Mirror needs: Vietnamese /
// English UI, light and dark themes, a compact offline atlas, a radiograph
// film look, AI explanations, deep links and touch gestures.
//
// app/ holds the page's state and life cycle, ui/ the panels, viewer/ the 3D view.

// Later style sheets override earlier ones: keep this order.
import { markAuthReady, registerBeforeLogout, requireAuth } from "@/features/auth/client";
import { mountAuthUserSlot } from "@/features/auth/ui";
import "./atlas.css";
import "./film/film.css";
import "./catalog/catalog.css";
import "./split/split.css";
import "./imageViewer/imageViewer.css";
import "./practice/practice.css";
import "./board/board.css";
import "./ui/comments.css";
import "./ui/commentFiles.css";
import { hashParams, writeHash } from "./app/address";
import { bindUI } from "./app/bindings";
import { $, $$ } from "./app/dom";
import { applyI18n } from "./app/language";
import { loadSource, pickSource, showLoading } from "./app/loading";
import { setMode } from "./app/modes";
import { bindSession, saveSession, touchSession } from "./app/sessionStore";
import { isNarrow, state, tr } from "./app/state";
import { ARRANGE_KEY, INSP_MINI_KEY, LAYER_LIST_KEY, MINI_KEY, PAGE_KEY, store, tabStore } from "./app/storage";
import { CatalogView } from "./catalog/view";
import { sourceById } from "./data/loader";
import { FilmPlayer } from "./film/player";
import { ImageViewer } from "./imageViewer/imageViewer";
import { type Arrangement, SplitView } from "./split/view";
import { changedOutside, pendingFromAddress, resumeSidePage } from "./practice/controller";
import { openHomeSection } from "./practice/home";
import { placeMarks } from "./practice/marks";
import { practiceStore } from "./practice/store";
import { toast } from "./ui/toast";
import { applyTheme, currentTheme, darkQuery, resolveTheme, themePref } from "./ui/appearance";
import { bindCommentsUI, positionCommentPins, setCommentsOpen, setCommentsUser } from "./ui/comments";
import { positionPin, updateActions } from "./ui/inspector";
import { applyVisibility } from "./ui/layers";
import { nameOf } from "./ui/names";
import { bindInfoTabUI, detailPanels } from "./ui/structureInfo";
import { addOrgan, board, layScene, syncBoard } from "./board/board";
import { bindBoard } from "./board/input";
import { bindPaneResizer, PANES } from "./ui/panes";
import { quiz } from "./ui/quiz";
import { closeDrawers, nameSidePage, nameSideToggle, openDrawer, setInspMini, setSideMini, showTab, sideItem, sideTab } from "./ui/sidebar";
import { showCatalogModel } from "./viewer/catalogMode";
import { syncCloneCards, syncClones } from "./viewer/clones";
import { syncOrientation } from "./viewer/orientationMarks";
import { AtlasRenderer } from "./viewer/renderer";
import { paintMark, select, visibleBox } from "./viewer/selection";
import { renderSplitCard, toggleSplit, updateSplitHint } from "./viewer/splitMode";
import { bindStage } from "./viewer/stageInput";
import { bindStageNav, syncStageNav } from "./viewer/stageNav";
import { loadView, setFilm, setXray, updateModeSwitches } from "./viewer/viewStyle";
import { syncZoom } from "./viewer/zoom";

/** Show a structure on the page that is open: on the model, or put down on a board. */
function reveal(ci: number): void {
  if (board.on || board.inBody) addOrgan(state.atlas!.concepts[ci].id);
  else select(ci, { focus: true });
}

function boot(): void {
  applyI18n();
  try {
    state.renderer = new AtlasRenderer($<HTMLCanvasElement>("#viewport"));
  } catch {
    showLoading(tr("stage.noGl"), null);
    return;
  }
  state.split = new SplitView(
    {
      renderer: state.renderer,
      body: () => (state.atlas && state.loaded ? { atlas: state.atlas, geometry: state.loaded.geometry } : null),
      locale: () => state.locale,
      nameOf,
      selection: () => state.selection,
      select: (ci) => select(ci),
      toggle: toggleSplit,
      elsewhere: (source, id) => {
        const s = sourceById(source);
        if (!s) return;
        history.replaceState(null, "", `#atlas=${source}&s=${id}&layers=all`);
        void loadSource(s);
      },
      refreshVisibility: applyVisibility,
      arrangement: () => (store.get(ARRANGE_KEY) === "grid" ? "grid" : "stack"),
      setArrangement: (a: Arrangement) => store.set(ARRANGE_KEY, a),
      listOpen: () => store.get(LAYER_LIST_KEY) !== "shut",
      setListOpen: (open: boolean) => store.set(LAYER_LIST_KEY, open ? "open" : "shut"),
      changed: () => {
        if (!state.split.open) {
          state.renderer.xray = quiz.userXray;
          updateModeSwitches();
        }
        paintMark();
        if (state.mode === "explore" && state.selection >= 0) {
          renderSplitCard();
          updateActions();
        }
        updateSplitHint();
        writeHash();
        touchSession();
      },
      panels: detailPanels,
      commentOn: (subject) => setCommentsOpen(true, subject),
    },
    $("#stage"),
    $("#splitCard"),
  );
  state.renderer.middle = () => {
    const b = state.split.open ? null : visibleBox();
    return b && [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
  };
  state.renderer.beforeDraw = () => {
    state.split.beforeDraw();
    layScene();
    syncClones();
  };
  applyTheme(resolveTheme(themePref));
  darkQuery.addEventListener("change", () => {
    if (themePref === "auto") applyTheme(resolveTheme("auto"));
  });
  state.renderer.onFrame = () => {
    syncBoard();
    positionPin();
    syncOrientation();
    syncStageNav();
    syncZoom();
    syncCloneCards();
    placeMarks();
    positionCommentPins();
    if (state.mode === "film") state.films.overlay();
    state.split.draw();
    touchSession(); // whatever changes the picture is part of the view
  };
  state.films = new FilmPlayer(
    {
      renderer: state.renderer,
      body: () => (state.atlas && state.loaded ? { atlas: state.atlas, geometry: state.loaded.geometry } : null),
      locale: () => state.locale,
      explore: (ci) => {
        setMode("explore");
        reveal(ci);
      },
      showLayers: () => {
        applyVisibility();
        applyTheme(currentTheme());
      },
      leave: () => setMode("explore"),
      changed: () => {
        writeHash();
        nameSidePage(); // films watched to the end are marked in the list
      },
      store,
    },
    $("#stage"),
    $("#film"),
  );
  state.catalog = new CatalogView(
    {
      locale: () => state.locale,
      show: showCatalogModel,
      inAtlas: (fma) => (state.atlas?.findById(`FMA${fma}`) ?? -1) >= 0,
      explore: (fma) => {
        const ci = state.atlas?.findById(`FMA${fma}`) ?? -1;
        setMode("explore");
        if (ci >= 0) reveal(ci);
      },
      exploreKey: () => (board.data ? "board.put" : "bp.explore"),
      zoom: (img) => (state.viewer ??= new ImageViewer(tr)).open(img),
      changed: () => {
        if (state.mode !== "catalog") return;
        $("#app").dataset.catalog = $("#catalogStage").classList.contains("bp-over3d") ? "model" : "list";
        writeHash();
      },
      narrow: isNarrow,
      drawer: (side) => (side ? openDrawer(side) : closeDrawers()),
      store,
    },
    $("#catalogPane"),
    $("#catalogStage"),
    $("#catalogDetail"),
  );
  bindStageNav();
  for (const p of PANES) bindPaneResizer(p);
  bindStage();
  bindBoard();
  bindUI();
  bindCommentsUI();
  bindInfoTabUI();
  const page = tabStore.get(PAGE_KEY) ?? "";
  showTab(sideItem(page) && page !== "practice" && page !== "shelf" && page !== "films" ? page : sideTab);
  const linked = hashParams();
  const file = pendingFromAddress();
  if (file && page !== "films") resumeSidePage(page);
  if (linked.has("catalog")) state.pendingCatalog = linked.get("catalog");
  else if (page === "catalog" && !linked.has("s") && !linked.has("film")) state.pendingCatalog = "";
  nameSideToggle();
  setSideMini(!isNarrow() && store.get(MINI_KEY) === "1", false);
  setInspMini(!isNarrow() && store.get(INSP_MINI_KEY) === "1", false);
  bindSession();
  const view = loadView();
  setXray(view.xray);
  setFilm(view.film);
  for (const b of $$("[data-go]")) {
    b.addEventListener("click", () => {
      // Ids to try in order: the male atlas uses FMA ids, the female one mostly UBERON ids.
      const ci = b.dataset.go!.split(/\s+/).map((id) => state.atlas?.findById(id) ?? -1).find((i) => i >= 0) ?? -1;
      if (ci >= 0) select(ci, { focus: true });
    });
  }
  const plain = !linked.has("s") && !linked.has("q") && !linked.has("film") && !linked.has("catalog");
  if (!file && plain && (linked.has("files") || linked.has("file") || page === "practice")) openHomeSection(linked.get("files"));
  practiceStore.listen(changedOutside, () => toast(tr("practice.notKept")));
  void loadSource(sourceById(file?.source) ?? pickSource());
  (window as unknown as { __atlasDebug: unknown }).__atlasDebug = {
    get atlas() {
      return state.atlas;
    },
    get renderer() {
      return state.renderer;
    },
    select,
  };
}

async function start(): Promise<void> {
  const user = await requireAuth();
  if (!user) return;
  await practiceStore.load(user.id);
  registerBeforeLogout(async () => {
    saveSession();
    await practiceStore.flush();
  });
  markAuthReady();
  mountAuthUserSlot(user);
  setCommentsUser(user);
  boot();
}

void start();
