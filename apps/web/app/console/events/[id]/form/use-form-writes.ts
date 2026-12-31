"use client";

// 받을 항목을 바꾸는 저장: 고친 뒤 신청을 받는 중이면 신청 화면에도 같은 항목을 올린다. 운영자가 따로 「게시」할 일은 없다(owner 2026-12-28).

import { useEventSteps } from "../use-event-steps";
import { catchUpCalls, intakeOf, type Call, type Intake } from "./form-model";

export function useFormWrites(eventId: string, /** 화면이 이미 읽어 둔 신청 상태. */ seed: Intake, onChanged: () => void) {
  const { busy, error, setError, run } = useEventSteps(eventId, intakeOf, onChanged, seed);
  async function save(callsOf: (latest: Intake) => Call[] | string): Promise<boolean> {
    const done = await run(callsOf);
    return done !== null && (!done.facts.behind || (await run(catchUpCalls)) !== null);
  }
  return { busy, error, setError, save };
}
