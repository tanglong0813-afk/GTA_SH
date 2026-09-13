"""Publish immutable checked landmark files, then atomically update the manifest."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import tempfile


def publish(candidate, destination):
    candidate=Path(candidate).resolve();destination=Path(destination).resolve()
    manifest=json.loads((candidate/'manifest.json').read_text(encoding='utf-8-sig'))
    if manifest.get('schemaVersion')!=1 or len(manifest.get('models',[]))!=4:
        raise ValueError('Expected a validated four-landmark manifest')
    for model in manifest['models']:
        if model['file']!=model['id']+'.glb' or Path(model['file']).name!=model['file']:
            raise ValueError('Invalid asset path')
        content=(candidate/model['file']).read_bytes()
        if len(content)!=model['bytes'] or hashlib.sha256(content).hexdigest()!=model['sha256']:
            raise ValueError('Asset changed since validation')
    release=hashlib.sha256(''.join(model['sha256'] for model in manifest['models']).encode()).hexdigest()[:16]
    target=destination/'releases'/release;target.mkdir(parents=True,exist_ok=True)
    for model in manifest['models']:
        path=target/model['file']
        if path.exists():
            if hashlib.sha256(path.read_bytes()).hexdigest()!=model['sha256']:
                raise ValueError('An existing immutable release contains different bytes')
        else:
            shutil.copyfile(candidate/model['file'],path)
    manifest['assetBase']=f'/landmarks/releases/{release}/'
    temporary=None
    try:
        with tempfile.NamedTemporaryFile(mode='w',encoding='utf-8',newline='\n',dir=destination,delete=False) as stream:
            temporary=Path(stream.name);json.dump(manifest,stream,ensure_ascii=False,indent=2);stream.write('\n')
        os.replace(temporary,destination/'manifest.json')
    finally:
        if temporary and temporary.exists():temporary.unlink()
    print(json.dumps({'status':'published','release':release,'models':len(manifest['models']),'replacements':manifest['replacedWhiteboxCount']},ensure_ascii=True))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--candidate',required=True);parser.add_argument('--destination',required=True)
    args=parser.parse_args();publish(args.candidate,args.destination)
