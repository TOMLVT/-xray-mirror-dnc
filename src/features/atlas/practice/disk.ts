/** Practice files to and from the reader's own disk. */

import { el } from "../app/dom";
import { saveSession } from "../app/sessionStore";
import { state, tr } from "../app/state";
import { toast, toastDone } from "../ui/toast";
import { filesChanged } from "./controller";
import { exportFiles, freeName, importFiles, type PracticeFile } from "./model";
import { practiceStore } from "./store";

const MAX_BYTES = 64 * 1024 * 1024;

export function download(files: readonly PracticeFile[], name: string): void {
  if (state.file && files.includes(state.file)) saveSession();
  const url = URL.createObjectURL(new Blob([exportFiles(files)], { type: "application/json" }));
  const a = el("a", { href: url, download: `${name.replace(/[\\/:*?"<>|]+/g, "-")}.anatomy.json` });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function takeIn(list: Iterable<File>): Promise<void> {
  let n = 0;
  let bad = 0;
  for (const file of list) {
    const files = file.size <= MAX_BYTES ? importFiles(await file.text(), practiceStore.owner) : null;
    if (!files) {
      bad++;
      continue;
    }
    for (const f of files) {
      f.name = freeName(f.name, practiceStore.all().filter((x) => !x.trashed).map((x) => x.name));
      practiceStore.put(f, "practice_create");
      n++;
    }
  }
  if (n) filesChanged();
  if (bad) toast(tr("practice.importBad", { n: bad }));
  else toastDone(tr("practice.imported", { n }));
}

export function pickImport(): void {
  const input = el("input", { type: "file", accept: ".json,application/json", multiple: "" });
  input.addEventListener("change", () => void takeIn([...(input.files ?? [])]));
  input.click();
}
