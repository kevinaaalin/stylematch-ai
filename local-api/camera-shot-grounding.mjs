const issueText={
  geometry:"Blender 底圖的隔牆或鏡頭構圖與鳥瞰圖不一致",
  opening:"Blender 底圖的門窗與鳥瞰圖不一致",
  furniture:"Blender 底圖缺少主要家具，或家具位置無法對位",
  uncertain:"無法從這個鏡位確認家具與開口"
};
function mismatch(reason){
  return Object.assign(Error((issueText[reason]||issueText.uncertain)+"，未送出效果圖或扣點。"),{code:"CAMERA_GROUNDING_MISMATCH"});
}
export const asCameraImage=s=>{
  const m=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+=*)$/.exec(s||"");
  if(!m||m[2].length>14_000_000)throw mismatch("uncertain");
  return {inlineData:{mimeType:m[1],data:m[2]}};
};
// Require a one-to-one map to projected shapes. A plausible room description cannot replace a missing block.
export function verifiedMapping(audit,items){
  if(audit?.status!=="match"){
    const error=mismatch(audit?.issue);
    if(audit?.status==="mismatch" && ["geometry","opening","furniture"].includes(audit.issue)){
      error.spatialIssue=audit.issue;
      error.observation=typeof audit.observation==="string"?audit.observation.slice(0,320):"";
    }
    throw error;
  }
  const ids=new Set();
  if(!Array.isArray(audit.mapping)||audit.mapping.length!==items.length ||
      typeof audit.subject!=="string"||!audit.subject.trim()||audit.subject.length>260)throw mismatch();
  for(const m of audit.mapping){
    if(!Number.isInteger(m?.index)||!items[m.index]||ids.has(m.index)||typeof m.label!=="string"||!m.label.trim()||m.label.length>100)throw mismatch();
    ids.add(m.index);
  }
  return {subject:audit.subject.trim(),items:audit.mapping.map(({index,label})=>({...items[index],name:items[index].kind==="furniture"?label.trim():items[index].kind}))};
}
export async function groundCameraShot({marked,bird,references,items,view,key},request=fetch){
  if(references.length!==2)throw mismatch();
  const model=process.env.STYLEMATCH_CAMERA_VISION_MODEL||"gemini-3.8-flash";
  const instructions=`Verify a specific interior camera BEFORE rendering. Image A is the confirmed overhead design: stand at the red origin looking along the arrow, horizontal FOV ${view.fov} degrees. Origin x=${view.x}% y=${view.y}%, heading ${view.direction} clockwise from page top. The short fan indicates angular direction, NOT a limit on viewing distance. Respect occlusion. Image B is the shaded eye-level camera plate. Image C is its wall/door/window outline. Infer the expected subject and main furniture from A first. Compare actual viewpoint, left/right, near/far, wall openings and furniture positions in B/C. Do not demand exact dimensions, decor, textures or a full view of cropped furniture. The following screen boxes (percent of image B) are candidates, not ground truth; furniture guesses may be wrong. Identify what each furniture block represents using A and B. Do not turn a bed or desk into a wardrobe. Do not treat a missing candidate list as proof an area is empty. If a main expected object or opening has no corresponding projection, is on the wrong side, or the camera faces a wall not supported by A, return {"status":"mismatch","issue":"geometry"|"opening"|"furniture"|"uncertain"}. Do not fix absent geometry by inventing it in text. Otherwise return {"status":"match","subject":"one short English sentence describing the view and key foreground/background relations","mapping":[{"index":0,"label":"actual English object name"}]}. Map every supplied index exactly once. A genuinely blank wall is valid only if supported by A. Candidates: ${JSON.stringify(items.map((o,index)=>({index,kind:o.kind,guess:o.name,box:o.box})))}`;
  const parts=[{text:instructions+" On mismatch also give observation: a short factual comparison of the expected subject/side and the actual plate. "+(bird?"Image D is the same overhead without the red overlay. Read geometry obscured by the marker from D.":"")},asCameraImage(marked),...references.map(asCameraImage),...(bird?[asCameraImage(bird)]:[])];
  const response=await request("https://generativelanguage.googleapis.com/v1beta/models/"+encodeURIComponent(model)+":generateContent",{method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":key},signal:AbortSignal.timeout(90000),body:JSON.stringify({contents:[{parts}],generationConfig:{temperature:0,responseMimeType:"application/json",maxOutputTokens:4096}})});
  if(!response.ok)throw mismatch("uncertain");
  const data=await response.json();
  let audit;try{audit=JSON.parse(data.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||"").join("")||"null");}catch{throw mismatch();}
  return verifiedMapping(audit,items);
}
