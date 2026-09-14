"""Extract only OSM bus-stop / bench nodes; models are authored separately."""
import argparse
import hashlib
import json
from pathlib import Path
import osmium
from pyproj import Transformer

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--pbf',required=True);parser.add_argument('--city',required=True);parser.add_argument('--output',required=True)
    args=parser.parse_args();city=json.loads(Path(args.city).read_text(encoding='utf8'))
    source=Path(args.pbf)
    with source.open('rb') as stream:
        digest=hashlib.file_digest(stream,'sha256').hexdigest()
    if digest!=city['meta']['source']['sha256']:raise ValueError('Street source PBF differs from city')
    project=Transformer.from_crs('EPSG:4326',city['meta']['projection'],always_xy=True)
    ox,oz=project.transform(*city['meta']['originWgs84']);west,south,east,north=city['meta']['bboxWgs84']
    class Extract(osmium.SimpleHandler):
        def __init__(self):super().__init__();self.nodes=[]
        def node(self,node):
            if not node.location.valid():return
            lon,lat=node.location.lon,node.location.lat
            if not west<=lon<=east or not south<=lat<=north:return
            tags=dict(node.tags)
            kind='bus-stop' if tags.get('highway')=='bus_stop' else 'bench' if tags.get('amenity')=='bench' else None
            if kind is None:return
            x,z=project.transform(lon,lat)
            self.nodes.append({'sourceId':f'node/{node.id}','kind':kind,'name':tags.get('name',tags.get('name:zh','')),'x':round(x-ox,3),'z':round(z-oz,3),'shelterTag':tags.get('shelter','unknown')})
    handler=Extract();handler.apply_file(str(source))
    output=Path(args.output);output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps({'sourceSha256':digest,'nodes':sorted(handler.nodes,key=lambda n:n['sourceId'])},ensure_ascii=False,separators=(',',':')),encoding='utf8')
    print(json.dumps({'nodes':len(handler.nodes),'output':str(output)}))

if __name__=='__main__':main()
