"""Render an RGB plate, architecture-only contours and visible object locations."""
import json
import math
import struct
import sys
import zlib
from pathlib import Path

import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector
from mathutils.bvhtree import BVHTree

folder,adapter=sys.argv[-2:]
folder=Path(folder)
sys.path.insert(0,adapter)
sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_camera_scene import build_geometry


def main():
    job=json.loads((folder/"job.json").read_text(encoding="utf8"))
    scene=bpy.context.scene
    if job.get("load_scene"):
        meta=json.loads(scene["stylematch_camera_metadata"])
    else:
        meta=build_geometry(job["plan"])
    if job.get("build_only"):
        scene["stylematch_camera_metadata"]=json.dumps(meta)
        bpy.ops.wm.save_as_mainfile(filepath=str(folder/"scene.blend"),compress=True)
        return
    mw,mh=meta["extent"]; names=meta["names"];part_owner=meta["part_owner"]
    v=job["view"]
    sc=bpy.context.scene
    angle=math.radians(v["direction"]);sn,cs=math.sin(angle),math.cos(angle)
    origin=Vector(((v["x"]/100-.5)*mw/1000,(.5-v["y"]/100)*mh/1000,1.6))
    bpy.ops.object.camera_add(location=origin);cam=bpy.context.object;sc.camera=cam
    cam.rotation_euler=Vector((sn,cs,0)).to_track_quat("-Z","Y").to_euler()
    half_width=math.tan(math.radians(v.get("fov",60))/2)
    cam.data.sensor_fit="HORIZONTAL";cam.data.lens=cam.data.sensor_width/(2*half_width)
    # Structural reference, not a lighting design. A cast sun shadow crossing a
    # blank wall can be read as glazing by the downstream image model.
    sc.render.engine="BLENDER_WORKBENCH"
    shading=sc.display.shading
    shading.light="STUDIO";shading.color_type="MATERIAL";shading.show_shadows=False
    shading.show_cavity=True;shading.cavity_type="WORLD";shading.show_specular_highlight=False
    sc.render.resolution_x=720;sc.render.resolution_y=480;sc.render.resolution_percentage=100
    bpy.context.view_layer.update()
    forward=Vector((sn,cs,0));right=Vector((cs,-sn,0))
    projected=[world_to_camera_view(sc,cam,origin+3*forward+t*right) for t in (-3*half_width,0,3*half_width)]
    if any(abs(p.x-x)>.0001 or abs(p.y-.5)>.0001 for p,x in zip(projected,[0,.5,1])):raise ValueError("Camera azimuth or horizontal FOV projection mismatch")
    sc.render.filepath=str(folder/"rgb.png");bpy.ops.render.render(write_still=True)
    def tree(shell):
        verts,faces,tags=[],[],[]
        for ob in sc.objects:
            if ob.type!="MESH" or shell and ob.get("object_type") not in ("wall","door","window"): continue
            n=len(verts);verts.extend(ob.matrix_world@p.co for p in ob.data.vertices)
            for face in ob.data.polygons:
                faces.append(tuple(n+j for j in face.vertices));tags.append(part_owner.get(ob.name,ob.name))
        return BVHTree.FromPolygons(verts,faces),tags
    full,ids=tree(False);shell,parts=tree(True)
    W,H=720,480;focal=2*half_width/W
    rayxy=[(sn+cs*u,cs-sn*u) for u in (np.arange(W)+.5-W/2)*focal]
    labels=np.zeros((H,W),np.uint8);visible={}
    for row,z in enumerate((H/2-np.arange(H)-.5)*focal):
        for col,(dx,dy) in enumerate(rayxy):
            ray=(dx,dy,z)
            # The RGB camera clips on a plane, not a sphere. Each unnormalised
            # ray has forward depth 1, so start both inventories at that plane.
            delta=Vector(ray)
            start=origin+delta*cam.data.clip_start
            distance=delta.length*(cam.data.clip_end-cam.data.clip_start)
            _,normal,j,_=shell.ray_cast(start,ray,distance)
            if j is not None:
                name=parts[j]; axis=max(range(3),key=lambda k:abs(normal[k]))
                labels[row,col]={"wall":1,"door":2,"window":3}[names.get(name,("wall",))[0]]*8+2*axis+int(normal[axis]>0)
            i=full.ray_cast(start,ray,distance)[2]
            if i is not None and ids[i] in names:
                bb=visible.setdefault(ids[i],[W,H,0,0,0]);bb[0]=min(col,bb[0]);bb[1]=min(row,bb[1]);bb[2]=max(col,bb[2]);bb[3]=max(row,bb[3]);bb[4]+=1
    edges=np.zeros_like(labels)
    edges[1:,:]|=labels[1:,:]!=labels[:-1,:];edges[:,1:]|=labels[:,1:]!=labels[:,:-1]
    def chunk(tag,data):return struct.pack(">I",len(data))+tag+data+struct.pack(">I",zlib.crc32(tag+data))
    (folder/"shell.png").write_bytes(b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",W,H,8,0,0,0,0))+chunk(b"IDAT",zlib.compress(b"".join(b"\0"+(r*255).tobytes() for r in edges)))+chunk(b"IEND",b""))
    out=[dict(kind=names[k][0],name=names[k][1],box=[round(100*n/m) for n,m in zip(bb[:4],[W,H,W,H])]) for k,bb in visible.items() if bb[4]>=40]
    (folder/"visible.json").write_text(json.dumps(out),encoding="utf8")

main()
