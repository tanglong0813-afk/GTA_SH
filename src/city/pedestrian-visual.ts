import type {Scene} from '@babylonjs/core/scene.js';
import type {Pedestrian,PedestrianRoute} from './pedestrians.ts';
import {createCharacterMaterialPool,createCharacterVisual} from './character-visual.ts';

export interface PedestrianVisual {
  update(people:readonly Pedestrian[],dt:number,focus:{x:number;z:number},enabled:boolean):void;
  dispose():void;
  readonly stats:Readonly<{capacity:number;visible:number;moving:number;waiting:number;meshes:number;triangles:number;materials:number}>;
}

/** Fixed slots follow simulation IDs, including when the caller temporarily omits an actor. */
export function createPedestrianVisual(scene:Scene,routes:readonly PedestrianRoute[],initial:readonly Pedestrian[]):PedestrianVisual {
  const pool=createCharacterMaterialPool(scene);
  const routeIds=new Set(routes.map(route=>route.id));
  const slots=Array.from({length:8},(_,i)=>{
    const person=initial[i];
    const visual=createCharacterVisual(scene,{id:`ambient-person-${i}`,materials:pool.palettes[i%pool.palettes.length]});
    visual.setVisible(false);
    return {id:person?.id??null,visual,lastDistance:person?.distance??0,present:false};
  });
  let visible=0,moving=0,waiting=0,disposed=false;
  const stats=Object.freeze({capacity:slots.length,get visible(){return visible;},get moving(){return moving;},get waiting(){return waiting;},
    meshes:slots.reduce((sum,slot)=>sum+slot.visual.stats.meshes,0),
    triangles:slots.reduce((sum,slot)=>sum+slot.visual.stats.triangles,0),materials:pool.materials.length});
  const update:PedestrianVisual['update']=(people,dt,focus,enabled)=>{
    if(disposed)return;
    visible=0;moving=0;waiting=0;
    for(const slot of slots){
      const person=slot.id?people.find(actor=>actor.id===slot.id):undefined;
      if(!person||!routeIds.has(person.routeId)||![person.x,person.z,person.yaw,person.distance,person.speed].every(Number.isFinite)){
        slot.visual.setVisible(false);slot.present=false;continue;
      }
      // Explicit coordinate access also supports Babylon Vector3 prototype getters.
      slot.visual.root.position.set(person.x,.085,person.z);
      slot.visual.root.rotation.y=person.yaw;
      const show=enabled&&Number.isFinite(focus.x)&&Number.isFinite(focus.z)&&Math.hypot(person.x-focus.x,person.z-focus.z)<=180;
      slot.visual.setVisible(show);
      const delta=slot.present?Math.max(0,person.distance-slot.lastDistance):0;
      slot.lastDistance=person.distance;slot.present=show;
      if(!show)continue;
      slot.visual.update(delta,person.speed,dt);
      visible++;
      if(person.speed>.025)moving++;
      else if(person.waiting>0||person.blockedFor>0)waiting++;
    }
  };
  return {update,stats,dispose(){
    if(disposed)return;disposed=true;visible=0;moving=0;waiting=0;
    for(const slot of slots)slot.visual.dispose();
    pool.dispose();
  }};
}
