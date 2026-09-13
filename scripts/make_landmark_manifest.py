"""Publish a validated landmark manifest from local Blender assets and source specs."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import struct
import tempfile


def read_json(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def build_manifest(specs_path, assets_path, city_path, output_path):
    specs=read_json(specs_path)
    assets_document=read_json(assets_path)
    assets=assets_document if isinstance(assets_document,list) else assets_document['assets']
    city=read_json(city_path)
    if specs['citySourceSha256']!=city['meta']['source']['sha256']:
        raise ValueError('Landmark specs and city source snapshots differ')
    building_ids={building['id'] for building in city['buildings']}
    by_id={asset['id']:asset for asset in assets}
    models=[]
    seen=set()
    for spec in specs['landmarks']:
        asset=by_id[spec['id']]
        filename=asset['file']
        if filename!=spec['id']+'.glb':
            raise ValueError('Unexpected landmark asset filename')
        path=Path(assets_path).parent/filename
        content=path.read_bytes()
        magic,version,length=struct.unpack('<4sII',content[:12])
        digest=hashlib.sha256(content).hexdigest()
        if magic!=b'glTF' or version!=2 or length!=len(content) or digest!=asset['sha256']:
            raise ValueError('GLB content does not match metadata: '+filename)
        if asset['triangles']>40000 or len(content)>8*1024*1024:
            raise ValueError('Landmark exceeds its geometry or transfer budget: '+filename)
        exclusions=spec['baseBuildingIds']
        if not exclusions or any(value not in building_ids or value in seen for value in exclusions):
            raise ValueError('Invalid or overlapping whitebox replacement identifiers')
        seen.update(exclusions)
        if abs(float(asset['height'])-spec['height']['value'])>.5:
            raise ValueError('Landmark published height differs from its reference')
        models.append({**spec,'file':filename,'heightMetres':spec['height']['value'],'bytes':len(content),'sha256':digest,
                       'triangles':asset['triangles'],'meshes':asset['meshes'],'width':asset['width'],'depth':asset['depth'],
                       'features':asset.get('features',[]),'assetLimitations':asset.get('limitations',[])})
    manifest={'schemaVersion':1,'citySourceSha256':specs['citySourceSha256'],'originWgs84':city['meta']['originWgs84'],
              'bboxWgs84':city['meta']['bboxWgs84'],'projection':city['meta']['projection'],'models':models,
              'replacedWhiteboxCount':len(seen),'note':'Reference-based procedural reconstructions; local dimensions and material appearance are approximations, not survey/BIM deliverables.'}
    output=Path(output_path);output.parent.mkdir(parents=True,exist_ok=True)
    temporary=None
    try:
        with tempfile.NamedTemporaryFile(mode='w',encoding='utf-8',newline='\n',dir=output.parent,delete=False) as stream:
            temporary=Path(stream.name);json.dump(manifest,stream,ensure_ascii=False,indent=2);stream.write('\n')
        os.replace(temporary,output)
    finally:
        if temporary and temporary.exists():temporary.unlink()
    print(json.dumps({'models':len(models),'replacedWhiteboxes':len(seen),'bytes':sum(m['bytes'] for m in models),'triangles':sum(m['triangles'] for m in models)},ensure_ascii=True))
    return manifest


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--specs',required=True);parser.add_argument('--assets',required=True)
    parser.add_argument('--city',required=True);parser.add_argument('--output',required=True)
    args=parser.parse_args();build_manifest(args.specs,args.assets,args.city,args.output)
