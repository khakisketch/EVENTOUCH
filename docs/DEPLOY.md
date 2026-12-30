# Deployment, backup and recovery

`docker-compose.yml`, `docker-compose.managed.yml`, the environment examples, and the scripts define current runtime settings. This document owns operational data safety and acceptance gates.

## 테스트 서버와 운영 서버

코드는 두 단계로 올라간다. 운영에는 테스트 서버에서 확인하고 릴리스 PR이 승인되어 `main`에 합쳐진 커밋만 배포한다.

| 브랜치 | 서버 | 접속 | 배포 |
|---|---|---|---|
| 기능 브랜치 → PR → `develop` | 테스트 서버 (Tailscale tailnet 안의 기기) | tailnet에 연결된 기기에서만 | `develop` push → CI 통과 → 자동 배포(설정된 경우), 또는 서버에서 수동 |
| `develop` → 릴리스 PR → `main` | 운영 서버 (VPS, 준비 중) | 인터넷 HTTPS | `main` push → CI 통과 → GitHub `production` 환경 승인 → 배포 |

배포 조건인 "CI 통과"는 `test`(단위·DB 통합)·`security`·`mobile`·`accessibility` job이다. 브라우저 감사 `web` job은 2026-12-09 `main`(ea00e69e)부터 이미 실패 중이어서 배포 조건에서 빠져 있다. 결과는 계속 보고되므로 릴리스 PR에서 실패 목록이 기준선보다 늘지 않았는지 확인하고, 감사가 다시 통과하면 `ci.yml`의 배포 `needs`에 `web`을 넣는다.

두 서버는 서로 다른 기기, 다른 compose 프로젝트(`eventouch-test`, `eventouch-prod`), 다른 비밀 파일·DB·관리자 계정을 쓴다. 테스트 서버는 메일·문자를 mock으로 두고 Solapi 값을 비워 실발송하지 않는다([`ops/test.env.example`](../ops/test.env.example)). 테스트 서버에서 만든 데이터는 운영으로 옮기지 않는다.

### 배포 스크립트

서버 호스트의 저장소 checkout에서 [`scripts/deploy/deploy.sh`](../scripts/deploy/deploy.sh)를 실행한다. 자동 배포도 같은 스크립트를 SSH로 실행한다.

```bash
scripts/deploy/deploy.sh test                                   # origin/develop 최신
scripts/deploy/deploy.sh test --ref <커밋>                       # 특정 커밋(되돌리기 포함)
scripts/deploy/deploy.sh production --confirm-production         # origin/main 최신, 릴리스 승인 후에만
scripts/deploy/deploy.sh test --dry-run                          # 실행할 명령만 출력
```

스크립트는 대상 커밋이 해당 브랜치에 포함됐는지(운영은 `origin/main` 필수), 비밀 파일이 저장소 밖에 있고 필수 값이 있는지, Docker 디스크 여유가 5GB 이상인지 확인한다. 실행 중인 DB가 있으면 먼저 백업한다(Node 24가 있으면 `scripts/backup.cjs`로 DB+파일, 없으면 DB만). 운영은 백업이 실패하면 중단한다. 그다음 API·웹 이미지만 다시 빌드해 교체하고 DB 컨테이너와 볼륨은 건드리지 않으며, `/api/readyz`로 준비 상태를 확인한다. 마이그레이션은 API 시작 시 additive로 적용된다. 실패하면 로그와 함께 되돌리는 명령(`--ref <이전 커밋>`)을 출력한다. 배포 이력은 `~/.local/state/eventouch/<프로젝트>.history`에 남는다.

### 테스트 서버 처음 설정 (한 번)

