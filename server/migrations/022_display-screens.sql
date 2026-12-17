-- 독립 스크린 주소(토큰) 저장소와 변경 알림.
-- 스크린 설정은 event_workspaces.payload(screens, screenPublic)에 두고, 이 표에는 토큰의
-- SHA-256 해시와 해제·마지막 통신만 둔다. 원문 토큰은 어디에도 저장하지 않는다.
CREATE TABLE display_screen_tokens (
  token_hash text PRIMARY KEY,
  event_id text NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  screen_id text NOT NULL,
  generation integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  last_seen_at timestamptz,
  last_transport text CHECK (last_transport IN ('sse', 'poll'))
);

-- 스크린 하나에는 살아 있는 주소가 하나뿐이다. 재발급은 같은 트랜잭션에서 이전 것을 해제한다.
CREATE UNIQUE INDEX display_screen_tokens_active
  ON display_screen_tokens (event_id, screen_id) WHERE revoked_at IS NULL;
CREATE INDEX display_screen_tokens_event ON display_screen_tokens (event_id);

-- NOTIFY는 커밋 시점에만 전달된다. 행사 또는 작업공간이 바뀐 쓰기 경로가 이 알림을 낸다.
-- NOTIFY 채널은 데이터베이스 전체가 공유하므로(시험은 스키마마다 따로 돈다) 트리거가 속한 스키마 이름을 함께 싣는다.
-- 서버의 모든 쓰기 경로는 revision을 올리므로(UPDATE ... revision = revision + 1) 판이 안 바뀐 갱신은 알리지 않는다.
-- 스크린이 있는 행사만 알린다: 살아 있는 주소가 있거나, 이 트랜잭션에서 해제된 주소가 있으면 알린다
-- (해제를 일으킨 쓰기 자신도 열린 스트림을 닫아야 하므로 revoked_at >= transaction_timestamp()를 함께 본다).
-- 행사 삭제는 항상 알린다(주소 행이 연쇄 삭제돼도 열린 스트림은 닫혀야 한다).
CREATE FUNCTION eventouch_screen_notify() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target text;
  has_screens boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM pg_notify('eventouch_screen', TG_TABLE_SCHEMA || ':' || OLD.id);
    RETURN NULL;
  END IF;
  -- 두 표의 행 모양이 달라 필드는 분기 안에서만 읽는다(CASE 식은 두 필드를 함께 계획한다).
  IF TG_TABLE_NAME = 'events' THEN
    target := NEW.id;
  ELSE
    target := NEW.event_id;
  END IF;
  -- 표는 쓰는 세션의 search_path가 아니라 트리거가 걸린 표의 스키마에서 찾는다(search_path가 다른 세션·낡은 public 사본 방지).
  EXECUTE format(
    'SELECT EXISTS (SELECT 1 FROM %I.display_screen_tokens WHERE event_id = $1 AND (revoked_at IS NULL OR revoked_at >= transaction_timestamp()))',
    TG_TABLE_SCHEMA
  ) INTO has_screens USING target;
  IF has_screens THEN
    PERFORM pg_notify('eventouch_screen', TG_TABLE_SCHEMA || ':' || target);
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER event_workspaces_screen_notify AFTER UPDATE ON event_workspaces
  FOR EACH ROW WHEN (OLD.revision IS DISTINCT FROM NEW.revision) EXECUTE FUNCTION eventouch_screen_notify();
CREATE TRIGGER events_screen_notify AFTER UPDATE ON events
  FOR EACH ROW WHEN (OLD.revision IS DISTINCT FROM NEW.revision) EXECUTE FUNCTION eventouch_screen_notify();
CREATE TRIGGER events_screen_notify_delete AFTER DELETE ON events
  FOR EACH ROW EXECUTE FUNCTION eventouch_screen_notify();
