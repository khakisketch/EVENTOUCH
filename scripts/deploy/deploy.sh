#!/usr/bin/env bash
# EVENTOUCH 서버 배포 (테스트·운영 공용). 서버 호스트에 있는 이 저장소 checkout 안에서 실행한다.
#
#   scripts/deploy/deploy.sh test       [--ref <커밋|브랜치>] [--env-file <경로>] [--skip-backup] [--dry-run]
#   scripts/deploy/deploy.sh production --confirm-production [--ref <커밋>] [--env-file <경로>] [--dry-run]
#
# 하는 일 (docs/DEPLOY.md "테스트 서버와 운영 서버"):
#   1. 대상 커밋 확인: test = origin/develop, production = origin/main 에 포함된 커밋만.
#   2. 저장소 밖 비밀 파일(env) 확인, 디스크 여유 5GB 확인.
#   3. 실행 중인 DB가 있으면 백업(운영은 백업 실패 시 중단).
#   4. 그 커밋으로 checkout 후 API·웹 이미지만 다시 빌드·교체. DB 컨테이너와 볼륨은 건드리지 않는다.
#   5. /api/readyz 로 준비 상태 확인, 배포 기록 저장, 되돌리는 명령 출력.
#
# 하지 않는 일: `docker compose down -v`, 볼륨 삭제·초기화, DB 리셋, 강제 git reset.
set -euo pipefail

# 본문 전체를 main 함수로 감싼다: 배포 중 git checkout 이 이 파일을 바꿔도
# bash 는 이미 끝까지 읽어 둔 내용을 실행한다.
SELF="$0"
main() {
die() { echo "deploy: $*" >&2; exit 1; }
say() { echo "deploy: $*"; }

usage() {
  sed -n '2,6p' "$SELF" | sed 's/^# \{0,1\}//'
  exit "${1:-0}"
}

[ $# -ge 1 ] || usage 1
TARGET="$1"; shift
case "$TARGET" in
  test)       BRANCH=develop; DEFAULT_PROJECT=eventouch-test ;;
  production) BRANCH=main;    DEFAULT_PROJECT=eventouch-prod ;;
  -h|--help)  usage 0 ;;
  *) die "대상은 test 또는 production 이어야 합니다 (받은 값: $TARGET)" ;;
esac

REF=""
ENV_FILE="${EVENTOUCH_ENV_FILE:-$HOME/.config/eventouch/$TARGET.env}"
PROJECT="${EVENTOUCH_COMPOSE_PROJECT:-$DEFAULT_PROJECT}"
BACKUP_ROOT="${EVENTOUCH_BACKUP_ROOT:-$HOME/eventouch-backups/$TARGET}"
STATE_DIR="${EVENTOUCH_STATE_DIR:-$HOME/.local/state/eventouch}"
SKIP_BACKUP=0
CONFIRM_PRODUCTION=0
DRY_RUN=0
SKIP_FETCH=0
MIN_FREE_KB=$((5 * 1024 * 1024))

while [ $# -gt 0 ]; do
  case "$1" in
    --ref) REF="${2:?--ref 값이 필요합니다}"; shift 2 ;;
    --env-file) ENV_FILE="${2:?--env-file 값이 필요합니다}"; shift 2 ;;
    --project) PROJECT="${2:?--project 값이 필요합니다}"; shift 2 ;;
    --skip-backup) SKIP_BACKUP=1; shift ;;
    --confirm-production) CONFIRM_PRODUCTION=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --no-fetch) SKIP_FETCH=1; shift ;;   # 테스트·오프라인 점검용
    -h|--help) usage 0 ;;
    *) die "알 수 없는 옵션: $1" ;;
  esac
done

run() {
  if [ "$DRY_RUN" = 1 ]; then printf 'DRY-RUN:'; printf ' %q' "$@"; printf '\n'; else "$@"; fi
}

if [ "$TARGET" = production ]; then
  [ "$CONFIRM_PRODUCTION" = 1 ] || die "운영 배포는 --confirm-production 이 필요합니다 (릴리스 PR 승인 후에만 실행)"
  [ "$SKIP_BACKUP" = 0 ] || die "운영 배포에서는 --skip-backup 을 쓸 수 없습니다"
fi
case "$PROJECT" in *[!a-z0-9_-]*|'') die "compose 프로젝트 이름이 올바르지 않습니다: $PROJECT" ;; esac

REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || die "저장소 checkout 안에서 실행하세요"
cd "$REPO_ROOT"

