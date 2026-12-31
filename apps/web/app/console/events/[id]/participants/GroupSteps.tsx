"use client";

// 고른 사람들의 그룹 바꾸기: 어느 그룹 → (새 그룹이면 이름) → 확인. 한 화면에 하나만 묻는다.
// 저장, 끊긴 요청의 다시 확인, 그사이 바뀐 명단 비교는 모두 ParticipantList가 갖는다.

import { PlusIcon, UsersIcon } from "../../../console-ui/ConsoleIcons";
import StepDialog, { QUIT_EDITING, QUIT_UNSURE } from "../../../console-ui/StepDialog";
import { StepChoice, StepInput, StepList, StepNote } from "../../../console-ui/StepParts";

export type GroupMember = { id: string; name: string; group: string; company: string; phone: string };
export type GroupClash = { before: GroupMember[]; latest: GroupMember[] | null; loading: boolean; error: string | null };

/** 「강수아, 임도윤 외 3명」 */
function namesOf(people: readonly { name: string }[]): string {
  const names = people.map((person) => person.name.trim()).filter(Boolean);
  if (!names.length) return "";
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} 외 ${names.length - 3}명` : names.join(", ");
}

export default function GroupSteps({ people, groups, picked, making, left, unsure, clash, busy, error, onPick, onMake, onAssign, onReadLatest, onAcceptLatest, onClose }: {
  /** 이번에 바꿀 사람들(결과를 모르는 요청이 있으면 그 요청의 사람들). */
  people: GroupMember[]; groups: string[]; /** 고른 그룹. 아직 안 골랐으면 "". */ picked: string; /** 새 그룹이면 적고 있는 이름. */ making: string | null;
  /** 골랐지만 지금 보기에 없어 빠지는 사람 수. */ left: number; /** 바뀌었는지 모르는 요청이 남아 있다. */ unsure: boolean; clash: GroupClash | null; busy: boolean; error: string;
  onPick: (group: string) => void; onMake: (name: string | null) => void; onAssign: () => void; onReadLatest: () => void; onAcceptLatest: () => void; onClose: () => void;
}) {
  const shared = { onClose, busy, error };
  const count = people.length;
  if (clash) {
    const changed = clash.latest ? clash.latest.flatMap((person, index) => person.group !== clash.before[index].group ? [{ person, from: clash.before[index].group }] : []) : [];
    return (
      <StepDialog stepKey={clash.latest ? "clash-review" : "clash"} question="그사이 그룹이 바뀐 사람이 있습니다" sub="아직 아무것도 바꾸지 않았습니다. 고른 사람은 그대로 있습니다."
        onClose={onClose} busy={clash.loading} error={clash.error ?? ""}
        primary={clash.latest ? { label: "확인하고 계속하기", onPress: onAcceptLatest } : { label: "바뀐 명단 보기", onPress: onReadLatest }}>
        {changed.length ? <StepList label="그룹이 바뀐 사람" items={changed.map(({ person, from }) => ({ key: person.id, title: person.name || "이름 확인 필요", note: `${from || "그룹 없음"} → ${person.group || "그룹 없음"}` }))} />
          : clash.latest ? <StepNote>지금은 처음에 본 그룹과 같습니다.</StepNote> : undefined}
      </StepDialog>
    );
  }
  if (unsure) {
    return (
      <StepDialog {...shared} stepKey="unsure" question={`${count}명을 ‘${picked}’ 그룹으로 바꿨는지 확인하지 못했습니다`} sub="같은 요청을 다시 보내 확인합니다. 두 번 바뀌지 않습니다."
        quit={QUIT_UNSURE} primary={{ label: "다시 확인하기", onPress: onAssign }} />
    );
  }
  if (making !== null) {
    return (
      <StepDialog {...shared} stepKey="new" question="새 그룹의 이름을 적어 주세요" sub={`만든 뒤 고른 ${count}명을 이 그룹으로 바꿉니다.`}
        onBack={() => onMake(null)} quit={making.trim() ? QUIT_EDITING : null} primary={{ label: "만들고 바꾸기", onPress: onAssign, disabled: !making.trim() }}>
        <StepInput label="새 그룹 이름" value={making} onValue={onMake} maxLength={40} placeholder="예: 연사" />
      </StepDialog>
    );
  }
  if (picked) {
    return (
      <StepDialog {...shared} stepKey="ask" question={`${count}명을 ‘${picked}’ 그룹으로 바꿀까요?`} sub={namesOf(people)}
        onBack={() => onPick("")} primary={{ label: "바꾸기", onPress: onAssign }} />
    );
  }
  return (
    <StepDialog {...shared} stepKey="group" question={`${count}명을 어느 그룹으로 바꿀까요?`} sub={left ? `지금 보기에 없는 ${left}명은 빼고 바꿉니다.` : undefined}>
      {groups.map((group) => {
        const now = people.length > 0 && people.every((person) => person.group === group);
        return <StepChoice key={group} title={group} icon={<UsersIcon />} go tag={now ? "지금 그룹" : undefined} tagTone="plain" disabled={now} data-choice={group} onPress={() => onPick(group)} />;
      })}
      <StepChoice title="새 그룹 만들기" icon={<PlusIcon />} go data-choice="new" onPress={() => onMake("")} />
    </StepDialog>
  );
}