1. 테스트 서버 기기에 Docker Engine, Docker Compose v2.17 이상, git, Tailscale을 설치한다. 가능하면 Node 24도 설치한다(백업에 업로드 파일까지 포함하기 위해).
2. 배포 전용 사용자로 저장소를 clone한다(예: `~/eventouch`). 이 checkout에서는 직접 편집하지 않는다.
3. `ops/test.env.example`을 `~/.config/eventouch/test.env`로 복사해 `chmod 600` 하고 값을 채운다. `HOST_PORT=127.0.0.1:8777`로 웹을 루프백에만 연다.
4. `scripts/deploy/deploy.sh test`로 첫 배포를 한다.
5. tailnet에 HTTPS로 공개한다: `tailscale serve --bg --https=443 http://127.0.0.1:8777`. 나오는 `https://<기기>.<tailnet>.ts.net` 주소를 `EVENTOUCH_PUBLIC_URL`에 넣고 다시 배포한다. 휴대폰으로 참가자 화면·QR을 시험하려면 그 휴대폰도 Tailscale 앱으로 같은 tailnet에 연결해야 한다. `tailscale funnel`(인터넷 공개)은 쓰지 않는다.

### 자동 배포 설정 (선택)

설정하지 않아도 된다. 설정 전에는 CI가 배포 단계를 "설정 안 됨"으로 건너뛰고, 위 수동 배포를 쓴다.

1. Tailscale 관리 화면 Access controls에서 태그와 SSH 규칙을 추가한다. 예: `tagOwners`에 `"tag:ci"`와 `"tag:eventouch-test"`, 테스트 서버 기기에 `tag:eventouch-test` 지정, `ssh` 규칙 `{"action": "accept", "src": ["tag:ci"], "dst": ["tag:eventouch-test"], "users": ["<배포 사용자>"]}`. 테스트 서버에서 `tailscale up --ssh`(Tailscale SSH)를 켠다.
2. Tailscale 관리 화면 Settings → OAuth clients에서 `auth_keys` 쓰기 권한과 `tag:ci`만 가진 OAuth 클라이언트를 만든다. GitHub 러너는 매번 임시(ephemeral) 노드로 들어왔다가 사라진다.
3. GitHub 저장소 Settings → Environments에서 `test` 환경을 만들고 **Deployment branches를 `develop`으로 제한**한다. secrets `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET`와 vars `DEPLOY_HOST`(tailnet 기기 이름), `DEPLOY_USER`, `DEPLOY_APP_DIR`(서버의 저장소 경로), 선택 `DEPLOY_URL`을 넣는다. 호스트 키를 고정하려면 `DEPLOY_KNOWN_HOSTS`를 추가한다.
4. 이후 `develop`에 합쳐지면 CI(테스트·보안·모바일·접근성)가 통과한 뒤 자동으로 테스트 서버에 배포된다. Actions 화면의 Deploy → Run workflow로 `develop`에서 다시 배포할 수도 있다.

공개 저장소이므로 호스트 이름·tailnet 이름·비밀값은 저장소가 아니라 GitHub 환경 값에만 둔다. PR과 포크에서는 배포 job이 실행되지 않는다.

### 운영 서버 (VPS) — 준비되면

1. VPS에 Docker·Compose·git·Node 24와 리버스 프록시(예: [`ops/Caddyfile.example`](../ops/Caddyfile.example)의 Caddy)를 설치하고, 도메인을 연결한다. SSH는 Tailscale로만 받도록 VPS도 tailnet에 넣는 것을 권장한다(공개 SSH 포트를 닫을 수 있다).
2. `ops/production.env.example`을 `~/.config/eventouch/production.env`로 복사해 값을 채운다(운영 전용 비밀번호·관리자). 실발송 값은 [연동 계약](INTEGRATIONS.md) 수용 뒤에만 채운다. `EVENTOUCH_WEB_TRUSTED_PROXIES`는 프록시의 실제 접속 주소를 확인해 지정한다(아래 "현장 접수 규모와 접속 주소").
3. GitHub `production` 환경: **Deployment branches를 `main`으로 제한하고 Required reviewers(오너)를 지정**한다. 테스트와 같은 이름의 secrets·vars를 운영 값으로 넣는다.
4. 릴리스 PR이 `main`에 합쳐지면 CI 통과 후 배포 job이 오너 승인을 기다린다. 승인하면 배포된다. 수동으로는 VPS에서 `scripts/deploy/deploy.sh production --confirm-production`.
5. 운영 첫 배포 전후에는 아래 "Backup and restore"의 백업 일정·복원 리허설과 "Release and human acceptance"의 수용 기록을 따른다. 자동 배포가 성공해도 운영 수용을 대신하지 않는다.