# --- 비밀 파일: 저장소 밖, 필수 값 존재 -------------------------------------
[ -f "$ENV_FILE" ] || die "환경 파일이 없습니다: $ENV_FILE (ops/$TARGET.env.example 을 복사해 저장소 밖에 만드세요)"
ENV_REAL="$(cd "$(dirname "$ENV_FILE")" && pwd -P)/$(basename "$ENV_FILE")"
case "$ENV_REAL" in "$(pwd -P)"/*) die "환경 파일을 저장소 안에 두지 마세요: $ENV_REAL" ;; esac
for key in POSTGRES_PASSWORD ADMIN_EMAIL ADMIN_PASSWORD; do
  grep -Eq "^${key}=.+" "$ENV_FILE" || die "환경 파일에 $key 값이 없습니다"
done
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) ;;
  *)
    mode="$(stat -c '%a' "$ENV_FILE" 2>/dev/null || stat -f '%Lp' "$ENV_FILE" 2>/dev/null || echo '')"
    case "$mode" in *[1-7]) say "경고: $ENV_FILE 을 다른 사용자가 읽을 수 있습니다 (chmod 600 권장)" ;; esac
    ;;
esac
env_value() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1; }
HOST_PORT_RAW="$(env_value HOST_PORT)"; HOST_PORT_RAW="${HOST_PORT_RAW:-8777}"
WEB_PORT="${HOST_PORT_RAW##*:}"
case "$WEB_PORT" in ''|*[!0-9]*) die "HOST_PORT 값을 해석할 수 없습니다: $HOST_PORT_RAW" ;; esac

# --- 대상 커밋 --------------------------------------------------------------
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "서버 checkout 에 커밋되지 않은 변경이 있습니다. 정리한 뒤 다시 실행하세요"
if [ "$SKIP_FETCH" = 0 ]; then run git fetch --prune origin; fi
REF="${REF:-origin/$BRANCH}"
SHA="$(git rev-parse --verify "$REF^{commit}" 2>/dev/null)" || die "커밋을 찾을 수 없습니다: $REF"
if ! git merge-base --is-ancestor "$SHA" "origin/$BRANCH" 2>/dev/null; then
  if [ "$TARGET" = production ]; then
    die "운영에는 origin/main 에 합쳐진 커밋만 배포합니다 ($SHA 는 아님)"
  fi
  say "경고: $SHA 는 origin/develop 에 아직 없습니다. 테스트 서버에 기능 브랜치를 올리는 중입니다"
fi
REVISION="$(git rev-parse --short=12 "$SHA")"
PREVIOUS="$(cat "$STATE_DIR/$PROJECT.revision" 2>/dev/null || echo '')"
say "대상: $TARGET  프로젝트: $PROJECT  커밋: $REVISION  (이전: ${PREVIOUS:-없음})"

# --- 디스크 여유 (2026-11-20 사고: 5GB 미만이면 빌드 중 VM이 읽기 전용이 됨) --------
DOCKER_ROOT="$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || echo /)"
[ -d "$DOCKER_ROOT" ] || DOCKER_ROOT=/
FREE_KB="$(df -Pk "$DOCKER_ROOT" | awk 'NR==2 {print $4}')"
if [ -n "$FREE_KB" ] && [ "$FREE_KB" -lt "$MIN_FREE_KB" ]; then
  die "Docker 디스크 여유가 5GB 미만입니다 ($((FREE_KB / 1024))MB). 공간을 확보한 뒤 배포하세요"
fi

COMPOSE=(docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f docker-compose.yml)

# --- 백업 ---------------------------------------------------------------------
DB_RUNNING="$("${COMPOSE[@]}" ps -q db 2>/dev/null || true)"
if [ -n "$DB_RUNNING" ] && [ "$SKIP_BACKUP" = 0 ]; then
  run mkdir -p "$BACKUP_ROOT"
  if command -v node >/dev/null 2>&1 && node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
    say "DB·파일 백업: $BACKUP_ROOT"
    run node scripts/backup.cjs --project "$PROJECT" --out "$BACKUP_ROOT/$PROJECT-$(date +%Y%m%dT%H%M%S)" \
      || { [ "$TARGET" = production ] && die "백업 실패 — 운영 배포를 중단합니다"; say "경고: 백업 실패 (테스트 서버라 계속 진행)"; }
  else
    DUMP="$BACKUP_ROOT/$PROJECT-db-$(date +%Y%m%dT%H%M%S).dump"
    say "Node 24 가 없어 DB만 백업합니다(업로드 파일은 포함되지 않음): $DUMP"
    if [ "$DRY_RUN" = 1 ]; then
      echo "DRY-RUN: ${COMPOSE[*]} exec -T db pg_dump -Fc > $DUMP"
    elif ! "${COMPOSE[@]}" exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$DUMP"; then
      rm -f "$DUMP"
      [ "$TARGET" = production ] && die "백업 실패 — 운영 배포를 중단합니다"
      say "경고: 백업 실패 (테스트 서버라 계속 진행)"
    fi
  fi
fi

# --- 교체: API·웹만 다시 빌드. DB 와 볼륨은 그대로 ----------------------------------
run git checkout --quiet --detach "$SHA"
export EVENTOUCH_BUILD_REVISION="$REVISION"
run "${COMPOSE[@]}" config --quiet
run "${COMPOSE[@]}" up -d --wait db
run "${COMPOSE[@]}" build eventouch web
run "${COMPOSE[@]}" up -d --no-deps --wait --wait-timeout 300 eventouch web

# --- 준비 상태 확인 -------------------------------------------------------------
if [ "$DRY_RUN" = 0 ]; then
  ok=0
  for _ in $(seq 1 60); do
    if curl -fsS -o /dev/null "http://127.0.0.1:$WEB_PORT/api/readyz"; then ok=1; break; fi
    sleep 5
  done
  if [ "$ok" != 1 ]; then
    "${COMPOSE[@]}" logs --tail 80 eventouch web >&2 || true
    die "준비 상태 확인 실패. 이전 버전으로 되돌리려면: scripts/deploy/deploy.sh $TARGET --ref ${PREVIOUS:-<이전 커밋>}$([ "$TARGET" = production ] && echo ' --confirm-production')"
  fi
  mkdir -p "$STATE_DIR"
  echo "$REVISION" > "$STATE_DIR/$PROJECT.revision"
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $TARGET $REVISION ${PREVIOUS:--}" >> "$STATE_DIR/$PROJECT.history"
fi

say "완료: $TARGET = $REVISION (http://127.0.0.1:$WEB_PORT)"
if [ -n "$PREVIOUS" ]; then
  say "되돌리기: scripts/deploy/deploy.sh $TARGET --ref $PREVIOUS$([ "$TARGET" = production ] && echo ' --confirm-production')"
fi
}

main "$@"
