"""Recover sliding sashes omitted by the semantic parser, from their alternating rails."""
import json
import re
import sys
from pathlib import Path

from PIL import Image


def refine(image, plan):
    gray = image.convert("L")
    scale = [n / s for n, s in zip(gray.size, plan["sourceExtentMm"])]
    for wall in plan["walls"]:
        a, b = [[v * s for v, s in zip(wall[k], scale)] for k in ("start", "end")]
        axis = int(abs(b[1]-a[1]) > abs(b[0]-a[0]))
        cross = 1-axis
        if abs(a[cross]-b[cross]) > 4 or abs(b[axis]-a[axis]) < 24:
            continue
        # Black frame rails stay aligned; the heavy sash switches sides between panes.
        center = round((a[cross]+b[cross])/2)
        lo = max(0, center-12)
        hi = min(gray.size[cross], center+13)
        tracks = {}
        for pos in range(max(0,round(min(a[axis], b[axis]))), min(gray.size[axis],round(max(a[axis], b[axis]))+1)):
            line = bytes(gray.getpixel((x,pos) if axis else (pos,x)) < 110 for x in range(lo,hi))
            runs = list(re.finditer(b"\x01+", line))
            for left,right in zip(runs,runs[1:]):
                l,r = left.end()-left.start(),right.end()-right.start()
                if not (1 <= right.start()-left.end() <= 5 and min(l,r)<=2 and 2<=max(l,r)<=7 and abs(l-r)>=2):
                    continue
                tracks.setdefault((left.start(),right.end()),[]).append((pos, l>r))
        for hits in tracks.values():
            start=0
            for end in range(1,len(hits)+1):
                if end<len(hits) and hits[end][0]-hits[end-1][0]<=7:
                    continue
                group=hits[start:end]
                start=end
                first,last=group[0][0],group[-1][0]
                votes=sum(flag for _,flag in group)
                if last-first<24 or len(group)<.75*(last-first) or min(votes,len(group)-votes)<8:
                    continue
                def point(pos):
                    t=(pos-a[axis])/(b[axis]-a[axis])
                    return [round((u+t*(v-u))/s) for u,v,s in zip(a,b,scale)]
                def overlaps(o):
                    u,v=([p*s for p,s in zip(o[k],scale)] for k in ("start","end"))
                    return max(abs(u[cross]-center),abs(v[cross]-center))<12 and min(last,max(u[axis],v[axis]))>max(first,min(u[axis],v[axis]))
                if not any(overlaps(o) for o in plan["openings"]):
                    plan["openings"].append(dict(id="rail"+str(len(plan["openings"])),kind="window",start=point(first),end=point(last)))
    return plan


if __name__ == "__main__":
    with Image.open(sys.argv[1]) as source:
        print(json.dumps(refine(source,json.loads(Path(sys.argv[2]).read_text(encoding="utf-8")))))
