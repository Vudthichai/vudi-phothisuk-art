"""Preserve six owner-supplied originals privately; publish only source-traceable web derivatives.
Usage: python tools/images/prepare-opening-night.py --source /workspace/uploaded-jpegs
No AI, artwork alterations, crowd edits, sharpening, or exposure changes.
"""
from pathlib import Path
from PIL import Image, ImageOps, ImageCms
import argparse, hashlib, io, json, shutil
p=argparse.ArgumentParser();p.add_argument('--source',type=Path,required=True);a=p.parse_args()
root=Path(__file__).resolve().parents[2]
names=['2687.jpeg','IMG_9253.jpeg','IMG_9602.jpeg','IMG_9251.jpeg','IMG_5242.jpeg','IMG_9241.jpeg']
files={name:next((f for f in a.source.rglob('*') if f.is_file() and f.name.lower()==name.lower()),None) for name in names}
missing=[name for name,f in files.items() if not f]
if missing:raise SystemExit('Missing original JPEGs: '+', '.join(missing))
archive=root.parent/'forest-opening-night-originals';archive.mkdir(exist_ok=True)
records=[]
for name,path in files.items():
 digest=hashlib.sha256(path.read_bytes()).hexdigest();dest=archive/name
 if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest()!=digest:raise SystemExit('Refusing to overwrite a different archived original: '+name)
 if not dest.exists():shutil.copy2(path,dest)
 records.append({'file':name,'sha256':digest,'bytes':path.stat().st_size})
(archive/'originals.json').write_text(json.dumps(records,indent=2)+'\n')
selections=[('IMG_9241.jpeg','art-and-attendees','75 Leaves on display beside attendees at the Forest & Flowers opening at Field Day, Pittsburgh.'),('2687.jpeg','opening-atmosphere','Attendees in conversation during the Forest & Flowers opening at Field Day, Pittsburgh.')]
out=root/'public/exhibitions/forest-and-flowers-opening';out.mkdir(parents=True,exist_ok=True)
images=[]
for name,key,alt in selections:
 with Image.open(files[name]) as original:
  image=ImageOps.exif_transpose(original)
  if original.info.get('icc_profile'):
   image=ImageCms.profileToProfile(image,ImageCms.ImageCmsProfile(io.BytesIO(original.info['icc_profile'])),ImageCms.createProfile('sRGB'),outputMode='RGB')
  else:image=image.convert('RGB')
  # Atmosphere only: remove excess ceiling, preserve people and scene. Artwork portrait stays whole.
  crop=[0,round(image.height*.25),image.width,image.height] if key=='opening-atmosphere' else [0,0,image.width,image.height]
  image=image.crop(crop);variants=[]
  for width in [480,768,1200]:
   copy=image.copy();copy.thumbnail((width,round(width*image.height/image.width)),Image.Resampling.LANCZOS);dest=out/f'{key}-{width}.webp';copy.save(dest,'WEBP',quality=88,method=6)
   variants.append({'key':f'{key}-{width}','src':'/'+dest.relative_to(root/'public').as_posix(),'width':copy.width,'height':copy.height})
  images.append({'id':key,'role':'full','alt':alt,'variants':variants,'sourceFile':name,'sourceSha256':hashlib.sha256(files[name].read_bytes()).hexdigest(),'cropPixels':crop,'processing':'EXIF orientation, ICC to sRGB when present, proportional resize and WebP only; ceiling crop on atmosphere shot.'})
(root/'src/home/exhibition-photographs.json').write_text(json.dumps(images,indent=2)+'\n')
print('Archived all six originals privately; created two source-verified event image sets and manifest.')
