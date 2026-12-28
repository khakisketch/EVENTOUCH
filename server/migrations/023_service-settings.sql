-- 화면에서 입력하는 서비스 설정(2026-12-28: 문자·알림톡 연결). 비밀값은 서버가 암호화한 뒤에만 저장한다
-- (server/messaging-connection.js). 기존 표는 바꾸지 않는다.
CREATE TABLE service_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text REFERENCES accounts(id) ON DELETE SET NULL
);
