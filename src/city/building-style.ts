import type {CityBuilding} from './types.ts';
import type {BuildingStyle} from './building-detail-types.ts';

/** Art direction from source tags, never a claim of surveyed wall materials. */
export function classifyBuilding(building: CityBuilding): BuildingStyle {
  const kind=building.kind.toLowerCase(), name=building.name.toLowerCase();
  const height=Number.isFinite(building.height)?building.height:0;
  if(height>=85||(kind==='office'&&height>=45)||/tower|中心大厦|金融中心/.test(name))return 'glass';
  if(/海关|银行|邮政|和平饭店|汇丰|外滩|customs|bank|historic|heritage|peace hotel/.test(name)&&height<=85)return 'masonry';
  if(['industrial','warehouse','garage','garages','shed','parking','service'].includes(kind))return 'concrete';
  const ring=building.rings[0];
  const nearBund=ring?.some(([x,z])=>x>=-1400&&x<=200&&z>=-1100&&z<=1900);
  if(nearBund&&height>=8&&height<=55&&['commercial','retail','hotel','apartments','residential','yes'].includes(kind))return 'masonry';
  if(kind==='office'||kind==='commercial'&&height>=55)return 'glass';
  if(['church','cathedral','civic','train_station'].includes(kind))return 'masonry';
  let seed=2166136261;
  for(const char of building.id)seed=Math.imul(seed^char.charCodeAt(0),16777619);
  return (seed>>>0)%4===0?'masonry':'concrete';
}
