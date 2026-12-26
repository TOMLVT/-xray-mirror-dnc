/** The right mouse button on a board. */

import { state, tr } from "../app/state";
import { labelMenuName, placeOnBoard } from "../practice/marks";
import { setTool } from "../practice/tools";
import { toggleUi } from "../practice/workspace";
import { openLibrary } from "../ui/sidebar";
import { openMenu } from "../ui/menu";
import { saveImage } from "../viewer/saveImage";
import { addText, board, canPaste, collapseSplitFrame, commit, copyPicked, duplicatePicked, fitBoard, fitPicked, flipFlow, hideItems, itemName, lockItems, partsOf, paste, pick, pickAll, pickedItems, pickedOrgans, removeFlow, removeItems, sameScale, splitFrameOf, takeApart, tidyPicked, toBoard, updateFlow } from "./board";
import { FLOW_ROUTES, FLOW_STYLES, type FlowConnector } from "./flowModel";
import { editBoardFlowLabel } from "./flows";
import { canUnframe, fitFrame, frameThePicked, takeOutOfFrame, tidyBoardFrame, unframePicked } from "./frames";
import { organsForBody, showInBody } from "./inBody";
import type { BoardItem } from "./model";
import { editText, inspectItem, renameOnBoard } from "./overlay";

export const showNames = (on = !board.data?.names): void => {
  if (!board.data) return;
  board.data.names = on;
  commit();
};

/** Right-click menu for a flow connector on the board. */
export function flowMenu(f: FlowConnector, at: { x: number; y: number }): void {
  const { id } = f;
  openMenu(at, [
    { label: tr("flow.editLabel"), keys: "Enter", run: () => editBoardFlowLabel(id) },
    { label: tr("flow.flip"), run: () => flipFlow(id) },
    "-",
    ...FLOW_ROUTES.map((r) => ({
      label: `${tr("flow.route")}: ${tr(`flow.route.${r}` as never)}`,
      checked: f.route === r,
      run: () => updateFlow(id, { route: r }),
    })),
    "-",
    ...FLOW_STYLES.map((s) => ({
      label: `${tr("flow.style")}: ${tr(`flow.style.${s}` as never)}`,
      checked: f.style === s,
      run: () => updateFlow(id, { style: s }),
    })),
    "-",
    { label: tr("flow.delete"), keys: "Del", danger: true, run: () => removeFlow(id) },
  ]);
}