## Data and secrets

- PostgreSQL and uploaded files are one user-data set. Keep both persistent across restart and upgrade. Do not run `docker compose down -v`, reset a volume, overwrite an existing storage directory, or use a database reset to resolve a migration or permission error.
- Apply additive migrations and verify them against a separate test or restore target before production. Do not treat the transitional JSON store as a reason to discard existing files or records.
- The Solapi connection may be typed in at 「팀·권한 › 연동·활동」 instead of the environment file. It is stored encrypted in PostgreSQL, and its key is the file `.eventouch-secret-key` in the storage directory. Back up and restore the two together; if the key file is lost, type the API key in again. Until then nothing is sent: a saved connection that cannot be opened never falls back to the environment values, which belong to another account and apply again only after 「연결 끊기」.
- Keep database credentials, admin passwords, provider credentials, backups, and populated acceptance records outside Git. Restrict backup access because it contains attendee data.
- Use the real HTTPS origin and trusted proxy configuration before enabling secure cookies or exposing the service. A local build or readiness check is not production acceptance.

## Managed PostgreSQL and mounted NAS

The default Compose file retains its local PostgreSQL and named volumes. The standalone `docker-compose.managed.yml` profile runs only API and web. It is JSON-formatted YAML so its structure can also be checked without installing a YAML parser. Do not overlay it on the default file or delete the old deployment volumes during a cutover.

