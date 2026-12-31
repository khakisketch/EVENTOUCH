"use client";

// 행사 화면 위에 놓는 한 줄들: 방금 끝난 일(또는 안 된 까닭), 옛 내용을 보고 있다는 것, 볼 수만 있는 까닭. 화면마다 같은 말과 같은 순서로 보인다.

import type { ReactNode } from "react";
import ConsoleNotice from "../../console-ui/ConsoleNotice";

export default function PageNotices({ done, problem, onClear, news, stale, onReload, archived, locked }: {
  /** 끝난 일 한 줄. */ done?: string; /** 안 된 까닭 한 줄. */ problem?: string; onClear?: () => void; /** done·problem이 없을 때 그 자리에 보일 것. */ news?: ReactNode;
  stale: boolean; onReload: () => void; archived: boolean; /** 이 계정이 바꿀 수 없으면 「부스를 바꾸려면」처럼 무엇을 하려면인지. */ locked?: string | false;
}) {
  const close = onClear ? { label: "닫기", onClick: onClear } : undefined;
  return (
    <>
      <div aria-live="polite" aria-atomic="true">
        {problem ? <ConsoleNotice tone="danger" role="alert" action={close}>{problem}</ConsoleNotice>
          : done ? <ConsoleNotice tone="success" role="status" action={close}>{done}</ConsoleNotice> : news}
      </div>
      {stale ? <ConsoleNotice tone="warning" role="status" action={{ label: "다시 불러오기", onClick: onReload }}>최신 내용을 불러오지 못했습니다. 아래는 마지막으로 읽은 내용입니다.</ConsoleNotice> : null}
      {archived ? <ConsoleNotice tone="info">보관한 행사라 볼 수만 있습니다.</ConsoleNotice>
        : locked ? <ConsoleNotice tone="info">{`이 계정은 볼 수만 있습니다. ${locked} 담당 운영자에게 권한을 요청하세요.`}</ConsoleNotice> : null}
    </>
  );
}
