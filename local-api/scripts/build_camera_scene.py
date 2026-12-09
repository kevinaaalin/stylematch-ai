"""Construct the view-independent Blender meshes and their semantic tags."""
import math
import re
import bpy
from geometry_pipeline import build


def build_geometry(g):
    mw,mh=g["sourceExtentMm"]
    def xy(p): return [p[0]-mw/2,mh/2-p[1]]
    s=dict(walls=[],rooms=[],openings=[],furniture=[],fixtures=[],dimensions=[],zones=[],
           units="mm",coordinate_system="cartesian_xy",source_assets=[],circulation_graph={})
    names={}
    for w in g["walls"]:
        s["walls"].append(dict(w,start=xy(w["start"]),end=xy(w["end"]),height_mm=2800))
    for o in g["openings"]:
        a,b=map(xy,[o["start"],o["end"]])
        def match(w):
            u,t=w["start"],w["end"]; length=math.dist(u,t); dx,dy=[(t[k]-u[k])/length for k in range(2)]
            lo,hi=sorted((p[0]-u[0])*dx+(p[1]-u[1])*dy for p in (a,b))
            err=max(abs((p[0]-u[0])*dy-(p[1]-u[1])*dx) for p in (a,b))+max(0,-lo,hi-length)
            return err,w["id"],max(0,lo),min(length,hi)
        err,wall,lo,hi=min(map(match,s["walls"]))
        if err>6 or hi<=lo: raise ValueError("Unregistered opening")
        window=o["kind"]=="window"
        s["openings"].append(dict(id=o["id"],type=o["kind"],wall_id=wall,offset_mm=lo,width_mm=hi-lo,
                                  sill_mm=900 if window else 0,height_mm=1200 if window else 2100))
        names[o["id"]]=(o["kind"],o["kind"])
    def tall_storage(name):
        return re.search(r"\b(wardrobe|armoire|closet|tall cabinet|full[- ]height cabinet)\b|衣櫃|高櫃",name,re.I) is not None
    for f in g["furniture"]:
        x,y=xy((1000*f["x"],1000*f["z"]));w,h=1000*f["w"],1000*f["d"];kind=f["kind"]
        name=f.get("label") or kind
        tv=name.lower() in ("tv","television","flat-screen television","wall-mounted television")
        s["furniture"].append(dict(id=f["id"],type=kind if kind in ("bed","table","sofa","cabinet","fixture") else "furniture",
            bounds=dict(x=x-w/2,y=y-h/2,width=w,depth=h),height_mm=850 if tv else 2300 if tall_storage(name) else 150 if kind=="platform" or re.search(r"tatami|floor platform",name,re.I) else 420 if re.search(r"coffee table",name,re.I) else {"bed":500,"sofa":450,"table":740}.get(kind,900),z_mm=850 if tv else 0))
        names[f["id"]]=("furniture",name)
    # A neutral floor also covers connected open-plan areas; only walls define rooms.
    s["fixtures"].append(dict(id="ground",type="floor",bounds=dict(x=-mw/2,y=-mh/2,width=mw,depth=mh),height_mm=80,z_mm=-80))
    build(dict(schema_version="StyleMatch.StructuredSpace/1.0",floorplan_version="confirmed-bird",requires_confirmation=True,status="candidate",structured_space=s))
    # Give beds a readable head end while keeping their measured footprints unchanged.
    part_owner={}
    def box_part(owner,tag,x,y,z,dx,dy,dz,color):
        bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z))
        obj=bpy.context.object;obj.name=owner+"-"+tag;obj.dimensions=(dx,dy,dz)
        mat=bpy.data.materials.get("camera-"+tag) or bpy.data.materials.new("camera-"+tag)
        mat.diffuse_color=(*color,1);obj.data.materials.append(mat);part_owner[obj.name]=owner
    for f in g["furniture"]:
        if f["kind"]=="sofa" and f.get("head") in ("top","bottom","left","right"):
            x,y=xy((1000*f["x"],1000*f["z"]));x/=1000;y/=1000
            w,d=f["w"],f["d"];side=f["head"] in ("left","right")
            sign=1 if f["head"] in ("top","right") else -1
            thick=min(.17,(w if side else d)*.23)
            offset=sign*((w if side else d)-thick)/2
            box_part(f["id"],"sofa-back",x+(offset if side else 0),y+(0 if side else offset),.65,thick if side else w,d if side else thick,.40,(.43,.52,.58))
        if tall_storage(f.get("label","")):
            x,y=xy((1000*f["x"],1000*f["z"]));x/=1000;y/=1000
            w,d=f["w"],f["d"];along_x=w>=d;length=max(w,d)
            count=max(1,min(12,round(length/.55)))
            for n in range(1,count):
                offset=length*(n/count-.5)
                box_part(f["id"],"panel-joint",x+(offset if along_x else 0),y+(0 if along_x else offset),1.15,.012 if along_x else w+.003,d+.003 if along_x else .012,2.29,(.33,.27,.22))
        if f["kind"]!="bed" or f.get("head") not in ("top","bottom","left","right"):continue
        x,y=xy((1000*f["x"],1000*f["z"]));x/=1000;y/=1000
        w,d=f["w"],f["d"];head=f["head"];side=head in ("left","right");sign=1 if head in ("right","top") else -1
        length,wide=(w,d) if side else (d,w)
        def bedpart(tag,offset,along,across,z,h,color):
            box_part(f["id"],tag,x+(sign*offset if side else 0),y+(0 if side else sign*offset),z,along if side else across,across if side else along,h,color)
        bedpart("headboard",length/2-.035,.07,wide, .50,1.0,(.39,.33,.27))
        bedpart("pillow",length*.33,length*.19,wide*.76,.64,.12,(.93,.91,.86))
        bedpart("duvet",-length*.09,length*.64,wide*.97,.55,.10,(.78,.76,.70))
    return dict(extent=[mw,mh], names=names, part_owner=part_owner)
