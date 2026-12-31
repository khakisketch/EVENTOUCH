# Live provider contracts

Code defines adapter details. This document keeps the decisions and observations that a local test cannot supply.

## Messaging

- Live SMS, LMS, MMS, and Kakao AlimTalk require explicitly configured Solapi credentials, a registered sender, and any approved channel templates. Keep credentials in a private runtime secret store; do not commit them or log raw provider responses containing personal data.
- The Solapi API key must itself allow every message type that the service sends (SMS, LMS, MMS, AlimTalk), and `storage:write` for the photo of an MMS. Without it the provider refuses the send and the sent-message window names the permission to turn on.
- 카카오의 템플릿 승인은 승인받은 채널에서만 쓸 수 있다. 승인과 예약에 채널 표시를 함께 남기고, 「팀·권한 › 연동·활동」에서 다른 솔라피 계정이나 채널로 바꾸면 앞의 승인은 「다시 승인 필요」로 보이며 보내지 않는다. 열쇠 파일을 잃어 연결을 다시 입력할 때도 같다. 새 채널에서 승인되면 잡아 둔 예약도 새 승인으로 나간다. 고객사 계정으로 옮기는 날에는 승인에 걸리는 시간을 먼저 잡는다. 연결을 바꾸거나 지운 사람과 때는 값 없이 `service_settings`의 `messaging-log`에 남는다.
- A provider acceptance is not recipient delivery. Show and record queued, accepted, delivered, rejected, and unknown outcomes distinctly. Reconcile an unknown send before retrying so an uncertain response does not create a duplicate message.
- Existing scheduled sends remain manual. New real schedules default to manual; automatic execution is allowed only when both deployment and that schedule explicitly opt in. Do not enable automatic sending during a mixed-version rollout that may interpret older schedules differently.
- 자동 안내(참가 확정 안내, 행사 전 리마인드)는 같은 옵트인을 따른다: 기본 꺼짐, 행사별·규칙별로 운영자가 켜고, 서버의 자동 실행 두 설정(`EVENTOUCH_MESSAGE_MAINTENANCE`, `EVENTOUCH_MESSAGE_AUTO_SEND_DUE`)이 모두 켜져 있고 발송이 연결된 경우에만 동작한다. 켜기 전에 이미 확정된 사람과 이미 지난 리마인드 시각에는 소급 발송하지 않고, 마감하거나 보관한 행사에는 보내지 않으며, 규칙이 만든 캠페인은 일반 자동 예약과 같은 가드와 아웃박스를 거친다. 다만 받는 사람이 「지금 확정된 사람」이라, 만든 뒤 업체에 넘기기 전에 취소하거나 이름·연락처가 바뀐 사람이 있으면 그 사람만 맞추고 나머지에게는 보낸다(`readdress`). 빠진 사람은 아직 안내받지 않은 것으로 되돌려, 다시 확정되면 새 안내를 받는다. 운영자가 명단을 고르고 확인한 발송은 한 사람만 바뀌어도 멈추고 다시 묻는다. 실발송 전에 위 수신자·요금·템플릿 확인을 먼저 한다.
- 행사 기준 예약은 규칙(행사일 N일 전 HH:MM, 한국 시간)을 함께 저장해 행사 날짜가 바뀌면 공급사에 넘어간 적 없는 예약만 다시 계산한다. 새 시각이 이미 지났으면 보내지 않고 취소한다.
- 자동 예약이 제때 나가지 못한 채(발송 연결 해제, 서버 중단) 정한 시각에서 1시간이 지나면 저절로 보내지 않는다. 예약으로 남고, 운영자가 「지금 보내기」나 「예약 취소」를 고른다.
- Message and replacement-SMS charges are paid by the event agency. There is no product billing flow in v1. Verify the payer, sender identity, consented test recipients, approved template, and expected charge before any live send.
- A mock provider verifies local behavior only. Never describe it as provider acceptance or delivery.

## Account email

- SMTP is opt-in and must use TLS certificate validation. Configure the actual public origin and credentials only in the runtime secret store. A `connected` state means configuration is usable; it does not prove mailbox delivery or safe link handling.
- Recovery is for an account holder at an address they verified in advance. Existing email data and invitation acceptance are not proof of address ownership. An agency owner cannot reset a shared account globally. Manual identity proof for accounts without a verified address requires a separately approved owner and procedure before operation.
- Never log reset or verification links, tokens, passwords, or provider secrets. Email mock mode and synthetic TLS checks are not live delivery evidence.

## External acceptance

Before production use, record an actual human review in a private copy of [`ops/acceptance.example.json`](../ops/acceptance.example.json). Use only approved test recipients. Verify SMS and fallback behavior, MMS, approved-template AlimTalk, email verification and recovery, and the operator's end-to-end event workflow. Record provider acceptance separately from observed delivery. Do not fill a check from configuration, source inspection, or a synthetic test.

The release check reads that private record but does not send messages, change a database, or deploy. Commands and environment variable names live in `.env.example`, `package.json`, and the deployment configuration. Credentials, recipient contact details, and the filled acceptance record stay outside Git.
