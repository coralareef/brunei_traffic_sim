"""Prepare a local clipped OSM network for SUMO. Does not generate demand."""
import argparse, hashlib, json, shutil, subprocess, datetime
from pathlib import Path

def run(cmd):
    print('+', ' '.join(map(str,cmd)), flush=True)
    subprocess.run(list(map(str,cmd)), check=True)

def digest(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--osm',type=Path,required=True,help='Local PBF or already-clipped .osm XML')
    p.add_argument('--bbox',default='114.900,4.891,114.942,4.932',help='west,south,east,north in WGS84; PBF only')
    p.add_argument('--out',type=Path,required=True,help='New/empty output directory')
    a=p.parse_args(); src=a.osm.resolve(); out=a.out.resolve()
    if not src.is_file():p.error('OSM source file does not exist')
    if out.exists() and any(out.iterdir()):p.error('Output must be empty; preserve previous runs')
    try:w,s,e,n=map(float,a.bbox.split(',')); assert -180<=w<e<=180 and -90<=s<n<=90
    except (ValueError,AssertionError):p.error('Invalid bbox')
    for exe in ['netconvert']+(['osmium'] if src.suffix=='.pbf' else []):
        if not shutil.which(exe):p.error(f'Missing {exe}; install it and put on PATH')
    out.mkdir(parents=True,exist_ok=True); xml=out/'pilot.osm.xml'; net=out/'pilot.net.xml'
    if src.suffix=='.pbf':
        run(['osmium','extract','--bbox',a.bbox,'--strategy','complete_ways','-o',out/'pilot.osm.pbf',src])
        run(['osmium','cat',out/'pilot.osm.pbf','-o',xml])
    elif src.suffix=='.osm' or src.suffix=='.xml':shutil.copyfile(src,xml)
    else:p.error('Unsupported input; use PBF or clipped XML')
    # Do not guess signals automatically. OSM gaps must be audited separately.
    run(['netconvert','--osm-files',xml,'--lefthand','true','--output-file',net])
    version=subprocess.check_output(['netconvert','--version'],text=True).splitlines()[0]
    manifest={'source_file':src.name,'source_sha256':digest(src),'source_license':'ODbL (verify input provenance)','bbox_requested':a.bbox if src.suffix=='.pbf' else None,'left_hand':True,'net_sha256':digest(net),'engine':version,'created_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'status':'MAP_MAPPED; uncalibrated; imported defaults require audit','limitations':['No demand','No observed traffic','Incomplete map tags and lane/turn/signal defaults require inspection','Extent needs boundary buffer']}
    (out/'manifest.json').write_text(json.dumps(manifest,indent=2))
    print('Network only:',net,'; inspect with SUMO GUI/netedit before demand.')
if __name__=='__main__':main()
