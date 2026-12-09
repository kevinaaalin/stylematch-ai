import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const listen = async server => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
};
const dir = await mkdtemp(join(tmpdir(), 'floorplan-routing-'));
let gpuRequests = 0;
const gpu = createServer((req,res) => { gpuRequests++; res.writeHead(503).end(); });
const gpuPort = await listen(gpu);
const probe = createServer(), port = await listen(probe);
await new Promise(resolve => probe.close(resolve));
const token = crypto.randomUUID();
const api = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs',import.meta.url))], {
  windowsHide:true, stdio:'ignore', env:{...process.env, ISAFE_API_PORT:String(port),
    ISAFE_API_HOST:'127.0.0.1', ISAFE_DB_PATH:join(dir,'fixture.db'), ISAFE_DATA_DIR:dir,
    ISAFE_LOCAL_TOKEN:token, GOOGLE_GENAI_API_KEY:'', GEMINI_API_KEY:'', OIDC_ISSUER:'',
    AI_IMAGE_PROVIDER:'comfyui', COMFYUI_URL:'http://127.0.0.1:'+gpuPort }
});
const base='http://127.0.0.1:'+port+'/api/v1';
try {
  let ready=false;
  for(let i=0;i<60&&!ready;i++){
    try{ ready=(await fetch(base+'/health',{signal:AbortSignal.timeout(500)})).ok; }catch{}
    if(!ready)await new Promise(r=>setTimeout(r,150));
  }
  assert.ok(ready,'isolated API started');
  const baseline=gpuRequests;
  for(const output_type of ['floorplan_birdseye','floorplan_region_redraw','floorplan_room_view']){
    for(const provider of [undefined,'google_gemini','comfyui']){
      const headers={ Authorization:'Bearer '+token,'Content-Type':'application/json','X-Tenant-Id':'tenant_local_tigi',
        'X-Organization-Id':'org_local_headquarter','X-User-Id':'fixture','X-Member-Tier':'certified_member',
        'X-Certified-Member-Type':'designer','X-Case-Role':'designer','X-Server-Role':'headquarter',
        'X-Case-Authorization':'*','X-Purpose':'floorplan-routing','X-Consent-Ref':'fixture',
        'X-Trace-Id':crypto.randomUUID(),'Idempotency-Key':crypto.randomUUID()};
      const response=await fetch(base+'/ai/image-tasks',{method:'POST',headers,
        body:JSON.stringify({provider,output_type,prompt:'Routing fixture',operation:{floorplan_gemini_consent:true}}),
        signal:AbortSignal.timeout(4000)});
      const body=await response.text();
      assert.equal(response.status,provider==='comfyui'?400:503,body);
      assert.match(body,provider==='comfyui'?/FLOORPLAN_PROVIDER_UNSUPPORTED/:/GOOGLE_IMAGE_PROVIDER_NOT_CONFIGURED/);
    }
  }
  assert.equal(gpuRequests,baseline,'no floorplan traffic to ComfyUI');
  console.log('PASS nine floorplan HTTP routing cases; no images generated or submitted to ComfyUI.');
}finally{
  if(api.exitCode===null){const done=once(api,'exit');api.kill();await done;}
  await new Promise(resolve=>gpu.close(resolve));
  await rm(dir,{recursive:true,force:true});
}
