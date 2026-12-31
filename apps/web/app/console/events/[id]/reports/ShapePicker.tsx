"use client";

import StepDialog from "../../../console-ui/StepDialog";
import { SHAPE_CHOICES, SHAPE_PATHS, type ShapeChoice } from "../../../../../lib/slide-shapes.cjs";
import styles from "./shape-picker.module.css";

/** 「도형」을 누르면 그림을 보고 고른다. 누르면 바로 들어간다. */
export default function ShapePicker({ onPick, onClose }: { onPick: (choice: ShapeChoice) => void; onClose: () => void }) {
  return (
    <StepDialog stepKey="shape" question="어떤 도형을 넣을까요?" form={false} onClose={onClose}>
      <ul className={styles.shapes}>
        {SHAPE_CHOICES.map((choice) => (
          <li key={choice.key}>
            <button type="button" className={styles.shape} data-shape={choice.key} onClick={() => onPick(choice)}>
              {SHAPE_PATHS[choice.shape]
                ? <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false" style={ratioOf(choice)}><path d={SHAPE_PATHS[choice.shape]} /></svg>
                : <i aria-hidden="true" data-look={choice.key} style={ratioOf(choice)} />}
              <span>{choice.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </StepDialog>
  );
}

/** 넣었을 때와 같은 비율의 작은 그림. */
function ratioOf({ size: [width, height] }: ShapeChoice) {
  const scale = Math.min(64 / width, 48 / height);
  return { width: Math.round(width * scale), height: Math.max(3, Math.round(height * scale)) };
}
