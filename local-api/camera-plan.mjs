// Normalized coordinates refer to the entire input page, including its margins.
const instructions = `Read the uploaded residential architectural drawing, including Chinese labels. Extract only visible geometry for a metric-scale concept camera, not a redesigned plan. Return a JSON object with rooms, walls, furniture. Coordinates everywhere use x right, y down, 0..1000 relative to the entire uncropped page (including whitespace). rooms: [{name,polygon:[[x,y],...]}], floor footprints only. Do not enclose open living zones in invented walls. walls: [{a:[x,y],b:[x,y],openings:[{kind:"door"|"window",from:0.2,to:0.4}]}]. Trace centerlines for each actual external or internal partition once, all the way across doors and windows; from/to are fractions along that parent segment. Never interpret furniture edges, dimension lines or the page frame as walls. Account for projecting rooms, columns and recessed parts. furniture: [{kind:"bed"|"sofa"|"piano"|"table"|"cabinet"|"platform"|"fixture",room,box:[xMin,yMin,xMax,yMax],head:"left"|"right"|"top"|"bottom"}]. For a bed head indicates the pillow end, for a sofa its back. Accurately locate each separate bed and distinguish a piano/keyboard from cupboards. Do not duplicate items or invent equipment. Estimate mmPer1000X (physical width of full sheet extent in millimeters) from a labeled furniture or door dimension. No markdown.`;

export async function extractCameraPlan(source,{key,width,height,birdCamera=false,repair,model=process.env.STYLEMATCH_CAMERA_VISION_MODEL || "gemini-3.8-flash"}){
  if (!key) throw Error("鏡位辨識服務尚未設定。");
  const m=/^data:(image\/(?:jpeg|png|webp));base64,([a-zA-Z0-9+/]+=*)$/.exec(source);
  if(!m || m[2].length>13981016)throw Error("鏡位辨識需要有效的原始圖面。");
  async function recognize(prompt,extras=[]){
    const res=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+encodeURIComponent(model)+":generateContent",{
    method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":key},signal:AbortSignal.timeout(100000),
    body:JSON.stringify({contents:[{parts:[{text:prompt},{inlineData:{mimeType:m[1],data:m[2]}},...extras]}],generationConfig:{responseMimeType:"application/json",temperature:0,maxOutputTokens:16384}})});
  if(!res.ok)throw Error("鏡位辨識服務回應 "+res.status+"，未生成透視圖。");
  const response=await res.json();
    return JSON.parse(response.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||"").join("")||"null");
  }
  const pose=repair?.view;
  const correction=repair ? ` This is a correction of a rejected reconstruction, not a new design. Use the FIRST overhead image as spatial truth. The red marker if present is an overlay, not a wall or object. The last two images are the REJECTED eye-level Blender plate and its opening outlines; never copy geometry from those images in preference to the overhead image. The camera stays at x=${pose.x*10}, y=${pose.y*10} in the 0..1000 full-image frame, heading ${pose.direction} clockwise from page top, horizontal FOV ${pose.fov}. Re-trace the actual partitions and openings around the camera and the visible rooms. Register the camera's foreground, left and right against the furniture footprints. Do not move walls merely to clear a camera, switch rooms, rotate the image, or infer geometry behind the overlay without evidence. Previous check: ${JSON.stringify({issue:repair.issue,observation:repair.observation})}. For doors/windows double-check their type, physical gap and fraction along each host wall. If registration is not supported return {"unresolved":true}.` : "";
  const raw=await recognize(instructions+(birdCamera ? " The supplied image is the confirmed orthographic overhead render. Use its entire pixel frame (including margins) as the coordinate system. Follow the perimeter continuously around offsets and recesses: at a physical wall junction adjacent segments must meet at the same coordinates. Do not terminate exterior wall segments at glazing: model the complete host wall with the glazed opening along it. For EACH furniture object also return a concise English label identifying its actual function (study writing desk, dining table, coffee table, TV console, television, etc.). Use kind platform for raised floor or tatami areas, not a table or cabinet; head for sofas is the edge with the backrest. Do not infer a closet from a recessed wall or invent a door." : "")+correction,repair?.parts||[]);
  if(repair && raw?.unresolved)throw Error("無法從鳥瞰圖定位此鏡位。");
  if(repair){
    cameraGeometry(raw,width,height);
    const calibration=calibrateCameraScale(raw,width,height);
    return {...cameraGeometry(calibration?{...raw,mmPer1000X:calibration.extentMm}:raw,width,height),calibration};
  }
  cameraGeometry(raw,width,height);
  const openingInstructions=birdCamera
    ? "Audit this photorealistic overhead image, NOT a drafting-symbol plan. Check each proposed door/window against a physical leaf, real gap, glazing or frame at the same location. Erase invented openings in solid partitions behind headboards, between a bath and a bedroom, and alongside cabinets. Do not assume an opening just because it would provide circulation. Adjacent furniture seams or a change of floor finish alone are not openings. For real openings check their extents and distinguish a window with a sill from a door. Inspect all rooms, not just bedrooms."
    : "Audit the wall openings against the original plan. Especially inspect window frame symbols (thin parallel rails within wall thickness) on every exterior side including living room, bedroom, balcony and recessed facades. Check door swings. Do not treat millwork, cabinets, beds or drawing borders as windows.";
  const audit=await recognize(openingInstructions+" Normalized xy origin top left. Wall segments in order (zero-based): "+JSON.stringify(raw.walls)+". Return JSON {corrections:[{wall: zero-based integer index, openings:[{kind:'window' or 'door',from:fraction,to:fraction}]}]}. For each wall with an omitted or incorrect opening give its complete corrected list (possibly empty), retaining its valid doors/windows. Fractions measured from endpoint a toward b. Do not change other walls.");
  if(!Array.isArray(audit?.corrections)||audit.corrections.length>raw.walls.length)throw Error("門窗複核未完成。");
  for(const fix of audit.corrections){
    if(!Number.isInteger(fix.wall)||!raw.walls[fix.wall]||!Array.isArray(fix.openings))throw Error("門窗複核座標不符。");
    raw.walls[fix.wall].openings=fix.openings;
  }
  const calibration=birdCamera?calibrateCameraScale(raw,width,height):null;
  return {...cameraGeometry(calibration?{...raw,mmPer1000X:calibration.extentMm}:raw,width,height),calibration};
}

