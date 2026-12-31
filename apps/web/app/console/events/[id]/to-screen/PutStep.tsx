"use client";

// 「커피 추첨」을 무대 TV에 띄울까요? 화면을 먼저 고른 자리(「라이브 화면」)에서 쓴다. 어느 화면인지 다시 묻지 않고, 휴대폰에도 띄울 수 있는 것만 그것을 함께 묻는다.

import { useEffect, useState } from "react";
import StepDialog from "../../../console-ui/StepDialog";
import { StepChoice } from "../../../console-ui/StepParts";
import { PHONES_NAME, quotedObject } from "./to-screen-model";

export default function PutStep({ title, place, sub, phoneNote, blocked = false, there, onThere, busy, error, onPut, onBack, onClose }: {
  title: string; /** 띄울 화면의 이름. */ place: string; /** 무엇이 바뀌는지 한두 줄. */ sub?: string;
  /** 참가자 휴대폰에도 띄울 수 있을 때 그 줄의 설명. */ phoneNote?: string; /** 지금은 띄울 수 없다(까닭은 error). */ blocked?: boolean;
  /** 그 화면에 이미 나오는지. 묻는 사이에 나오기 시작하면(답을 놓쳤거나 다른 사람이 먼저 띄웠거나) 더 묻지 않고 onThere로 넘어간다. */ there: boolean; onThere: () => void;
  busy: boolean; error: string; onPut: (phones: boolean) => void; onBack?: () => void; onClose: () => void;
}) {
  const [phones, setPhones] = useState(true);
  const [before] = useState(there);
  const arrived = there && !before && !busy;
  useEffect(() => { if (arrived) onThere(); }, [arrived, onThere]);
  return (
    <StepDialog stepKey="put" small question={`${quotedObject(title)} ${place}에 띄울까요?`} sub={sub} busy={busy} error={error} onBack={onBack} onClose={onClose}
      secondary={{ label: "취소", onPress: onClose }} primary={{ label: "띄우기", disabled: blocked, onPress: () => onPut(phones && Boolean(phoneNote)) }}>
      {phoneNote ? <StepChoice title={`${PHONES_NAME}에도 띄우기`} note={phoneNote} checked={phones} disabled={busy} data-choice="phones" onPress={() => setPhones(!phones)} /> : null}
    </StepDialog>
  );
}
