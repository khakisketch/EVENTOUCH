'use strict';

const { Pool, Client } = require('pg');

const { databaseConnectionOptions } = require('./database-config');

const STATEMENT_CANCELED = '57014';

// 반쯤 죽은 연결(방화벽·NAT가 조용히 끊음)을 OS가 알아채도록 유휴 연결에 TCP keepalive를 건다. 허브는 별도로 자기 NOTIFY 탐침도 쓴다.
const LISTEN_KEEPALIVE_DELAY_MS = 10000;
const LISTEN_BACKOFF_MIN_MS = 1000;
const LISTEN_BACKOFF_MAX_MS = 30000;

function createDatabase({ connectionString, PoolClass = Pool, ClientClass = Client, env = process.env, apiLimits = false } = {}) {
  const pool = new PoolClass(databaseConnectionOptions({ connectionString, env, apiLimits }));
  let closed = false;
  // LISTEN은 풀에서 빌린 연결이 아니라 전용 연결 하나로 한다(풀 연결은 반납되고 재사용되므로).
  const listeners = new Set();

  if (typeof pool.on === 'function') {
    pool.on('error', (error) => {
      const code = error && error.code ? ` (${error.code})` : '';
      process.stderr.write(`[eventouch] idle PostgreSQL connection error${code}\n`);
    });
    // 풀은 연결을 빌려주는 순간 제 청취자를 떼고, 빌린 쪽은 한 박자 뒤(await)에야 제 것을 붙인다. 사람이 몰려 연결을 기다리는 동안
    // PostgreSQL이 다시 시작되면 바로 그 사이에 끊김이 도착해 듣는 이가 없고, 그러면 서버가 통째로 꺼진다. 그래서 연결마다 늘 하나를 둔다.
    // 끊긴 연결의 다음 질의는 실패로 끝나므로 숨겨지는 오류는 없다.
    pool.on('connect', (client) => { client.on('error', () => {}); });
  }

  const database = {
    pool,
    query(text, values = []) {
      if (closed) return Promise.reject(new Error('데이터베이스 연결이 종료되었습니다'));
      return pool.query(text, values);
    },
    async transaction(fn) {
      if (closed) throw new Error('데이터베이스 연결이 종료되었습니다');
      if (typeof fn !== 'function') throw new TypeError('transaction callback is required');
      const client = await pool.connect();
      let began = false;
      let committing = false;
      // A canceled statement or a lost session stays the reported failure even
      // when the callback rewrote it (for example into a 403): callers must see
      // an unconfirmed failure, never a business refusal.
      let cause = null;
      const lostSession = (error) => { cause = cause || error; };
      // FATAL ends the session (PostgreSQL restarting, for example): the same holds for it.
      const canceledStatement = (error) => { if (error && (error.code === STATEMENT_CANCELED || error.severity === 'FATAL')) lostSession(error); };
      // pg emits an error on a checked-out client when the server ends the
      // session (idle-in-transaction limit); unheard, it would end the process.
      client.on?.('error', lostSession);
      client.connection?.on('errorMessage', canceledStatement);
      try {
        await client.query('BEGIN');
        began = true;
        const result = await fn(client);
        committing = true;
        const committed = await client.query('COMMIT');
        began = false;
        // PostgreSQL answers COMMIT with ROLLBACK, not an error, when an earlier
        // statement failed and the callback swallowed it. Nothing was saved.
        if (committed?.command === 'ROLLBACK') {
          committing = false;
          throw Object.assign(new Error('트랜잭션이 취소되었습니다'), { code: '25P02' });
        }
        return result;
      } catch (thrown) {
        const error = cause || thrown;
        // A lost COMMIT reply is not proof of rollback. File compensation
        // must retain bytes until the original receipt can be reconciled.
        if (committing) Object.defineProperty(error, 'transactionOutcome', { value: 'unknown', configurable: true });
        if (began) {
          try {
            await client.query('ROLLBACK');
          } catch (rollbackError) {
            // Preserve the original failure; callers must not receive driver details.
          }
        }
        throw error;
      } finally {
        client.connection?.removeListener('errorMessage', canceledStatement);
        client.removeListener?.('error', lostSession);
        client.release();
      }
    },
    // 전용 연결로 LISTEN한다. 끊기면 1~30초 백오프로 다시 붙고, 붙을 때마다 onUp을 부른다.
    // NOTIFY는 끊긴 동안 전달되지 않으므로 onUp을 받은 쪽이 상태를 다시 읽어야 한다.
    // 반환: { close(), connected }. database.close()도 이 연결을 닫는다.
    listen(channel, onMessage, { onUp, onDown, backoffMinMs = LISTEN_BACKOFF_MIN_MS, backoffMaxMs = LISTEN_BACKOFF_MAX_MS } = {}) {
      if (closed) throw new Error('데이터베이스 연결이 종료되었습니다');
      if (!/^[a-z_][a-z0-9_]{0,62}$/.test(String(channel))) throw new TypeError('LISTEN 채널 이름을 확인하세요');
      if (typeof onMessage !== 'function') throw new TypeError('LISTEN 콜백이 필요합니다');
      let stopped = false;
      let client = null;
      let connected = false;
      let timer = null;
      let attempt = 0;
      const handle = {
        get connected() { return connected; },
        // 이 LISTEN 연결 자신으로 NOTIFY한다. 같은 세션은 자기 알림을 받으므로 연결이 살아 있는지 풀과 무관하게 잴 수 있다.
        // 연결이 반쯤 죽었으면 이 질의는 끝나지 않고, 호출자의 시간 초과가 판정한다.
        async notify(payload) {
          const current = client;
          if (!current || !connected) throw new Error('LISTEN 연결이 없습니다');
          await current.query('SELECT pg_notify($1, $2)', [channel, String(payload)]);
        },
        // 시험·진단용: 지금 연결을 끊어 재연결 경로를 태운다(스스로 다시 붙는다).
        drop() {
          const current = client;
          if (current && current.connection && current.connection.stream) current.connection.stream.destroy();
        },
        async close() {
          if (stopped) return;
          stopped = true;
          listeners.delete(handle);
          if (timer) clearTimeout(timer);
          timer = null;
          const current = client;
          client = null;
          connected = false;
          if (current) {
            current.removeAllListeners('notification');
            current.removeAllListeners('end');
            // 닫는 도중의 오류는 이미 의미가 없다.
            current.on('error', () => {});
            try { await current.end(); } catch (error) { /* 이미 끊긴 연결 */ }
          }
        },
      };
      const down = () => {
        const wasUp = connected;
        connected = false;
        if (wasUp && typeof onDown === 'function') {
          try { onDown(); } catch (error) { /* 상태 알림 실패는 재연결을 막지 않는다 */ }
        }
      };
      const schedule = () => {
        if (stopped || timer) return;
        const delay = Math.min(backoffMaxMs, backoffMinMs * 2 ** Math.min(attempt, 10));
        attempt += 1;
        timer = setTimeout(() => { timer = null; connect(); }, delay);
        timer.unref?.();
      };
      const connect = async () => {
        if (stopped) return;
        const next = new ClientClass({ ...databaseConnectionOptions({ connectionString, env, apiLimits: false }), keepAlive: true, keepAliveInitialDelayMillis: LISTEN_KEEPALIVE_DELAY_MS });
        let lost = false;
        const lose = () => {
          if (lost) return;
          lost = true;
          if (client === next) client = null;
          next.removeAllListeners('notification');
          down();
          next.end?.().catch?.(() => {});
          schedule();
        };
        next.on('error', lose);
        next.on('end', lose);
        next.on('notification', (message) => {
          if (stopped || message.channel !== channel) return;
          try { onMessage(String(message.payload || '')); } catch (error) { /* 수신 처리 오류가 연결을 끊지 않는다 */ }
        });
        try {
          await next.connect();
          if (stopped) { lost = true; next.removeAllListeners('end'); await next.end().catch(() => {}); return; }
          await next.query(`LISTEN ${channel}`);
          if (stopped) { lost = true; next.removeAllListeners('end'); await next.end().catch(() => {}); return; }
          client = next;
          connected = true;
          attempt = 0;
          if (typeof onUp === 'function') {
            try { onUp(); } catch (error) { /* 상태 알림 실패는 연결을 끊지 않는다 */ }
          }
        } catch (error) {
          lose();
        }
      };
      listeners.add(handle);
      connect();
      return handle;
    },
    async migrate() {
      if (closed) throw new Error('데이터베이스 연결이 종료되었습니다');
      // migrate.js requires this file back for its CLI entry point. Requiring
      // it from here would observe a half-initialised module depending on
      // which entry point ran first, so the require stays inside the call
      // that actually needs it — by then this module is fully initialised.
      const { runMigrations } = require('./migrate');
      if (typeof runMigrations !== 'function') {
        throw new Error('마이그레이션을 실행할 수 없습니다');
      }
      return runMigrations(database);
    },
    async close() {
      if (closed) return;
      closed = true;
      await Promise.all([...listeners].map((listener) => listener.close()));
      await pool.end();
    },
  };
  return database;
}

module.exports = { createDatabase };
