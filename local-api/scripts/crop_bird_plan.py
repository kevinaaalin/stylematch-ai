"""Locate a single plan drawing on a raster sheet. Never rotate or stretch its pixels."""
import json,sys
import cv2 as cv
import numpy as np
from PIL import Image

def crop(page):
    im=Image.open(page).convert('RGB')
    w,h=im.size
    if min(w,h)<100 or w*h>40_000_000: raise ValueError('unsupported page size')
    scale=min(1,1400/max(w,h))
    gray=cv.resize(np.asarray(im.convert('L')),None,fx=scale,fy=scale,interpolation=cv.INTER_AREA)
    ink=(gray<214).astype('uint8'); H,W=ink.shape
    # Ignore page-spanning rules for component detection only, not in the exported drawing.
    ink[ink.sum(axis=1)>.80*W,:]=0
    ink[:,ink.sum(axis=0)>.80*H]=0
    r=max(3,round(min(W,H)*.004)|1)
    merged=cv.dilate(ink,np.ones((r,r),np.uint8))
    n,lab,stats,_=cv.connectedComponentsWithStats(merged)
    masses=np.bincount(lab[ink!=0],minlength=n)
    candidates=[]
    for i in range(1,n):
        x,y,bw,bh,_=map(int,stats[i])
        if bw<.11*W or bh<.15*H or masses[i]<W*H*.003:continue
        if bw>.96*W and bh>.96*H:continue
        candidates.append((masses[i],x,y,bw,bh,i))
    candidates.sort(reverse=True)
    if not candidates or len(candidates)>1 and candidates[1][0]>.50*candidates[0][0]:
        raise ValueError('ambiguous plan components')
    _,x,y,bw,bh,i=candidates[0]
    pad=max(5,int(.025*max(bw,bh)))
    box=(max(0,int((x-pad)/scale)),max(0,int((y-pad)/scale)),min(w,int(np.ceil((x+bw+pad)/scale))),min(h,int(np.ceil((y+bh+pad)/scale))))
    hull=cv.convexHull(cv.findNonZero((lab==i).astype('uint8')))
    keep=np.zeros_like(ink);cv.fillConvexPoly(keep,hull,255)
    keep=cv.dilate(keep,np.ones((2*pad+1,2*pad+1),np.uint8))
    cropped=im.crop(box)
    matte=Image.fromarray(keep).resize(im.size,Image.Resampling.NEAREST).crop(box)
    return Image.composite(cropped,Image.new('RGB',cropped.size,'white'),matte),box
if __name__=='__main__':
    im,box=crop(sys.argv[1]);im.save(sys.argv[2]);print(json.dumps({'box':box,'size':im.size}))
