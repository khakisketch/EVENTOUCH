// 장면 편집 초안: 장면 하나를 편집기가 다루는 모양({id, revision, template, name, slide})으로 바꾸고, 저장할 값만 추린다.

import type { ReportElement } from "../../../../../lib/report-slides.cjs";
import { blankScene, startFrame } from "../../../../../lib/scene-elements.cjs";
import type { SceneRecord } from "../../../../../lib/screen-scenes";
import { emptySlide, type SceneDraft } from "./SceneSlideEditor";

export function draftOfFrame(template: string): SceneDraft {
  const frame = template === "blank" ? blankScene() : startFrame(template);
  return { id: null, revision: 0, template: frame.template, name: frame.name, slide: emptySlide(frame.background, frame.elements) };
}

export function draftOfScene(scene: SceneRecord): SceneDraft {
  return { id: scene.id, revision: scene.revision, template: scene.template, name: scene.title, slide: emptySlide(scene.background, structuredClone(scene.elements)) };
}

// 서버가 모르는 항목은 거절하므로 요소마다 허용된 항목만 보낸다.
export function payloadElements(elements: ReportElement[]): Array<Record<string, unknown>> {
  return elements.map((element) => {
    const out: Record<string, unknown> = { id: element.id, kind: element.kind, x: element.x, y: element.y, w: element.w, h: element.h, z: element.z };
    if (element.style && Object.keys(element.style).length) out.style = element.style;
    if (element.kind === "text") out.text = element.text ?? "";
    else if (element.kind === "image") {
      out.fit = element.fit ?? "cover";
      if (element.focus) out.focus = element.focus;
      out.imageRef = element.imageRef ? { fileId: element.imageRef.fileId } : null;
      if (element.label) out.label = element.label;
      if (element.alt) out.alt = element.alt;
    } else if (element.kind === "shape") out.shape = element.shape ?? "rect";
    else out.live = element.live;
    return out;
  });
}

export function draftSnapshot(draft: SceneDraft): string {
  return JSON.stringify([draft.name.trim(), draft.slide.background, payloadElements(draft.slide.elements ?? [])]);
}