Prepare values from [`ops/managed.env.example`](../ops/managed.env.example) in a private environment file. For a persistent backend, use the exact direct endpoint supplied by Supabase when reachable. On an IPv4-only host, use its session pooler if needed. Do not substitute a transaction-pooler endpoint or derive a hostname from the region. Keep a separately configured direct connection for host backup and approved migration work. See [Supabase connections](https://supabase.com/docs/guides/database/connecting-to-postgres).

- TLS is `verify-full` with hostname and certificate verification. Mount the approved provider CA read-only and ensure the non-root API can read it. Copied URL TLS flags must agree with the configured policy; `require`, `no-verify`, boolean SSL and URL certificate overrides are rejected. Do not disable verification to fix connectivity.
- A database administrator must provision a dedicated backend role and its application schema before startup. Set `DATABASE_SCHEMA` to that existing schema. A missing schema fails rather than creating application tables in `public`. Existing public-schema data is not moved automatically. Startup still runs additive migrations, so this role needs migration privileges in its own schema. A separate migration-only identity is not implemented.
- Keep this schema out of the Supabase Data API and deny `anon`, `authenticated` and `PUBLIC` access. Disable the Data API if the project is backend-only. Do not expose a database password, privileged Supabase key or database URL to the browser. These boundaries require operator verification in the actual project. See [Data API hardening](https://supabase.com/docs/guides/database/hardening-data-api).
- Set the pool budget for all API replicas and workers together. The example value is a starting configuration, not a Supabase capacity claim. No automatic connection retry replays a write or uncertain COMMIT.
- Mount the NAS on the host first. Supply its existing path and an operator-chosen `.eventouch-storage-id` file whose content matches `EVENTOUCH_STORAGE_ID`. The bind has `create_host_path: false`; mounted mode never creates the root or marker. Prepare directory permissions for container UID 1000 without changing existing file ownership automatically.
- Keep the underlying unmounted directory unwritable to the API user and supervise the mount. Marker checks cannot eliminate a mount change between checking and opening a file, prove a NAS protocol's exclusive-create/fsync guarantees, or replace real interruption and recovery tests. Readiness fails when storage is unavailable. Do not publicly serve the NAS path or bypass server file authorization.

Configuration validation does not start containers or contact Supabase:

```bash
docker compose --env-file /private/eventouch/managed.env -f docker-compose.managed.yml config --quiet
```

Production migration, copying existing data/files, deployment and restoring a live system require separate approval. Confirm identifiers, relationships, receipts, file checksums, credentials, mount availability and a rollback point before switching traffic.

## Backup and restore

Back up PostgreSQL and the configured file storage together from a consistent point. Store the output outside the repository with restricted access. An off-site copy is still undecided (see the policy below).

```bash
npm run backup -- --project eventouch --out /private/backups/eventouch
npm run backup:verify -- --project eventouch --out /private/backups/eventouch-verify
```

Verification restores to a temporary database and compares its recorded table counts, migration state, and file checksums. Before relying on a backup, restore it into a separate, empty Compose project and verify login, an event, an attendee, and file access. Never rehearse recovery against the live project's database or volumes.

The application backup scripts provide snapshot recovery, not point-in-time recovery. Supabase backup/PITR availability depends on the actual service configuration and does not recover NAS bytes. A restored database and files must still match the same approved recovery point. See [Supabase backup scope](https://supabase.com/docs/guides/platform/backups). Backup frequency, encryption, off-site location, and deletion exceptions still need an operational owner and approval. Retention and alerts are decided below.

For managed PostgreSQL, load the approved private environment into the host process, use a compatible `pg_dump` client, stop application writes and workers under the maintenance procedure, and include the same mounted file directory:

```bash
npm run backup -- --database-env DATABASE_DIRECT_URL --storage-dir /mnt/nas/eventouch/storage --out /private/backups/eventouch-managed
```

The host path uses the application's TLS policy, passes credentials through the child environment rather than command arguments, dumps only the current application schema, and records that schema in the manifest. In mounted mode it checks the same storage identity before and after archiving. `--skip-storage` is a database-only diagnostic backup, not a complete recovery set. Old `--database-url` input remains compatible but exposes the caller's URL in their own command line, so use environment selection instead.

The automated `--verify` and Compose restore paths remain for the default public-schema local deployment. They refuse a private-schema backup before mutating a target. Managed recovery must use a separately approved, empty target and a restored file directory, preserving the recorded schema. Verify every recorded table count and migration plus all file checksums, then login, an event, an attendee and authorized/public file access. Synthetic local restore tests do not approve a real Supabase restore, NAS recovery, role/extension transfer or provider failover. Do not use the local Compose backup scheduler unchanged for a managed deployment.

### Backup retention, disk warning and alerts (decided 2026-11-24)

- **Retention: the last 14 days, and never fewer than the newest 7.** `scripts/backup-prune.cjs` removes only backups that are both older than 14 days and outside the newest 7 (`--keep-days`, `--min-keep` can only be set to 1 or more). By default it prints what it would delete and deletes nothing. Deletion needs `--apply --i-understand` together. It touches only direct children of `--backup-root` named `<project>-<timestamp>` that hold a `manifest.json` with `format: 1`; other names, files, symlinks, half-written backups and other projects are listed as skipped and never removed. A root that is a filesystem top level, a system directory or the home directory is refused.
- **Scheduler.** `node scripts/backup-schedule.cjs --backup-root <root> --check --prune --notify` takes the backup, verifies it, prunes only after both succeeded (a failed night never shrinks the history), then checks the backup disk. `--print-cron` prints the cron line; this repository never installs it. A cron line is a deployment action for the operator.
- **Disk warning at 80% used.** The scheduler checks the backup root (`--max-disk-used-percent`, default 80) and `scripts/ops-readiness.cjs --disk-path <path>` fails at the same limit. Both exit nonzero.
- **Alerts.** `scripts/ops-notify.cjs --send` mails the failures only when `EVENTOUCH_OPS_NOTIFY_EMAIL` and the SMTP settings read by `server/smtp-mail.js` (`EVENTOUCH_MAIL_TRANSPORT=smtp`, `EVENTOUCH_SMTP_HOST/PORT/FROM/USER/PASSWORD`) are all present in the environment of that process. Otherwise it only logs, and the output states that no mail was sent. The mail carries check names and details, never credentials. Configuration alone does not prove an inbox received it; confirm one real alert before relying on it.
- **Still undecided:** off-site copy, backup encryption, and who is accountable for acting on an alert.

## Sessions and password changes

- A sign-in lasts `SESSION_TTL_HOURS` (default 12) and is renewed while in use, but never past `SESSION_MAX_DAYS` (default 14) from the moment of sign-in. After that the person signs in again. Existing sessions older than the limit stop working when this ships.
- `/account/password` lets a signed-in person change their own password (current password, new password, confirmation). Success ends every other session of that account and keeps the one that made the change. Wrong current passwords count against the same limits as sign-in, under separate counters, so guessing here cannot lock the sign-in form.
- Sign-in stops after five wrong passwords for one account or twenty from one address and opens again 15 minutes after the last one (`EVENTOUCH_LOGIN_ACCOUNT_LIMIT`, `EVENTOUCH_LOGIN_ADDRESS_LIMIT`, `EVENTOUCH_LOGIN_WINDOW_MINUTES`). Attempts of one account and of one address are checked one after another, so sending many at once gives no extra guesses. An owner's release sets the count back to zero and is no pass for later attempts. Only a missing throttle table turns the limit off; every other failure of it is a server error.

## API database limits

The running API's connection pool limits each session. Migrations (at API startup and `npm run db:migrate`), backup, restore and maintenance scripts do not set these limits; a limit configured on the PostgreSQL role or database still applies to them.

| Variable | Default | Ends |
|---|---|---|
| `EVENTOUCH_DB_STATEMENT_TIMEOUT_MS` | 15000 | one statement, including its wait for a row or advisory lock |
| `EVENTOUCH_DB_IDLE_TRANSACTION_TIMEOUT_MS` | 30000 | a session that holds a transaction open without sending a statement |

Both take whole milliseconds from 1000 to 600000; anything else stops startup. `docker-compose.yml` forwards both; `docker-compose.managed.yml` does not, so add them to its API service environment to override them there.

An event or organization command that hits a limit inside its transaction answers 5xx, never success or a business refusal. Treat the result as unconfirmed and retry with the same command ID. Account endpoints answer the same way, except the anonymous recovery request, whose answer never changes so that nobody can probe addresses with it. Background message work that hits a limit is reviewed again under the existing outbox rules.

Why these defaults: arrival and public signup requests queue in memory before they reach a row lock (one event's arrivals share one locked transaction, at most five signups per event hold a connection), and time in that queue does not count against either limit. The venue measurement below saw whole requests up to 9.6 s at 150 concurrent signups and 95% within 21 s at 300. Lock wait per statement was not measured on its own; it is only the part spent behind the few transactions holding a connection, so 15 s is expected to leave ample room. Do not lower it without measuring at real data size, and re-measure when workspaces grow. The idle limit also covers the time an upload spends writing bytes to file storage inside its transaction: a write slower than the limit fails that upload and removes its bytes.

The limits are sent as PostgreSQL startup parameters. A connection pooler in front of PostgreSQL may reject or ignore them; this has not been verified against a Supabase pooler.

## Server error lines and expired credentials

An unexpected failure in the API's request routing writes one JSON line to stderr (failures answered inside the account endpoints do not yet): `{"type":"error","requestId":…,"route":…,"name":…,"code":…}`. `requestId` matches the response's `x-request-id`; `route` is a template. The message, stack, parameters and request data are not written. Responses below 500 write no such line.

The API deletes expired rows from `sessions`, `attendee_sessions`, `attendee_grants` and `account_email_proofs` at startup and hourly. An expired mail proof is kept until the hourly and daily send limits no longer count it (past the day it was created). This cleanup deletes nothing else; phone verification challenges remain. A failed cleanup writes one line naming the table and error code and is retried on the next run.

## Screen streams (SSE)

`/api/public/screens/:token/stream` is a long-lived `text/event-stream`. Whatever sits in front of the API must pass it through unbuffered:

- Nginx-style proxies: `proxy_buffering off` (the API also sends `X-Accel-Buffering: no`), HTTP/1.1 to the upstream. Caddy: `flush_interval -1` on that route. Cloudflare-style tunnels must not buffer `text/event-stream`.
- Idle timeouts. The Next.js `/api` rewrite and most proxies cut a connection that is silent for about 30 s, so the heartbeat must stay below that. `EVENTOUCH_SCREEN_HEARTBEAT_MS` defaults to 15000 and is clamped to 5000-25000; do not raise a proxy's idle timeout instead of keeping the heartbeat short.
- Access logs. The token is in the path of `/api/public/screens/` and of the `/display/` page URL. Do not log the full URI or referrer for those prefixes (log the route template only). The API's own request log already uses route templates. The same prefix carries one small POST (`…/press`): whoever has the address can spin the draw or roulette while that screen is showing it. After a leak, reissue the screen from the console.
- Database connections. The hub keeps one extra dedicated connection for LISTEN, outside the pool: size PostgreSQL (and a Supabase session pooler) for `PGPOOL_MAX + 1` per API process. LISTEN needs a session-mode connection; a transaction-mode pooler cannot carry it. If LISTEN is unavailable the screens still follow through the heartbeat revision check (about one heartbeat of delay), and the hub keeps trying to reconnect.
- LISTEN health. The dedicated LISTEN connection uses TCP keepalive (10 s) and a self-probe; a firewall or NAT that silently drops it is replaced within about one heartbeat plus 5 s. Board scenes are throttled to one frame per second per connection, except scheduled changes (winner reveal), which go out at their time. Clients ignore a 429 on `alive`.
- Shutdown. SIGTERM sends `bye` to every stream and closes them, so a rolling restart does not wait for screens; they reconnect after 3 s and receive the latest snapshot.

## Release and human acceptance

The automated release check reads evidence; it does not send messages, deploy, or modify a database. Copy [`ops/acceptance.example.json`](../ops/acceptance.example.json) outside the repository and have the named reviewers record only observed results. Run:

```bash
npm run ops:release:check -- --attestation /private/path/acceptance.json
```

A release record requires explicit policy review and actual operator-journey, iOS Safari/camera, Android/camera, screen-reader, printer/reader, email and message-delivery, and customer-acceptance observations. Configuration, a successful build, or synthetic audits do not satisfy those checks. Follow [provider acceptance](INTEGRATIONS.md) and [the physical-device list](../scripts/device-checklist.md).

## 현장 접수 규모와 접속 주소

2026-11-25 합성 측정(개발 컴퓨터의 Docker, 참가자 3,000명 행사 하나, 데스크 4대가 쉬지 않고 출력·입장 처리, 실제 와이파이·터널·휴대폰 제외):

| 상황 | 결과 |
|---|---|
| 도착 접수 동시 600명 | 실패 없음, 0.8초 안에 모두 응답 |
| 현장 신청 동시 150명 | 실패 없음, 95%가 9초 안, 마지막 9.6초 |
| 현장 신청 동시 300명 | 실패 없음, 95%가 21초 안. 화면 대기 한도 12초를 넘으면 참가자에게 다시 누르라고 안내하며 같은 신청으로 확인됩니다 |

2026-12-30 합성 측정(개발 컴퓨터, 데스크·TV 없이 휴대폰만, 실제 와이파이·터널 제외). 퀴즈가 열린 동안 모두가 답을 한꺼번에 눌렀을 때:

| 상황 | 결과 |
|---|---|
| 참가자 300명이 0.3초 안에 답 | 실패 없음, 마지막 사람까지 0.5초 안 |
| 참가자 1,000명이 1.5초 안에 답 | 실패 없음, 마지막 사람까지 0.5초 안. 그동안 다른 행사 화면은 0.2초 안에 응답 |

2026-12-31 합성 측정(개발 컴퓨터, 참가자 1,000명 행사 하나). 활동 기록은 누를 때마다 한 줄씩 쌓이고, 저장할 때마다 행사 전체와 함께 다시 쓰입니다:

| 활동 기록 | 입장 처리 한 건 | 입장 40건이 한꺼번에 왔을 때 마지막 한 건 |
|---|---|---|
| 없음 | 0.1초 | 2.6초 |
| 1만 줄 | 0.3초 | 12.6초 |
| 3만 줄 | 0.7초 | 31초 |

40건 모두 실패 없이 처리되고 다른 행사는 기다리지 않습니다. 지난 행사 60개가 쌓인 계정의 행사 목록은 0.02초 안에 나옵니다.

행사 데이터가 한 덩어리로 저장되므로 참가자·기록이 늘면 쓰기가 느려집니다. API 프로세스는 하나를 전제합니다(대기 줄, 접수 시도 제한, TV 연결 번호가 메모리에 있습니다). 계정 하나에 대형 행사가 많이 쌓이면 데스크가 다시 읽는 전체 데이터가 커져 응답이 느려지므로, 행사 전에 실제 데이터 규모로 확인하세요.

휴대폰 인증번호는 조직마다 한 시간에 500건까지만 나갑니다(`EVENTOUCH_VERIFY_HOURLY_CAP`, 1~100000). 남이 번호를 바꿔 가며 눌러도 문자 요금이 끝없이 나가지 않게 막는 숫자입니다. 넘으면 참가자에게 「요청이 많습니다. 잠시 후 다시 시도하세요」가 나옵니다. 신청할 때 인증번호를 받는 행사에 한 시간에 500명 넘게 몰릴 것 같으면, 신청을 열기 전에 올려 두세요.

접수의 틀린 입력 제한은 접속 주소별로도 셉니다. HTTPS 입구(터널·리버스 프록시) 뒤에서 `EVENTOUCH_WEB_TRUSTED_PROXIES`를 설정하지 않으면 모든 참가자가 한 주소로 보여, 한 사람의 반복 입력이 다른 사람의 이름·번호 접수를 10분간 막을 수 있습니다. TV 연결 번호를 내주는 횟수도 주소별로 세므로, 누군가의 반복 요청이 다른 TV가 번호를 받는 것을 막을 수 있습니다. 입구의 실제 주소를 확인해 그 주소만 신뢰하도록 설정하고, 서로 다른 회선 두 곳에서 구분되는지 확인하세요.

## Retention and deletion

Backup expiry is decided above (14 days, newest 7 kept). Retention periods for event, account, receipt, attendee and file data, deletion authority and exceptions are not approved. Until they are, do not permanently delete events, accounts, receipts, attendee data, or file bytes. The expired credential cleanup above is an exception for rows that have already expired. `npm run event:purge:review -- --org-id <organization-id> --event-id <event-id>` reports review information only; it does not purge data.

## 배포 전 점검 (2026-11-20 사고 기록)
- 호스트 디스크 여유가 5GB 아래이면 `docker build`가 Docker VM 디스크를 늘리지 못해 VM 파일시스템이 읽기 전용이 되고 컨테이너가 멈춘다. 배포 전에 `df -h`로 여유를 확인한다.
- 서버 이미지는 `Dockerfile`의 COPY 목록에 있는 `apps/web/lib/*.cjs`만 포함한다. 서버가 새로 `require`하는 공용 모듈은 `Dockerfile`과 `.github/workflows/ci.yml`의 복사 목록에 함께 추가한다. 빠지면 API가 `MODULE_NOT_FOUND`로 재시작을 반복한다.
- 데이터 안전: `docker compose -p <project> up -d --build --no-deps <service>`로 바꾸는 서비스만 교체하고 볼륨은 건드리지 않는다. 교체 전에 `pg_dump` 백업을 받는다.