/** What can be done with the things picked; the one under the pointer is among them. */
export function boardMenu(item: BoardItem | null, mesh: number, at: { x: number; y: number }): void {
  if (!item) {
    openMenu(at, [
      { label: tr("board.paste"), keys: "Ctrl+V", disabled: !canPaste(), run: () => paste(toBoard(at.x, at.y)) },
      {
        label: tr("board.addText"),
        keys: "T",
        run: () => {
          const t = addText(toBoard(at.x, at.y));
          if (t) editText(t.id);
        },
      },
      { label: tr("board.openLibrary"), keys: "Shift+I", run: openLibrary },
      "-",
      organsForBody().length > 0 && { label: tr("body.see"), keys: "B", run: showInBody },
      { label: tr("board.pickAll"), keys: "Ctrl+A", run: pickAll },
      { label: tr("zoom.fit"), keys: "Shift+1", run: () => fitBoard() },
      { label: tr(board.data?.names ? "board.namesOff" : "board.namesOn"), keys: "N", run: () => showNames() },
      "-",
      { label: tr("practice.toggleUi"), keys: "Ctrl+\\", run: toggleUi },
      { label: tr("tool.shot"), run: saveImage },
    ]);
    return;
  }
  if (!board.picked.has(item.id)) pick([item.id]);
  const list = pickedItems();
  const organs = pickedOrgans();
  const one = list.length === 1 ? list[0] : null;
  const organ = one?.kind === "organ" && !one.locked ? one : null;
  const locked = list.every((i) => i.locked);
  if (one?.kind === "frame") {
    const isSplit = Boolean(one.split);
    const splitOriginName = one.split ? itemName(one.split.organ) : "";
    openMenu(at, [
      isSplit && { label: tr("board.collapseTo", { name: splitOriginName }), disabled: locked, run: () => collapseSplitFrame(one.id) },
      isSplit && "-",
      { label: tr("frame.focus"), keys: "Shift+2", run: () => fitFrame(one) },
      { label: tr("flow.connectFrom"), keys: "L", disabled: locked, run: () => setTool("flow") },
      { label: tr("frame.rename"), run: () => renameOnBoard(one.id) },
      { label: tr("frame.tidy"), disabled: locked, run: () => tidyBoardFrame(one) },
      { label: tr("frame.ungroup"), keys: "Ctrl+Shift+G", disabled: locked, run: unframePicked },
      "-",
      { label: tr("frame.copy"), keys: "Ctrl+C", run: () => copyPicked() },
      { label: tr("practice.duplicate"), keys: "Ctrl+D", run: () => duplicatePicked() },
      canPaste() && { label: tr("frame.pasteHere"), keys: "Ctrl+V", run: () => paste(toBoard(at.x, at.y)) },
      "-",
      { label: tr(one.hidden ? "practice.show1" : "insp.hide"), keys: "Ctrl+Shift+H", run: () => hideItems(list) },
      { label: tr(locked ? "board.unlock" : "board.lock"), keys: "Ctrl+Shift+L", run: () => lockItems(list) },
      "-",
      { label: tr("frame.delete"), keys: "Del", danger: true, disabled: locked, run: () => removeItems() },
    ]);
    return;
  }
  const framed = list.filter((i) => i.frame !== undefined && !i.locked);
  const enclosingSplit = one ? splitFrameOf(one) : null;
  openMenu(at, [
    organ && partsOf(organ).length > 1 && { label: tr("board.takeApart"), run: () => takeApart(organ) },
    enclosingSplit && !enclosingSplit.locked && { label: tr("board.collapseTo", { name: itemName(enclosingSplit.split!.organ) }), run: () => collapseSplitFrame(enclosingSplit.id) },
    organ !== null && organ.card !== undefined && state.atlas!.findById(organ.concept) >= 0 && { label: tr("clone.inspect"), keys: "Enter", run: () => inspectItem(organ) },
    one !== null && !locked && { label: tr("flow.connectFrom"), keys: "L", run: () => setTool("flow") },
    { label: tr("board.copy"), keys: "Ctrl+C", run: () => copyPicked() },
    { label: tr("practice.duplicate"), keys: "Ctrl+D", run: () => duplicatePicked() },
    "-",
    organ && mesh >= 0 && { label: tr("practice.labelIt", { name: labelMenuName(mesh) }), run: () => placeOnBoard("label", organ, mesh, at.x, at.y) },
    organ && mesh >= 0 && { label: tr("practice.toolNote"), run: () => placeOnBoard("note", organ, mesh, at.x, at.y) },
    organs.length > 0 && { label: tr("body.see"), keys: "B", run: () => (organs.length === 1 ? inspectItem(organs[0], { inBody: true }) : showInBody()) },
    organs.length > 1 && { label: tr("board.sameScale"), run: () => sameScale() },
    list.length > 1 && { label: tr("board.tidy"), run: () => tidyPicked() },
    "-",
    !locked && { label: tr("frame.group"), keys: "Ctrl+G", run: frameThePicked },
    framed.length > 0 && { label: tr("frame.takeOut"), run: () => takeOutOfFrame(framed) },
    canUnframe() && { label: tr("frame.ungroup"), keys: "Ctrl+Shift+G", run: unframePicked },
    "-",
    { label: tr("zoom.selection"), keys: "Shift+2", run: fitPicked },
    "-",
    { label: tr(list.some((i) => !i.hidden) ? "insp.hide" : "practice.show1"), keys: "Ctrl+Shift+H", run: () => hideItems(list) },
    { label: tr(locked ? "board.unlock" : "board.lock"), keys: "Ctrl+Shift+L", run: () => lockItems(list) },
    "-",
    { label: tr("practice.delete"), keys: "Del", danger: true, disabled: locked, run: () => removeItems() },
  ]);
}
