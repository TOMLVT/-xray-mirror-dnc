/** Male (BodyParts3D) or female (Human Reference Atlas) body. */

import { $$ } from "../app/dom";
import { loadSource } from "../app/loading";
import { SEX_SOURCE_KEY, store } from "../app/storage";
import { setBody } from "../practice/controller";
import { nameDocument } from "../practice/panel";
import { state } from "../app/state";
import { DEFAULT_BY_SEX, DEFAULT_SOURCE, type Sex, sourceById } from "../data/loader";

/** The sex shown, or being loaded. */
export let currentSex: Sex = "male";

export function updateSexSwitch(sex: Sex): void {
  currentSex = sex;
  for (const b of $$<HTMLButtonElement>("[data-sex]")) {
    b.setAttribute("aria-checked", b.dataset.sex === sex ? "true" : "false");
  }
  nameDocument();
}

export function setSex(sex: Sex): void {
  if (currentSex === sex) return;
  if (state.file) {
    setBody(sex);
    return;
  }
  const want = sourceById(store.get(SEX_SOURCE_KEY + sex));
  const source = want?.sex === sex ? want : sourceById(DEFAULT_BY_SEX[sex])!;
  history.replaceState(null, "", source.id === DEFAULT_SOURCE ? location.pathname : `#atlas=${source.id}`);
  void loadSource(source);
}
