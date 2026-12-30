'use strict';
const { createFileStorage } = require('./file-storage');
const crypto = require('node:crypto');
const { createAccess } = require('./access');
const { createPublicEvents } = require('./public-events');
const { inspectImage } = require('./image-metadata');
const { bodyImageIds } = require('./rich-text');
const { createAttemptWindow } = require('./attempt-window');
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const TYPES = new Set(['image/png','image/jpeg','image/webp','application/pdf']);
const ID = /^[A-Za-z0-9_-]{1,160}$/;
function failure(status, message, code) { return Object.assign(new Error(message), {status}, code ? {code} : null); }
// 장면 하나에 놓인 그림: 배경과 사진 요소.
const sceneImages = (scenes) => (Array.isArray(scenes) ? scenes : []).flatMap(scene =>
  scene ? [scene.image, ...(Array.isArray(scene.elements) ? scene.elements.map(element => element && element.imageRef) : [])] : []);
function fileRef(row) {
  return {fileId:row.id, name:row.original_name, type:row.content_type, size:Number(row.size_bytes),
    ...(row.width_px && row.height_px ? {width:row.width_px,height:row.height_px} : {})};
}
function createFileService(database, { storageDir, fileStorage, env = process.env } = {}) {
  const storage = fileStorage || createFileStorage({ storageDir, env });
  // One phone must not fill the disk: more than anyone photographs in ten minutes.
  const guestUploads = createAttemptWindow(100);
  // Scope boundary pre-receipt (identity/org/event). Grant verdicts
  // (access.authorize) run post-receipt in upload paths so a committed upload
  // retried after a permission change still replays its receipt.
  async function authorizeScope(client, account, eventId, forWrite = true) {
    const { resolveEventAuthority, resolveActorOrg } = require('./tenancy');
    try {
      if (eventId) return await resolveEventAuthority(client, account, eventId, { requireHeaders: forWrite });
      return await resolveActorOrg(client, account, { requireHeaders: forWrite });
    } catch (error) {
      if (!error.status) throw error; // 거절에는 늘 번호가 있다. 데이터베이스가 낸 오류를 권한 탓으로 돌리지 않는다.
      throw failure(error.status, error.message || '권한을 확인하세요', error.code);
    }
  }
  async function authorizeGrants(client, account, eventId, command) {
    await createAccess(client).authorize({account,eventId,command});
    const event = await client.query('SELECT payload FROM events WHERE id=$1 LIMIT 1 FOR SHARE',[eventId]);
    if (!event.rowCount) throw failure(404,'행사를 찾을 수 없습니다');
    if (command === 'file.upload' && event.rows[0].payload.stage === 'ARCHIVED') throw failure(409,'보관된 행사는 수정할 수 없습니다');
  }
  async function authorize(client, account, eventId, command) {
    const org = await authorizeScope(client, account, eventId);
    await authorizeGrants(client, account, eventId, command);
    return org;
  }
  async function upload({account,eventId,commandId,name,contentType,bytes}) {
    if (!ID.test(String(commandId || ''))) throw failure(400,'요청을 확인하지 못했습니다. 화면을 새로 고친 뒤 다시 시도하세요');
    if (typeof name !== 'string' || !name.trim() || name.length > 200 || /[\/\\\x00-\x1f\x7f]/.test(name) || name.includes('..')) throw failure(400,'파일 이름을 확인하세요');
    if (!TYPES.has(contentType) || !Buffer.isBuffer(bytes) || !bytes.length) throw failure(400,'파일 형식을 확인하세요');
    if (bytes.length > MAX_FILE_BYTES) throw failure(413,'파일이 너무 큽니다');
    const dimensions = contentType.startsWith('image/') ? inspectImage(bytes,contentType) : null;
    if (contentType === 'application/pdf' && bytes.subarray(0,5).toString('ascii') !== '%PDF-') throw failure(400,'PDF 형식을 확인하세요');
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify([eventId,account && account.id,name,contentType])).update(bytes).digest('hex');
    let ownedObject;
    try {
      return await database.transaction(async client => {
        const org = await authorizeScope(client,account,eventId);
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[commandId]);
        const receipt = await client.query('SELECT event_id,actor_id,org_id,result FROM command_receipts WHERE command_id=$1',[commandId]);
        if (receipt.rowCount) {
          const r = receipt.rows[0];
          const { checkReceiptScope } = require('./tenancy');
          try {
            checkReceiptScope(r, org.orgId);
          } catch (scopeError) {
            throw failure(409,'같은 업로드 요청이 이미 다른 파일로 처리되었습니다. 화면을 새로 고친 뒤 다시 올려 주세요', scopeError.code);
          }
          if (r.event_id !== eventId || r.actor_id !== account.id || r.result.command !== 'file.upload' || r.result.fingerprint !== fingerprint) throw failure(409,'같은 업로드 요청이 이미 다른 파일로 처리되었습니다. 화면을 새로 고친 뒤 다시 올려 주세요');
          return {file:r.result.file,replayed:true};
        }
        await authorizeGrants(client,account,eventId,'file.upload');
        const id = `file-${crypto.randomUUID()}`;
        ownedObject = await storage.put(id,bytes);
        const row = await client.query(`INSERT INTO stored_files (id,event_id,storage_key,original_name,content_type,size_bytes,created_by,width_px,height_px)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [id,eventId,id,name,contentType,bytes.length,account.id,dimensions && dimensions.width,dimensions && dimensions.height]);
        const file = fileRef(row.rows[0]);
        await client.query('INSERT INTO command_receipts (command_id,event_id,actor_id,org_id,result) VALUES ($1,$2,$3,$4,$5::jsonb)',
          [commandId,eventId,account.id,org.orgId,JSON.stringify({command:'file.upload',fingerprint,file})]);
        return {file,replayed:false};
      });
    } catch (error) {
      if (ownedObject && error.transactionOutcome !== 'unknown') await ownedObject.rollback().catch(() => {});
      throw error;
    }
  }
  // Ticket-authorized attendee upload (currently the photo feature). The
  // ticket bearer comes from the attendee link; the file is scoped to the
  // participant and to the photo feature limits.
  async function uploadGuest({slug,token,commandId,name,contentType,bytes}) {
    if (!ID.test(String(commandId || ''))) throw failure(400,'요청을 확인하지 못했습니다. 화면을 새로 고친 뒤 다시 시도하세요');
    if (typeof name !== 'string' || !name.trim() || name.length > 200 || /[\/\\\x00-\x1f\x7f]/.test(name) || name.includes('..')) throw failure(400,'파일 이름을 확인하세요');
    if (!['image/png','image/jpeg','image/webp'].includes(contentType)) throw failure(400,'사진 형식을 확인하세요');
    if (!Buffer.isBuffer(bytes) || !bytes.length) throw failure(400,'사진 형식을 확인하세요');
    if (bytes.length > 600000) throw failure(413,'600KB 이하 사진을 올려주세요');
    const projection = await createPublicEvents(database).loadTicket(String(slug || ''),String(token || ''));
    if (!projection) throw failure(401,'티켓 링크를 확인하세요');
    const { event, participant } = projection;
    if (!Array.isArray(event.features) || !event.features.includes('photo')) throw failure(403,'사진 기능을 사용하지 않습니다');
    if (!participant || String(participant.status).toUpperCase() !== 'APPROVED') throw failure(403,'참가 확정 후 사진을 공유할 수 있습니다');
    if (!['READY','LIVE','ENDED'].includes(String(event.stage || '').toUpperCase())) throw failure(409,'현재 사진을 공유할 수 없습니다');
    const eventId = String(event.id);
    const dimensions = inspectImage(bytes,contentType);
    const actorId = String(participant.id);
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify([eventId,`participant:${actorId}`,name,contentType])).update(bytes).digest('hex');
    let ownedObject;
    try {
      return await database.transaction(async client => {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[commandId]);
        const eventOrg = await client.query('SELECT org_id FROM events WHERE id=$1 LIMIT 1', [eventId]);
        const eventOrgId = eventOrg.rows[0] ? eventOrg.rows[0].org_id : null;
        const receipt = await client.query('SELECT event_id,actor_id,org_id,result FROM command_receipts WHERE command_id=$1',[commandId]);
        if (receipt.rowCount) {
          const r = receipt.rows[0];
          const { checkReceiptScope } = require('./tenancy');
          try {
            checkReceiptScope(r, eventOrgId || undefined);
          } catch (scopeError) {
            throw failure(409,'같은 업로드 요청이 이미 다른 파일로 처리되었습니다. 화면을 새로 고친 뒤 다시 올려 주세요', scopeError.code);
          }
          if (String(r.event_id) !== eventId || r.actor_id != null || r.result.command !== 'file.upload.guest' || r.result.participantId !== actorId || r.result.fingerprint !== fingerprint) throw failure(409,'같은 업로드 요청이 이미 다른 파일로 처리되었습니다. 화면을 새로 고친 뒤 다시 올려 주세요');
          return {file:r.result.file,replayed:true};
        }
        if (guestUploads.full(`${eventId}|${actorId}`)) throw failure(429,'짧은 시간에 사진을 너무 많이 올렸습니다. 10분 뒤에 다시 올려 주세요');
        guestUploads.add(`${eventId}|${actorId}`);
        const id = `file-${crypto.randomUUID()}`;
        ownedObject = await storage.put(id,bytes);
        const row = await client.query(`INSERT INTO stored_files (id,event_id,storage_key,original_name,content_type,size_bytes,created_by,width_px,height_px)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [id,eventId,id,name,contentType,bytes.length,null,dimensions && dimensions.width,dimensions && dimensions.height]);
        const file = fileRef(row.rows[0]);
        await client.query('INSERT INTO command_receipts (command_id,event_id,actor_id,org_id,result) VALUES ($1,$2,$3,$4,$5::jsonb)',
          [commandId,eventId,null,eventOrgId,JSON.stringify({command:'file.upload.guest',fingerprint,participantId:actorId,file})]);
        return {file,replayed:false};
      });
    } catch (error) {
      if (ownedObject && error.transactionOutcome !== 'unknown') await ownedObject.rollback().catch(() => {});
      throw error;
    }
  }
  async function stored(eventId,fileId) {
    if (!ID.test(String(fileId || ''))) throw failure(404,'파일을 찾을 수 없습니다');
    const row = (await database.query('SELECT * FROM stored_files WHERE id=$1 AND event_id=$2 AND deleted_at IS NULL',[fileId,eventId])).rows[0];
    if (!row) throw failure(404,'파일을 찾을 수 없습니다');
    await storage.inspect(row.storage_key,Number(row.size_bytes));
    return {...fileRef(row),openReadStream:() => storage.openReadStream(row.storage_key,Number(row.size_bytes))};
  }
  async function readOperator({account,eventId,fileId}) {
    const org = await authorizeScope(database,account,eventId,false);
    await authorizeGrants(database,account,eventId,'file.read');
    void org;
    return stored(eventId,fileId);
  }
  // Organization-level client files (logos, registration documents). The
  // access check carries no event, so only AGENCY passes — the same rule as
  // the client records themselves. Files are capped at 600KB like the other
  // operator-side consumers; throughput files do not need 8MB.
  const CLIENT_TYPES = new Set(['image/png','image/jpeg','image/webp','application/pdf']);
  const MAX_CLIENT_FILE_BYTES = 600000;
  async function authorizeAgency(client, account, forWrite = true) {
    const { resolveActorOrg } = require('./tenancy');
    if (!account || !account.id) throw failure(401, '로그인이 필요합니다');
    const idResult = await client.query('SELECT id FROM accounts WHERE id = $1 AND active = true LIMIT 1', [account.id]);
    if (!idResult.rowCount) throw failure(401, '로그인이 필요합니다');
    let org;
    try {
      org = await resolveActorOrg(client, account, { requireHeaders: forWrite });
    } catch (error) {
      if (!error.status) throw error; // 거절에는 늘 번호가 있다. 데이터베이스가 낸 오류를 권한 탓으로 돌리지 않는다.
      throw failure(error.status, error.message || '권한을 확인하세요', error.code);
    }
    if (org.role !== 'AGENCY') throw failure(403, '고객사 관리 권한을 확인하세요');
    return org;
  }
  async function uploadClientFile({account,clientId,commandId,name,contentType,bytes}) {
    if (!ID.test(String(commandId || ''))) throw failure(400,'요청을 확인하지 못했습니다. 화면을 새로 고친 뒤 다시 시도하세요');
    if (typeof name !== 'string' || !name.trim() || name.length > 200 || /[\/\\\x00-\x1f\x7f]/.test(name) || name.includes('..')) throw failure(400,'파일 이름을 확인하세요');
    if (!CLIENT_TYPES.has(contentType) || !Buffer.isBuffer(bytes) || !bytes.length) throw failure(400,'파일 형식을 확인하세요');
    if (bytes.length > MAX_CLIENT_FILE_BYTES) throw failure(413,'600KB 이하 파일을 올려주세요');
    const dimensions = contentType.startsWith('image/') ? inspectImage(bytes,contentType) : null;
    if (contentType === 'application/pdf' && bytes.subarray(0,5).toString('ascii') !== '%PDF-') throw failure(400,'PDF 형식을 확인하세요');
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify([`client:${clientId}`,account && account.id,name,contentType])).update(bytes).digest('hex');
    let ownedObject;
    try {
      return await database.transaction(async client => {
        const org = await authorizeScope(client,account,null);
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[commandId]);
        const receipt = await client.query('SELECT actor_id,org_id,result FROM command_receipts WHERE command_id=$1',[commandId]);
        if (receipt.rowCount) {
          const r = receipt.rows[0];
          const { checkReceiptScope } = require('./tenancy');
          try {
            checkReceiptScope(r, org.orgId);
          } catch (scopeError) {
            throw failure(409,'같은 업로드 요청이 이미 다른 파일로 처리되었습니다. 화면을 새로 고친 뒤 다시 올려 주세요', scopeError.code);
          }
          if (r.actor_id !== account.id || r.result.command !== 'clientfile.upload' || r.result.fingerprint !== fingerprint) throw failure(409,'같은 업로드 요청이 이미 다른 파일로 처리되었습니다. 화면을 새로 고친 뒤 다시 올려 주세요');
          return {file:r.result.file,replayed:true};
        }
        if (org.role !== 'AGENCY') throw failure(403, '고객사 관리 권한을 확인하세요');
        const target = await client.query('SELECT id FROM clients WHERE id=$1 AND org_id=$2 LIMIT 1 FOR SHARE',[String(clientId || ''), org.orgId]);
        if (!target.rowCount) throw failure(404,'고객사를 찾을 수 없습니다');
        const id = `file-${crypto.randomUUID()}`;
        ownedObject = await storage.put(id,bytes);
        const row = await client.query(`INSERT INTO stored_files (id,event_id,client_id,storage_key,original_name,content_type,size_bytes,created_by,width_px,height_px)
          VALUES ($1,NULL,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [id,String(clientId),id,name,contentType,bytes.length,account.id,dimensions && dimensions.width,dimensions && dimensions.height]);
        const file = fileRef(row.rows[0]);
        await client.query('INSERT INTO command_receipts (command_id,event_id,actor_id,org_id,result) VALUES ($1,NULL,$2,$3,$4::jsonb)',
          [commandId,account.id,org.orgId,JSON.stringify({command:'clientfile.upload',fingerprint,file})]);
        return {file,replayed:false};
      });
    } catch (error) {
      if (ownedObject && error.transactionOutcome !== 'unknown') await ownedObject.rollback().catch(() => {});
      throw error;
    }
  }
  async function readClientFile({account,clientId,fileId}) {
    if (!ID.test(String(fileId || ''))) throw failure(404,'파일을 찾을 수 없습니다');
    const row = (await database.query(
      `SELECT f.* FROM stored_files f JOIN clients c ON c.id = f.client_id
       WHERE f.id=$1 AND f.client_id=$2 AND f.deleted_at IS NULL`,[fileId,String(clientId || '')])).rows[0];
    if (!row) throw failure(404,'파일을 찾을 수 없습니다');
    const org = await database.transaction(async client => authorizeAgency(client,account,false));
    const owner = await database.query('SELECT org_id FROM clients WHERE id=$1 LIMIT 1', [String(clientId || '')]);
    if (!owner.rowCount || String(owner.rows[0].org_id || '') !== String(org.orgId)) {
      throw failure(404,'파일을 찾을 수 없습니다');
    }
    await storage.inspect(row.storage_key,Number(row.size_bytes));
    return {...fileRef(row),openReadStream:() => storage.openReadStream(row.storage_key,Number(row.size_bytes))};
  }
  async function readPublic({slug,fileId}) {
    const publicEvents = createPublicEvents(database);
    const projection = await publicEvents.loadPublicEvent(slug);
    if (!projection) throw failure(404,'파일을 찾을 수 없습니다');
    const ws = projection.workspace;
    const refs = [ws.branding.logo,ws.branding.keyvisual,
      ...ws.program.map(p => p.attachment), ...ws.program.map(p => p.image), ...ws.photos.map(p => p.image),
      // Pictures placed in published notice bodies (only published notices are projected).
      ...ws.notices.flatMap(n => bodyImageIds(n.body).map(fileId => ({ fileId }))),
      ...(ws.venue && ws.venue.map ? [ws.venue.map.image] : []),
      ...(ws.boothMap && ws.boothMap.published ? [ws.boothMap.published.image] : []),
      ...(ws.drawStyle && ws.drawStyle.bgImage ? [ws.drawStyle.bgImage] : []),
      // 대형 화면에 올린 장면의 그림(올리지 않은 장면은 투영에 없다).
      ...sceneImages(ws.scenes),
      // 라이브 화면 꾸미기의 로고·배경 그림(행사 기본과 프로그램별).
      ...(ws.liveStyle ? [ws.liveStyle.default, ...Object.values(ws.liveStyle.programs || {})].flatMap(style => style ? [style.logo, style.bgImage] : []) : []),
      // Booth stamp images (the projection only carries them while stamps are on).
      ...ws.booths.map(b => b && b.stampImage),
      ...(ws.timetable ? [ws.timetable.image] : [])];
    const open = (list) => list.some(ref => ref && ref.fileId === fileId);
    // 연결한 TV 한 대에만 띄운 장면은 투영에 없으므로, 앞에서 찾지 못했을 때만 따로 본다.
    if (!open(refs) && !open(sceneImages(await publicEvents.loadTvScenes(slug)))) throw failure(404,'파일을 찾을 수 없습니다');
    return stored(projection.event.id,fileId);
  }
  // Deletion has two steps because the bytes live outside the database: a
  // command marks the row (serving stops at once) and this job unlinks the
  // bytes, then records that it did. A crash between the two leaves a marked
  // row, which the next run picks up — so the retry path is the job itself.
  async function purgeDeletedFiles({ limit = 100, write = (line) => process.stderr.write(line) } = {}) {
    const rows = (await database.query(
      `SELECT id, storage_key FROM stored_files
        WHERE deleted_at IS NOT NULL AND bytes_purged_at IS NULL
        ORDER BY deleted_at LIMIT $1`,
      [limit]
    )).rows;
    const purged = [];
    for (const row of rows) {
      try {
        await storage.remove(row.storage_key);
        purged.push(String(row.id));
      } catch (error) {
        const code = /^[A-Za-z0-9_]{1,64}$/.test(String(error?.code || '')) ? ` (${error.code})` : '';
        write(`[eventouch] file purge failed for one file${code}\n`);
      }
    }
    if (purged.length) {
      await database.query(
        'UPDATE stored_files SET bytes_purged_at = now() WHERE id = ANY($1::text[]) AND bytes_purged_at IS NULL',
        [purged]
      );
    }
    return { considered: rows.length, purged: purged.length };
  }
  // After an event is deleted its stored_files rows are gone; remove the bodies too. Best effort: a failure leaves an
  // unreachable object (no row points to it) and is counted, not thrown, because the delete itself already committed.
  async function removeObjects(keys) {
    let failed = 0;
    for (const key of keys) { try { await storage.remove(key); } catch { failed += 1; } }
    return { failed };
  }
  return {upload,uploadGuest,uploadClientFile,readOperator,readPublic,readClientFile,purgeDeletedFiles,removeObjects};
}
module.exports = {createFileService, MAX_FILE_BYTES, startFilePurge};

// Runs the purge now and then every minute, one run at a time. A person who was
// just erased is unservable immediately (the row is marked) and their bytes are
// gone within the interval; nothing here may take the server down.
function startFilePurge(files, { intervalMs = 60000, write = (line) => process.stderr.write(line) } = {}) {
  let stopped = false;
  let running = null;
  const run = () => {
    if (stopped || running) return;
    running = files.purgeDeletedFiles({ write })
      .catch(() => {})
      .finally(() => { running = null; });
  };
  const timer = setInterval(run, intervalMs);
  timer.unref();
  run();
  return {
    async stop() {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}
