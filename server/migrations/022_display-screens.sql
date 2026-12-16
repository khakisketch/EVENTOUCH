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

-- NOTIFY는 커밋 시점에만 전달된다. 행사 또는 작업공간이 바뀐 모든 쓰기 경로가 이 알림을 낸다.
-- NOTIFY 채널은 데이터베이스 전체가 공유하므로(시험은 스키마마다 따로 돈다) 스키마 이름을 함께 싣는다.
CREATE FUNCTION eventouch_screen_notify() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- 두 표의 행 모양이 달라 필드는 분기 안에서만 읽는다(CASE 식은 두 필드를 함께 계획한다).
  IF TG_TABLE_NAME = 'events' THEN
    PERFORM pg_notify('eventouch_screen', current_schema() || ':' || NEW.id);
  ELSE
    PERFORM pg_notify('eventouch_screen', current_schema() || ':' || NEW.event_id);
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER event_workspaces_screen_notify AFTER UPDATE ON event_workspaces
  FOR EACH ROW EXECUTE FUNCTION eventouch_screen_notify();
CREATE TRIGGER events_screen_notify AFTER UPDATE ON events
  FOR EACH ROW EXECUTE FUNCTION eventouch_screen_notify();