// Absolute size is not observable from a raster alone. Use a robust furnishing prior
// only for unscaled overhead renders; never override a dimensioned drawing.
export function calibrateCameraScale(raw,width,height){
  const estimates=raw.furniture.flatMap(f=>{
    if(f.kind!=="bed" || /crib|cot\b|infant|toddler|\bpet\b|榻榻米|嬰兒/i.test(f.label||""))return [];
    const [x1,y1,x2,y2]=f.box;
    const w=(x2-x1)/1000,h=(y2-y1)*height/width/1000;
    const length=["left","right"].includes(f.head)?w:["top","bottom"].includes(f.head)?h:Math.max(w,h);
    const breadth=length===w?h:w;
    if(!(length>0 && breadth/length>=.32 && breadth/length<=1.18))return [];
    const extent=2000/length;
    return extent>=2000&&extent<=150000?[extent]:[];
  }).sort((a,b)=>a-b);
  if(!estimates.length)return null;
  const mid=Math.floor(estimates.length/2);
  const median=estimates.length%2?estimates[mid]:(estimates[mid-1]+estimates[mid])/2;
  const consistent=estimates.filter(n=>Math.abs(n/median-1)<.20);
  if(!consistent.length || consistent.length<estimates.length/2)return null;
  const original=Number(raw.mmPer1000X),factor=median/original;
  if(factor<.50 || factor>2.75 || Math.abs(factor-1)<.08)return null;
  return {source:"approximate-adult-bed-length",priorMm:2000,samples:consistent.length,originalExtentMm:original,extentMm:Math.round(median)};
}

export function cameraGeometry(raw,width,height){
  const fail=()=>{throw Error("鏡位辨識結果不完整或座標超出圖面。");};
  if(!raw|| ![width,height].every(v=>Number.isFinite(v)&&v>0) ||
    ![raw.rooms,raw.walls,raw.furniture].every(a=>Array.isArray(a)&&a.length>0&&a.length<=256))fail();
  const sx=Number(raw.mmPer1000X)/1000,sy=sx*height/width;
  if(!Number.isFinite(sx)||sx<2||sx>150)fail();
  const pt=p=>{if(!Array.isArray(p)||p.length!==2||!p.every(v=>Number.isFinite(v)&&v>=0&&v<=1000))fail();return [Math.round(p[0]*sx),Math.round(p[1]*sy)];};
  const rooms=raw.rooms.map((r,i)=>{if(!Array.isArray(r.polygon)||r.polygon.length<3||r.polygon.length>64)fail();return {id:"r"+i,name:r.name,polygon:r.polygon.map(pt)};});
  const openings=[];
  const walls=raw.walls.map((w,i)=>{
    const start=pt(w.a),end=pt(w.b),along=t=>start.map((v,k)=>Math.round(v+t*(end[k]-v)));
    if(Math.hypot(start[0]-end[0],start[1]-end[1])<30)fail();
    for(const o of w.openings||[]){if(!["door","window"].includes(o.kind)||![o.from,o.to].every(Number.isFinite)||o.from<0||o.to>1||o.to<=o.from)fail();
      openings.push({id:"o"+openings.length,kind:o.kind,start:along(o.from),end:along(o.to)});}
    return {id:"w"+i,start,end,thickness_mm:120};
  });
  const furniture=raw.furniture.map((f,i)=>{if(!Array.isArray(f.box)||f.box.length!==4)fail();const a=pt(f.box.slice(0,2)),b=pt(f.box.slice(2));
    if(b[0]<=a[0]||b[1]<=a[1]||!["bed","sofa","piano","table","cabinet","platform","fixture"].includes(f.kind))fail();
    return {id:"f"+i,kind:f.kind,...(typeof f.label==="string" && {label:f.label.slice(0,80)}),room:f.room,head:f.head,x:(a[0]+b[0])/2000,z:(a[1]+b[1])/2000,w:(b[0]-a[0])/1000,d:(b[1]-a[1])/1000};});
  return {units:"mm",source:"camera_semantic_plan",sourceExtentMm:[sx*1000,sy*1000],rooms,walls,openings,furniture};
}
