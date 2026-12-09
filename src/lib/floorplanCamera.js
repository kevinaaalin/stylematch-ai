export const CAMERA_FOV = 90;
export const CAMERA_FOV_OPTIONS = [60, 90, 105];
export const MAX_FLOORPLAN_VIEWS = 4;

export function cameraFromDrag(start, end, width, height) {
  if (!(width > 0 && height > 0)) return null;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.hypot(dx, dy) < 6) return null;
  return {
    x: start.x * 100 / width,
    y: start.y * 100 / height,
    direction: (Math.round(Math.atan2(dx, -dy) * 180 / Math.PI) + 360) % 360,
    fov: CAMERA_FOV,
  };
}

export function drawFloorplanCamera(ctx, camera, width, height) {
  const size = Math.min(width, height);
  const radius = size * 0.16;
  const heading = (camera.direction - 90) * Math.PI / 180;
  const halfFov = (camera.fov ?? 60) * Math.PI / 360;
  ctx.save();
  ctx.translate(camera.x * width / 100, camera.y * height / 100);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = Math.max(2, size * 0.004);
  ctx.fillStyle = 'rgba(220,38,38,0.55)';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, radius, heading - halfFov, heading + halfFov);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.rotate(heading);
  ctx.fillStyle = '#b91c1c';
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.075);
  ctx.lineTo(radius * 0.65, -radius * 0.075);
  ctx.lineTo(radius * 0.65, -radius * 0.18);
  ctx.lineTo(radius * 0.9, 0);
  ctx.lineTo(radius * 0.65, radius * 0.18);
  ctx.lineTo(radius * 0.65, radius * 0.075);
  ctx.lineTo(0, radius * 0.075);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.085, 0, 2 * Math.PI);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function markedBirdseye(image, camera) {
  if (!image?.naturalWidth || !image?.naturalHeight) throw new Error('鳥瞰圖尚未載入。');
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const scale=canvas.width/(image.clientWidth || canvas.width);
  const x=camera.x*canvas.width/100, y=camera.y*canvas.height/100;
  const angle=(camera.direction-90)*Math.PI/180;
  ctx.beginPath();ctx.moveTo(x,y);
  const halfFov=(camera.fov ?? 60)*Math.PI/360;
  ctx.arc(x,y,60*scale,angle-halfFov,angle+halfFov);ctx.closePath();
  ctx.fillStyle="rgba(239,68,68,.4)";ctx.fill();
  ctx.strokeStyle="rgba(220,38,38,.9)";ctx.lineWidth=3*scale;ctx.stroke();
  ctx.beginPath();ctx.arc(x,y,12*scale,0,2*Math.PI);
  ctx.fillStyle="#dc2626";ctx.fill();ctx.strokeStyle="#fff";ctx.stroke();
  if(camera.index){
    ctx.fillStyle="#fff";ctx.font=`bold ${14*scale}px Arial`;
    ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(String(camera.index),x,y);
  }
  return canvas.toDataURL('image/png');
}

export function cameraAuditMap(image, camera) {
  const canvas=document.createElement("canvas");
  const scale=Math.min(1,1280/Math.max(image.naturalWidth,image.naturalHeight));
  canvas.width=Math.round(image.naturalWidth*scale); canvas.height=Math.round(image.naturalHeight*scale);
  const ctx=canvas.getContext("2d");
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  drawFloorplanCamera(ctx,camera,canvas.width,canvas.height);
  return canvas.toDataURL("image/jpeg",0.9);
}
