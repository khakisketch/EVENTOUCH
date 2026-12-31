'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

// JSON is a YAML subset accepted by Compose, so the unit gate needs no
// Docker daemon, CLI plugin, YAML parser or additional dependency.
test('managed topology has no local DB dependency and never auto-creates the NAS bind',()=>{
  const config=JSON.parse(fs.readFileSync(path.join(__dirname,'../docker-compose.managed.yml'),'utf8'));
  assert.deepEqual(Object.keys(config.services).sort(),['eventouch','web']);
  const api=config.services.eventouch;
  assert.equal(api.depends_on?.db,undefined);assert.equal(api.ports,undefined);
  assert.equal(api.environment.DATABASE_SSL_MODE,'verify-full');
  assert.equal(api.environment.DATABASE_SCHEMA,'${DATABASE_SCHEMA:-eventouch}');
  assert.equal(api.environment.EVENTOUCH_STORAGE_MODE,'mounted');
  assert.match(api.environment.DATABASE_URL,/DATABASE_URL:\?/);
  const nas=api.volumes.find(volume=>volume.target==='/data/storage');
  assert.equal(nas.type,'bind');assert.equal(nas.bind.create_host_path,false);
  assert.equal(api.volumes.find(volume=>volume.target==='/run/secrets/database-ca.pem').read_only,true);
  assert.equal(config.services.web.depends_on.eventouch.condition,'service_healthy');
  assert.equal(config.services.web.build.args.EVENTOUCH_API_URL,'http://eventouch:8776');
});

test('Docker gives the server longer than the server gives itself to finish',()=>{
  const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
  const own=Number(/process\.exit\(1\), (\d+)\)/.exec(read('server/server.js'))[1])/1000;
  const managed=JSON.parse(read('docker-compose.managed.yml')).services.eventouch.stop_grace_period;
  const standard=/stop_grace_period: (\d+s)/.exec(read('docker-compose.yml'))[1];
  for (const given of [managed,standard]) assert.ok(parseInt(given,10)>own,`${given} against ${own}s`);
});

// A setting the documents tell people to use does nothing unless the file that starts the server hands it over.
test('every server setting the documents name reaches the server in both deployments',()=>{
  const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8').replace(/\r\n/g,'\n');
  const server=fs.readdirSync(path.join(__dirname,'../server'),{recursive:true})
    .filter(name=>/\.(js|ts|mts)$/.test(name)).map(name=>read(path.join('server',name))).join('\n');
  const documents=['README.md',...fs.readdirSync(path.join(__dirname,'../docs')).filter(name=>name.endsWith('.md')).map(name=>`docs/${name}`)];
  const named=new Set(documents.flatMap(name=>read(name).match(/`(?:EVENTOUCH|SESSION|PGPOOL|SOLAPI|COOKIE)_[A-Z_]+/g)||[]).map(name=>name.slice(1)));
  const used=[...named].filter(name=>new RegExp(`\\b${name}\\b`).test(server)).sort();
  assert.ok(used.length>=15,`only ${used.length} settings found in the documents`);
  const standard=/\n  eventouch:\n([\s\S]*?)\n  web:\n/.exec(read('docker-compose.yml'))[1];
  const managed=JSON.parse(read('docker-compose.managed.yml')).services.eventouch.environment;
  // The standard deployment keeps its files in its own volume and is never told about a mounted disk.
  const managedOnly=new Set(['EVENTOUCH_STORAGE_ID','EVENTOUCH_STORAGE_MODE']);
  assert.deepEqual(used.filter(name=>!(name in managed)),[],'docker-compose.managed.yml');
  assert.deepEqual(used.filter(name=>!managedOnly.has(name)&&!new RegExp(`^ +${name}: `,'m').test(standard)),[],'docker-compose.yml');
});

test('sign-in times are kept 90 days in both deployments (owner decision 2026-12-10)',()=>{
  const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
  assert.equal(JSON.parse(read('docker-compose.managed.yml')).services.eventouch.environment.EVENTOUCH_LOGIN_HISTORY_DAYS,'${EVENTOUCH_LOGIN_HISTORY_DAYS:-90}');
  assert.match(read('docker-compose.yml'),/EVENTOUCH_LOGIN_HISTORY_DAYS: \$\{EVENTOUCH_LOGIN_HISTORY_DAYS:-90\}/);
});
