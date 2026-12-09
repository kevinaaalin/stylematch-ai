import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,mkdtemp,readFile,writeFile,rm,rename,stat} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {extractCameraPlan} from './camera-plan.mjs';
import {asCameraImage,groundCameraShot} from './camera-shot-grounding.mjs';
import {imageDimensions} from './ai-quality.mjs';

const exec=promisify(execFile), builds=new Map(), tickets=new Map();
const root=join(process.env.LOCALAPPDATA||homedir(),'StyleMatchAI','camera-scenes');
const script=fileURLToPath(new URL('./scripts/render_blender_camera.py',import.meta.url));
const adapter=fileURLToPath(new URL('../../workflows/WF-3D-001/adapters/structured-space-blender/',import.meta.url));
let active=false;
const historicalWrapper='Render image 1, the shaded Blender camera plate, as a finished interior photograph from this same camera. Image 2 is an auxiliary outline of only the walls, doors and windows of the same view. Use the furniture mapping below. Choose materials and soft furnishings freely within the specified style. Output only the finished perspective.';
const profileRoot=new URL('./camera-profiles/',import.meta.url);
const profile=await readFile(new URL('registered-347.json',profileRoot),'utf8').then(JSON.parse).catch(error=>{
  if(error.code!=='ENOENT')throw error;
  return null;
});
const digest=data=>createHash('sha256').update(data).digest('hex');
async function registeredPlate(birdHash,view){
  if(!profile || view.fov!==60 || birdHash!==profile.bird)return null;
  const shot=profile.views.find(s=>Math.abs(s.x-view.x)<0.10 && Math.abs(s.y-view.y)<0.10 && s.direction===view.direction);
  if(!shot)return null;
  const references=await Promise.all(shot.files.map(async(file,i)=>{
    const bytes=await readFile(new URL(file,profileRoot));
    if(digest(bytes)!==shot.hashes[i])throw Error('Recorded Blender plate checksum mismatch');
    return 'data:image/png;base64,'+bytes.toString('base64');
  }));
  const prompt=view.design_style==='現代簡約'?shot.prompt:shot.prompt.replace(/modern minimalist/gi,()=>view.design_style);
  return {references,constraints:historicalWrapper+'\n\n'+prompt,width:960,height:640,profile:'347-1220-door4'};
}
export function cameraPrompt(items,style,subject=""){
  const byKind=kind=>items.filter(o=>o.kind===kind);
  const describe=o=>{
    const [l,t,r,b]=o.box;
    const x=(l+r)/2, y=(t+b)/2;
    const position=(y>74?'lower ':y<26?'upper ':'')+(x<45?'left':x>55?'right':'centre');
    return `${o.name} (${position}, x=${l}–${r}%, y=${t}–${b}%)`;
  };
  const list=os=>os.map(describe).join('; ')||'none';
  return [
    historicalWrapper,
    `Opening inventory for this photograph: exactly ${byKind('door').length} visible door assembly/assemblies and ${byKind('window').length} visible window assembly/assemblies, at the screen positions below. A sliding balcony door is ONE assembly, not a balcony door plus a second interior door. All other visible wall faces must read as continuous solid surfaces; a change of plane or tone is not a doorway. Keep cropped openings cropped.`,
    `${style} interior photograph. ${subject} Visible furniture blocks: ${list(byKind('furniture'))}. Doors: ${list(byKind('door'))}. Windows: ${list(byKind('window'))}. Keep the visible furniture in the mapped positions, keep the solid walls and window sills shown in the plate. Do not extend glazing or add openings or other major furniture. Cohesive furniture, soft furnishings and lighting.`
  ].join('\n\n');
}
async function blender(dir,sceneFile){
  await exec(process.env.STYLEMATCH_BLENDER_EXE || (process.platform==='win32'?'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe':'blender'),
    ['-b','--factory-startup','--disable-autoexec',...(sceneFile?[sceneFile]:[]),'--python-exit-code','2','--python',script,'--',dir,adapter],{timeout:90000,windowsHide:true,maxBuffer:2_000_000});
}
export async function renderCameraPlan(plan,view,sceneFile){
  const dir=await mkdtemp(join(tmpdir(),'stylematch-blender-'));
  try{
    await writeFile(join(dir,'job.json'),JSON.stringify({plan,view,load_scene:Boolean(sceneFile)}));
    await blender(dir,sceneFile);
    const items=JSON.parse(await readFile(join(dir,'visible.json'),'utf8'));
    const refs=await Promise.all(['rgb.png','shell.png'].map(async name=>'data:image/png;base64,'+(await readFile(join(dir,name))).toString('base64')));
    return {references:refs,constraints:cameraPrompt(items,view.design_style),width:720,height:480,visible:items};
  }finally{await rm(dir,{recursive:true,force:true});}
}
function validView(view){
  if(!view||
      ![view.x,view.y].every(v=>Number.isFinite(v)&&v>=0&&v<=100)||!Number.isFinite(view.direction)||view.direction<0||view.direction>=360||
      ![60,90,105].includes(view.fov)||typeof view.design_style!=='string'||!view.design_style.trim()||view.design_style.length>160)throw Error('鏡位或鳥瞰資料無效。');
}
function sceneFolder(scope,id){
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))throw Error('Invalid scene');
  return join(root,digest(JSON.stringify(scope)),id);
}
export async function prepareCameraScene({bird,width,height},key,scope){
  if(typeof bird!=='string'||bird.length>14_000_000||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(bird)||![width,height].every(x=>Number.isInteger(x)&&x>0&&x<=16384))throw Error('Invalid bird');
  const birdHash=digest(Buffer.from(bird.slice(bird.indexOf(',')+1),'base64'));
  const sceneId=digest(JSON.stringify(['blender-scene-v1',process.env.STYLEMATCH_CAMERA_VISION_MODEL||'gemini-3.8-flash',width,height,birdHash]));
  const dir=sceneFolder(scope,sceneId),file=join(dir,'scene.blend');
  try{if((await stat(file)).size>0)return {sceneId,cache:'disk'};}catch(e){if(e.code!=='ENOENT')throw e;}
  if(builds.has(dir)){await builds.get(dir);return {sceneId,cache:'shared'};}
  if(builds.size>=2)throw Error('Scene builder busy');
  const work=(async()=>{
    const parent=join(dir,'..');await mkdir(parent,{recursive:true,mode:0o700});
    const stage=await mkdtemp(join(parent,'.building-'));
    try{
      const plan=await extractCameraPlan(bird,{key,width,height,birdCamera:true});
      await writeFile(join(stage,'job.json'),JSON.stringify({plan,build_only:true}));
      await blender(stage);
      if(!(await stat(join(stage,'scene.blend'))).size)throw Error('Empty scene');
      await writeFile(join(stage,'metadata.json'),JSON.stringify({birdHash,calibration:plan.calibration}));
      await rm(join(stage,'job.json'));
      await rename(stage,dir);
    }finally{await rm(stage,{recursive:true,force:true});}
  })();
  builds.set(dir,work);
  try{await work;return {sceneId,cache:'built'};}finally{builds.delete(dir);}
}
const signature=(view)=>JSON.stringify([view.x,view.y,view.direction,view.fov,view.design_style]);
export async function previewCamera({sceneId,view},scope){
  validView(view);
  if(active)throw Error('本機正在建立鏡位，請稍後重試。');
  active=true;
  try{
    const dir=sceneFolder(scope,sceneId),meta=JSON.parse(await readFile(join(dir,'metadata.json'),'utf8'));
    const plate=await registeredPlate(meta.birdHash,view)||await renderCameraPlan(null,view,join(dir,'scene.blend'));
    for(const [id,t] of tickets)if(t.expires<Date.now())tickets.delete(id);
    if(tickets.size>=48)tickets.delete(tickets.keys().next().value);
    const previewId=randomUUID();
    tickets.set(previewId,{plate,dir,pose:signature(view),birdHash:meta.birdHash,calibration:meta.calibration,expires:Date.now()+3600000});
    return {previewId,image:plate.references[0]};
  }finally{active=false;}
}
export async function auditCameraWithRepair(initial, audit, rebuild){
  try{return {plate:initial,checked:await audit(initial),repaired:false};}
  catch(error){
    if(!error.spatialIssue)throw error;
    const corrected=await rebuild(error);
    try{return {plate:corrected,checked:await audit(corrected),repaired:true};}
    catch(final){
      if(final.spatialIssue)final.message="同鏡位校正後仍無法核對："+final.message;
      throw final;
    }
  }
}
export async function prepareBlenderCamera({sceneId,previewId,marked,bird,view},key,scope){
  validView(view);
  const t=tickets.get(previewId);
  if(!t||t.dir!==sceneFolder(scope,sceneId)||t.pose!==signature(view)||t.expires<Date.now())
    throw Object.assign(Error('預覽已失效，請重新預覽鏡位。'),{code:'CAMERA_PREVIEW_EXPIRED'});
  if(t.plate.profile)return t.plate;
  if(bird!==undefined && digest(Buffer.from(asCameraImage(bird).inlineData.data,'base64'))!==t.birdHash)
    throw Error("鏡位與鳥瞰圖版本不符。");
  let calibration=t.calibration;
  const {plate,checked,repaired}=await auditCameraWithRepair(t.plate,
    p=>groundCameraShot({marked,bird,references:p.references,items:p.visible,view,key}),
    async error=>{
      if(active)throw Error("本機鏡位校正忙碌中。");
      active=true;
      try{
        // Old tabs only submit the marked copy. It has the same full-frame aspect.
        const ref=asCameraImage(marked).inlineData;
        const size=imageDimensions(Buffer.from(ref.data,'base64'),ref.mimeType);
        if(!size?.width || !size.height)throw Error("鏡位參考圖無法讀取。");
        const plan=await extractCameraPlan(bird||marked,{key,...size,birdCamera:true,repair:{
          view,issue:error.spatialIssue,observation:error.observation,
          parts:[...(bird?[marked]:[]),...t.plate.references].map(asCameraImage)
        }});
        calibration=plan.calibration;
        return await renderCameraPlan(plan,view);
      }finally{active=false;}
    });
  return {...plate,visible:checked.items,calibration,constraints:cameraPrompt(checked.items,view.design_style,checked.subject)+`\nPreserve the full ${view.fov}-degree horizontal field of view of the Blender plate, camera position and heading. Keep visible side areas, straight verticals and rectangular projection; no crop, zoom or fisheye.`,profile:repaired?'grounded-repaired-shot':'grounded-live-shot'};
}
