const criteria={
  outline:'外框、方向與長寬比例', projections:'側向凸出或退縮的房間', partitions:'主要隔間及相鄰關係',
  doors:'主要出入口與室內門位置',windows:'外窗開口所在牆段',wetRooms:'廚房及衛浴位置'
};
export const birdContract='floorplan-bird-verified-v1';
export const birdPrompt=(text,restyle)=>[text,restyle
  ? 'Image 1 is the confirmed overhead render. Edit its finishes, materials and lighting only. Image 2 is a geometry check, not a new design. Keep all objects and walls in image 1 in place.'
  : 'Work directly on image 1 as a registered overhead architectural material pass. Preserve its vertical direction, aspect of the actual apartment, asymmetrical projections, exterior voids, recessed balconies, all partitions, door gaps and window locations. Keep blank areas outside the building blank. Do not fill the paper with invented rooms or duplicate wings. True orthographic overhead with roof removed. For every doorway show its opening in the wall cut; show exterior window frames in their original wall segments.'
,'Read the ORIGINAL plan labels and symbols before removing any text. Locate each kitchen, bathroom and utility balcony relative to the outer contour and adjacent rooms. Render a kitchen counter with its existing sink/hob where drawn, WC and bathing fixtures in each bathroom, and laundry fixtures only in the utility area. Do not merge, relocate or invent these rooms. Preserve exterior voids; isolated drafting lines outside the residence are not balconies or walls.'
].join('\n');
export function checkVerdict(v){
  return Object.entries(criteria).filter(([k])=>v?.[k]?.status!=='match'||typeof v[k].evidence!=='string'||!v[k].evidence.trim()).map(([,label])=>label);
}
function findings(audit){
  const failures=checkVerdict(audit.verdict);
  return Object.entries(criteria).filter(([,label])=>failures.includes(label)).map(([k,label])=>{
    const item=audit.verdict?.[k];
    return label+'（'+(item?.status==='mismatch'?'位置不符':'無法判讀')+'）：'+String(item?.evidence||'未取得可核對的細節').slice(0,280);
  });
}
export async function verifiedBird({prompt,render,inspect}){
  let instructions=prompt;
  let previous;
  for(let pass=1;pass<=2;pass++){
    const image=await render(instructions,previous);
    const audit=await inspect(image);
    if(!checkVerdict(audit.verdict).length)return {image,audit:{...audit,attempts:pass}};
    const issues=findings(audit).join('；');
    if(pass===2)throw Object.assign(new Error('自動修正後仍未通過格局核對。'+issues+'。未扣點。'),{code:'BIRD_LAYOUT_REJECTED',status:422});
    previous=image;
    instructions=prompt+'\nCORRECTION PASS: the LAST image is the draft to edit, NOT a layout reference. Use the preceding original reference(s) as ground truth. Edit only the discrepant locations identified below in the draft. Keep all already-correct parts of the draft unchanged, especially rooms, fixed plumbing, openings, furniture and finishes outside those locations. An exterior void must be plain background, not a floored shaft or walled patio. Do not add rooms or fixtures.\n'+issues;
  }
}
export async function auditBird(plan,candidate,key){
  const model=process.env.STYLEMATCH_CAMERA_VISION_MODEL||'gemini-3.8-flash';
  const prompt='Inspect IMAGE 1 (architectural reference) against IMAGE 2 (proposed orthographic furnished render). Ignore style, text, line thickness, furnishings and page margins. Compare identifiable features on both images, normalized to the building not the canvas. Reject mirror, rotation, added/removed wings, changed room adjacency, sealed door gaps and moved/extra major windows. Explicitly check the right-side projection if present; never require one on a rectangular plan. For door and window locations check the major openings on all relevant wall segments. If not verifiable use uncertain, not match. Return JSON with keys '+Object.keys(criteria).join(', ')+'. Each has {status:"match"|"mismatch"|"uncertain", evidence:"short observation about both images naming rooms and sides in traditional Chinese"}.';
  const extra=' Read labels and fixed fixture symbols on the SOURCE to identify each kitchen, bath and laundry area. Compare each separately in source and render by side, immediate neighbours and fixed fixtures. Ignore missing rendered labels, loose decor and surface finishes, NOT the source labels or plumbing fixtures. A laundry sink alone does not make a second kitchen. For wetRooms name each location and observations in both images. Use mismatch for positive evidence of relocation or substitution; use uncertain where neither can be established. Check open space outside each exterior wall: an isolated drafting or extension line is not a balcony. Reject added enclosed or floored exterior strips.';
  const inline=i=>({inlineData:{mimeType:i.mimeType,data:i.data.toString('base64')}});
  const res=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},signal:AbortSignal.timeout(120000),body:JSON.stringify({contents:[{parts:[{text:prompt+extra},inline(plan),inline(candidate)]}],generationConfig:{responseMimeType:'application/json',temperature:0,maxOutputTokens:6000}})});
  if(!res.ok)throw Error('格局核對服務暫時無法使用，未扣點。');
  const payload=await res.json();
  const verdict=JSON.parse(payload.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||'').join('')||'null');
  return {model,verdict,failures:checkVerdict(verdict)};
}
