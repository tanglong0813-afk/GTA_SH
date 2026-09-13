"""Verify real exported geometry without changing the city output."""
import argparse
import json
import math
from pathlib import Path

from shapely.geometry import Polygon, Point
from shapely.ops import unary_union
from shapely.prepared import prep


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--input',required=True)
    parser.add_argument('--report',required=True)
    args=parser.parse_args()
    data=json.loads(Path(args.input).read_text(encoding='utf-8-sig'))
    assert data['schemaVersion']==1
    assert data['meta']['projection']=='EPSG:32651'
    assert data['meta']['units']=='metres'
    assert len(data['meta']['source']['sha256'])==64
    for key in ['roads','buildings','water','green']:
        assert len(data[key])==data['meta']['counts'][key], key
    assert data['roads'] and data['buildings'] and data['water']
    triangle_count=0
    max_error=0
    for category in ['buildings','water','green']+(['land'] if data.get('land') else []):
        for item in data[category]:
            rings=item['rings']
            assert all(r[0]==r[-1] and len(r)>=4 for r in rings)
            polygon=Polygon(rings[0],rings[1:])
            assert polygon.is_valid and polygon.area>0, item['id']
            triangles=item['roof' if category=='buildings' else 'triangles']
            expanded=prep(polygon.buffer(.05))
            area=0
            for ring in triangles:
                assert len(ring)==3 and all(math.isfinite(v) for point in ring for v in point)
                triangle=Polygon(ring)
                assert expanded.covers(triangle), item['id']
                area+=triangle.area
            relative=abs(area-polygon.area)/max(polygon.area,1)
            max_error=max(max_error,relative)
            assert relative<.02, (item['id'],relative)
            triangle_count+=len(triangles)
            if category=='buildings':
                assert item['height']>item['minHeight']>=0
                assert item['heightSource'] in ['osm_height','levels_estimate','type_estimate']
    spawn=Point(data['spawn']['x'],data['spawn']['z'])
    if data.get('land'):
        land=unary_union([Polygon(row['rings'][0],row['rings'][1:]) for row in data['land']])
        water=unary_union([Polygon(row['rings'][0],row['rings'][1:]) for row in data['water']])
        assert land.intersection(water).area<5, 'Ground must not overlap the river surface'
    assert any(r['id']==data['spawn']['roadId'] and not r['tunnel'] and not r['bridge'] for r in data['roads'])
    for category in ['buildings','water']:
        assert all(not Polygon(row['rings'][0],row['rings'][1:]).covers(spawn) for row in data[category]), category
    report={'status':'passed','counts':data['meta']['counts'],'triangles':triangle_count,'maximumRelativeTriangulationError':max_error,'safeSpawn':data['spawn'],'heightSources':data['meta']['heightSources'],'source':data['meta']['source']}
    output=Path(args.report);output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(report,ensure_ascii=False,indent=2))


if __name__=='__main__':
    main()
