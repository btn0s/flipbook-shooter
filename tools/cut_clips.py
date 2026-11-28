"""Cut the two Python airsoft takes into forward-playing animation graph clips.
Usage: python tools/cut_clips.py m4-edited.mp4 1911.mp4
Requires ffmpeg, OpenCV, numpy, and Pillow. See public/credits.html for sources.
"""
import argparse
import json
import subprocess
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

MEDIA = Path(__file__).resolve().parents[1] / "public/media"
WIDTH, HEIGHT, FPS = 768, 332, 30
# Start time and frame count. Transitions into and out of ADS are separate takes.
CUTS = {
    'm4': {
        'ready': (58.39, 48), 'raise': (60.05, 34), 'aimed': (61.18, 29),
        'lower': (68.89, 22), 'reload': (28.29, 94),
    },
    'm1911': {
        'ready': (51.51, 19), 'raise': (52.13, 21), 'aimed': (52.84, 19),
        'lower': (60.12, 23), 'reload': (37.69, 64),
        'fire': (37.51, 7), 'aimedFire': (55.74, 7),
    },
}

def matte(frame):
    b, g, r = cv2.split(frame.astype('int16'))
    sky = (b > r + 8) & (b > g + 2) & (b > 95)
    mask = (~sky).astype('uint8')
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
    # Select foreground objects with a dark interior, including detached magazines.
    dark = np.bincount(labels.ravel(), weights=(b < 92).ravel(), minlength=n)
    keep = (stats[:,cv2.CC_STAT_AREA] > 18) & (dark > 5)
    keep[0] = False
    mask = keep[labels].astype('uint8')
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7,7))
    seeds = np.where(cv2.dilate(mask,kernel),2,0).astype('uint8')
    seeds[mask > 0] = 3
    seeds[cv2.erode(mask,kernel) > 0] = 1
    cv2.grabCut(frame,seeds,None,np.zeros((1,65)),np.zeros((1,65)),2,cv2.GC_INIT_WITH_MASK)
    alpha = cv2.GaussianBlur((seeds%2)*255,(3,3),.55)
    return np.dstack((cv2.cvtColor(frame,cv2.COLOR_BGR2RGB),alpha))

def read_clip(path,start,count):
    raw = subprocess.check_output(['ffmpeg','-loglevel','error','-ss',str(start),'-i',path,
        '-vf','fps=30,scale=768:432,crop=768:332:0:100','-frames:v',str(count),
        '-pix_fmt','bgr24','-f','rawvideo','-'])
    return [matte(frame) for frame in np.frombuffer(raw,np.uint8).reshape(count,HEIGHT,WIDTH,3)]

def signature(frame):
    alpha = frame[:,:,3].astype(np.float32)/255
    return alpha*(80+cv2.cvtColor(frame[:,:,:3],cv2.COLOR_RGB2GRAY).astype(np.float32)*.6)

def register(frame,reference):
    # Match the weapon and arms at a cut. Restore the original motion inside the take.
    target=signature(reference)
    src=signature(frame)
    shift,_=cv2.phaseCorrelate(src,target)
    return np.clip(shift,-32,32)

# Both M4 poses share a calibrated rear aperture. The hip pose keeps its
# original composition and the aimed pose maps to the center of the viewport.
M4_HIP = np.array([528., 136.])
M4_AIM = np.array([384., 134.])

def aperture(frame, near):
    alpha = frame[:,:,3]
    count, _, stats, centers = cv2.connectedComponentsWithStats((alpha < 128).astype('uint8'))
    candidates = []
    for bounds, center in zip(stats[1:], centers[1:]):
        x,y,w,h,area = bounds
        if 6 <= w <= 24 and 6 <= h <= 24 and 44 <= area <= 300:
            distance = np.linalg.norm(center-near)
            if distance < 85:
                candidates.append((distance,center))
    return min(candidates,key=lambda pair:pair[0])[1] if candidates else None

def rifle_offsets(clip,key):
    start = M4_AIM if key in ('aimed','lower') else M4_HIP
    end = M4_AIM if key in ('aimed','raise') else M4_HIP
    if key in ('ready','aimed'):
        # The clear hole survives the matte, including the front post inside it.
        # Use its measured center, never the crop center, as the pose landmark.
        points = [aperture(frame,start) for frame in clip]
        valid = [i for i,p in enumerate(points) if p is not None]
        if not valid:
            raise ValueError('Lost M4 aperture in '+key)
        centers = np.column_stack([np.interp(np.arange(len(clip)),valid,
            [points[i][axis] for i in valid]) for axis in (0,1)])
        return start-centers
    first,last=aperture(clip[0],start),aperture(clip[-1],end)
    if first is None or last is None:
        raise ValueError('Missing M4 transition landmark in '+key)
    return np.linspace(start-first,end-last,len(clip))

def build(name,path):
    clips={key:read_clip(path,*cut) for key,cut in CUTS[name].items()}
    ready,aimed=clips['raise'][0],clips['raise'][-1]
    spans={}
    frames=[]
    for key,clip in clips.items():
        start_pose = aimed if key in ('aimed','lower','aimedFire') else ready
        end_pose = aimed if key in ('aimed','raise','aimedFire') else ready
        if name == 'm4':
            offsets=rifle_offsets(clip,key)
        else:
            offsets=np.linspace(register(clip[0],start_pose),register(clip[-1],end_pose),len(clip))
        spans[key]={'first':len(frames),'count':len(clip)}
        for i,frame in enumerate(clip):
            shift=offsets[i]
            transform=np.float32([[1,0,shift[0]],[0,1,shift[1]]])
            aligned=cv2.warpAffine(frame,transform,(WIDTH,HEIGHT),borderMode=cv2.BORDER_REPLICATE)
            frames.append(Image.fromarray(aligned))
    tiles=pack(name,frames)
    return dict(height=HEIGHT,fps=FPS,frames=len(frames),states=spans,tiles=tiles,
                aimAnchor=M4_AIM.tolist() if name=='m4' else [384,120])

def pack(name,frames):
    tiles=[]
    for i in range(0,len(frames),8):
        group=frames[i:i+8]
        boxes=[im.getchannel('A').getbbox() for im in group]
        left,top=min(b[0] for b in boxes),min(b[1] for b in boxes)
        right,bottom=max(b[2] for b in boxes),max(b[3] for b in boxes)
        w,h=right-left,bottom-top
        tiles.append([left,top,w,h])
        sheet=Image.new('RGBA',(w*4,h*2))
        for j,im in enumerate(group):
            sheet.paste(im.crop((left,top,right,bottom)),(j%4*w,j//4*h))
        sheet.save(MEDIA/f'{name}-graph-{i//8}.webp',quality=93,method=4)
    return tiles

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('m4')
    parser.add_argument('m1911')
    args=parser.parse_args()
    MEDIA.mkdir(parents=True,exist_ok=True)
    (MEDIA/'graph.json').write_text(json.dumps({k:build(k,getattr(args,k)) for k in CUTS},indent=2)+'\n')
