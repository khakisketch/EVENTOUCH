// Canonical Korean labels for every audit-producing event command.
//
// Source of truth for the command universe is server-side:
// preparation + engagement + content-results + booth-map + event-evidence +
// attendee-experience (domain path, every command audited) and operations.js
// (operations path, every command audited). The participants path writes no
// audit entries today, but its keys stay mapped so a future audit row still
// reads in Korean. Labels reuse existing screen vocabulary only; unknown keys
// never render raw on their own — rows read UNKNOWN_ACTIVITY_LABEL and offer
// the raw key inside an on-demand details block so evidence is not lost.
//
// Kept free of JSX and complex types on purpose: source-contract tests load
// this file by stripping the few annotations below, never the workspaces.

export const ACTIVITY_LABELS: Record<string, string> = {
  // Preparation (settings, intake, content basics).
  "event.update": "행사 정보 변경",
  "event.basics.save": "행사 정보 변경",
  "event.features": "기능 설정",
  "event.stage": "행사 단계 변경",
  "contact.save": "참가자 문의처 저장",
  "field.save": "신청 항목 저장",
  "field.move": "신청 항목 순서 변경",
  "field.delete": "신청 항목 삭제",
  "form.publish": "참가 신청 게시",
  "form.close": "참가 접수 마감",
  "group.save": "그룹 저장",
  "group.assign": "그룹 지정",
  "notice.save": "공지 저장",
  "notice.publish": "공지 게시 상태 변경",
  "notice.publish-reviewed": "공지 게시 상태 변경",
  "notice.delete": "공지 삭제",
  "program.save": "일정 저장",
  "timetable.save": "타임테이블 저장",
  "program.publish": "일정 게시 상태 변경",
  "program.publish-reviewed": "일정 게시 상태 변경",
  "program.delete": "일정 삭제",
  "venue.save": "장소 저장",
  "venue.publish": "장소 안내 게시",
  "venue.publish-reviewed": "장소 안내 게시",
  "branding.save": "행사 브랜드 저장",
  "attendee.page.save": "참가자 페이지 초안 저장",
  "attendee.page.publish": "참가자 페이지 게시",
  "attendee.page.publish-reviewed": "참가자 페이지 게시",
  // Engagement (programs, Q&A, photo wall, board, draws, display).
  "module.save": "참여 프로그램 저장",
  "quiz.bulk.save": "퀴즈 여러 문제 만들기",
  "quiz.edit.save": "퀴즈 고치기",
  "module.status": "참여 프로그램 상태 변경",
  "module.reveal": "참여 프로그램 공개 변경",
  "module.delete": "퀴즈 문항 삭제",
  "module.remove": "라이브 이벤트 삭제",
  "draw.program.delete": "럭키드로우 삭제",
  "module.reorder": "퀴즈 문항 순서 변경",
  "quiz.config.save": "퀴즈 화면 설정 저장",
  "quiz.set.save": "퀴즈 묶음 저장",
  "quiz.set.delete": "퀴즈 묶음 삭제",
  "quiz.live.start": "퀴즈 진행 시작",
  "quiz.live.next": "퀴즈 다음 단계",
  "quiz.live.end": "퀴즈 진행 종료",
  "response.grade": "퀴즈 응답 채점",
  "response.submit": "참여 응답 제출",
  "draw.enter": "추첨 응모",
  "question.submit": "Q&A 질문",
  "question.edit": "Q&A 질문 수정",
  "question.edit.approve": "Q&A 수정안 승인",
  "question.edit.reject": "Q&A 수정안 반려",
  "question.manage": "Q&A 답변",
  "question.like": "Q&A 공감",
  "photo.submit": "포토월 사진 제출",
  "photo.moderate": "포토월 사진 검토",
  "post.submit": "게시글 등록",
  "post.moderate": "게시글 검토",
  "draw.run": "무대 럭키드로우 실행",
  "draw.publish": "럭키드로우 결과 게시",
  "display.set": "전광판 출력 변경",
  "attendee.spotlight.set": "참가자 휴대폰에 띄우기",
  "screen.create": "독립 스크린 추가",
  "screen.update": "독립 스크린 이름 변경",
  "screen.delete": "독립 스크린 삭제",
  "screen.reissue": "독립 스크린 주소 재발급",
  "screen.revoke": "독립 스크린 접근 해제",
  "screen.content.set": "독립 스크린 화면 변경",
  "screen.publicFields": "독립 스크린 공개 정보 변경",
  // Content results (templates, messages, payments, rewards, reports).
  "template.save": "템플릿 저장",
  "message.create": "메시지 발송 요청",
  "message.create-reviewed": "메시지 발송 요청",
  "message.create-charset-reviewed": "메시지 발송 요청",
  "message.record-provider-check": "공급사 확인 기록",
  "message.cancel": "메시지 예약 취소",
  "message.retry": "메시지 다시 보내기",
  "message.retry-charset-reviewed": "메시지 다시 보내기",
  "message.sync": "메시지 상태 확인",
  "payment.simulate": "결제 흐름 확인",
  "payment.refund-request": "환불 요청",
  "payment.refund": "환불 처리",
  "reward.create": "경품 등록",
  "reward.assign": "경품 지정",
  "reward.fulfill": "경품 지급",
  "reward.cancel": "경품 취소",
  "reward.unreceive": "경품 수령 취소",
  "report.create": "보고서 만들기",
  "report.update": "보고서 수정",
  "report.publish": "결과 보고서 공유 완료",
  "report.successor": "후속 보고서 연결",
  // Booth map presets.
  "booth.map.save": "부스 지도 초안 저장",
  "booth.map.publish": "부스 지도 게시",
  "booth.map.unpublish": "부스 지도 게시 내림",
  // Evidence photos.
  "evidence.photo.add": "증빙 사진 등록",
  "evidence.photo.move": "증빙 사진 구간 변경",
  "evidence.photo.remove": "증빙 사진 보관함 제외",
  // Attendee experience (draws, roulette, ranked votes).
  "lucky.assign": "럭키번호 부여",
  "lucky.config.save": "럭키번호 설정 저장",
  "lucky.config.save-reviewed": "럭키번호 설정 저장",
  "lucky.preassign": "럭키번호 사전 부여",
  "lucky.preassign-reviewed": "럭키번호 사전 부여",
  "lucky.preassign-range-reviewed": "럭키번호 사전 부여",
  "roulette.spin": "룰렛 돌리기",
  "roulette.config.save": "룰렛 설정 저장",
  "roulette.config.save-reviewed": "룰렛 설정 저장",
  "vote.ranked": "팀 투표 참여",
  "vote.config.save": "투표 설정 저장",
  "vote.tally": "투표 집계 확인",
  "team.save": "투표 팀 저장",
  "draw.program.save": "럭키드로우 프로그램 설정 저장",
  "draw.program.run": "럭키드로우 실행",
  "draw.spin.start": "추첨 회전 시작",
  "draw.spin.cancel": "추첨 회전 취소",
  "draw.reveal.next": "다음 칸 공개",
  "draw.reveal.all": "모두 공개",
  "live.style.save": "화면 꾸미기 저장",
  "live.run.save": "라이브 진행 저장",
  "scene.save": "전광판 장면 저장",
  "scene.delete": "전광판 장면 삭제",
  "scene.reorder": "전광판 장면 순서 변경",
  // Operations (desks, booths, checks, staff).
  "desk.save": "데스크 저장",
  "desk.set-open": "데스크 가동 변경",
  "desk.delete": "데스크 삭제",
  "desk.duplicate": "데스크 복제",
  "check.import-apply": "출입 기록 파일 등록",
  "staff.assign": "스태프 배정",
  "staff.unassign": "스태프 배정 해제",
  "check.scan": "출입 스캔",
  "check.correct": "출입 기록 정정",
  "check.reviewed-exit": "확인 후 퇴장 기록",
  "check.reconcile": "출입 상태 복구",
  "booth.save": "부스 저장",
  "booth.delete": "부스 삭제",
  "booth.mode": "부스 인증 방식 변경",
  "booth.mode-reviewed": "부스 인증 방식 변경",
  "booth.visit": "부스 인증 처리",
  "reward.lookup": "경품 조회",
  "reward.collect": "경품 수령",
  "booth.visit-correct": "부스 인증 정정",
  "stamp.goal.save": "스탬프 완주 경품 설정",
  // Participants (no audit rows today; mapped for forward compatibility).
  "participant.create": "참가자 등록",
  "participant.update": "참가자 정보 변경",
  "participant.status": "참가자 상태 변경",
  "participant.self-update": "참가자 본인 정보 수정",
  "participant.cancel": "신청 취소",
  "ticket.reissue": "티켓 재발급",
  "ticket.reissue-reviewed": "티켓 재발급",
  "participant.resolve-cancellation-conflict": "신청 취소 기록 확인",
  "participant.import": "참가자 명단 가져오기",
  "participant.erase": "참가자 개인정보 삭제",
};

export const UNKNOWN_ACTIVITY_LABEL = "기록된 작업";

export function isKnownActivityType(type: string): boolean {
  if (Object.prototype.hasOwnProperty.call(ACTIVITY_LABELS, type)) return true;
  return type.startsWith("participant.");
}

export function getActivityLabel(type: string): string | null {
  if (Object.prototype.hasOwnProperty.call(ACTIVITY_LABELS, type)) return ACTIVITY_LABELS[type];
  return null;
}
