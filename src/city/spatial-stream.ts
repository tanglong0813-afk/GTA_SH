export interface SpatialTile {id:string;x:number;z:number;bytes:number}
export interface StreamAsset {setEnabled(enabled:boolean):void;dispose():void}
export interface SpatialStreamOptions<T extends SpatialTile,A extends StreamAsset>{
 showRadius?:number;prefetchRadius?:number;unloadRadius?:number;maxResident?:number;
 onAdded?:(tile:T,asset:A)=>void;onRemoved?:(tile:T,asset:A)=>void;onChange?:()=>void;onVisibilityChanged?:()=>void;
}
/** One decoding queue, independent render residency and a wider unload margin. */
export function createSpatialStream<T extends SpatialTile,A extends StreamAsset>(tiles:readonly T[],load:(tile:T,signal:AbortSignal)=>Promise<A>,options:SpatialStreamOptions<T,A>={}) {
 const show=options.showRadius??700,prefetch=options.prefetchRadius??1050,unload=options.unloadRadius??1500,limit=options.maxResident??24;
 if(![show,prefetch,unload,limit].every(Number.isFinite)||show<0||prefetch<show||unload<prefetch||!Number.isInteger(limit)||limit<1)throw Error('Invalid stream budgets');
 const ids=new Set<string>();for(const tile of tiles){if(!tile.id||ids.has(tile.id)||![tile.x,tile.z,tile.bytes].every(Number.isFinite)||tile.bytes<0)throw Error('Invalid stream tile');ids.add(tile.id);}
 const resident=new Map<string,{tile:T;asset:A;visible:boolean}>(),failed=new Map<string,string>(),waiters:Array<()=>void>=[];
 let focus={x:0,z:0},enabled=false,disposed=false,loaded=0,unloaded=0,discarded=0;
 let active:{tile:T;abort:AbortController}|null=null;
 const distance=(tile:T)=>Math.hypot(tile.x-focus.x,tile.z-focus.z);
 const targets=()=>!enabled||disposed?[]:tiles.filter(tile=>distance(tile)<=prefetch).sort((a,b)=>distance(a)-distance(b)||a.id.localeCompare(b.id)).slice(0,limit);
 const queued=()=>targets().filter(tile=>!resident.has(tile.id)&&!failed.has(tile.id)&&active?.tile.id!==tile.id);
 const changed=()=>options.onChange?.();
 const idle=()=>{if(!active&&!queued().length)for(const finish of waiters.splice(0))finish();};
 const remove=(id:string)=>{const row=resident.get(id);if(!row)return;resident.delete(id);try{options.onRemoved?.(row.tile,row.asset);}finally{row.asset.dispose();unloaded++;}};
 const visibility=()=>{let changed=false;for(const row of resident.values()){const visible=enabled&&distance(row.tile)<=show;if(visible!==row.visible){row.visible=visible;row.asset.setEnabled(visible);changed=true;}}if(changed)options.onVisibilityChanged?.();};
 const pump=()=>{
  if(disposed||active){idle();return;}const tile=queued()[0];if(!tile){idle();return;}
  const job={tile,abort:new AbortController()};active=job;changed();
  void (async()=>{
   let result:A|undefined;
   try{
    result=await load(tile,job.abort.signal);
    if(disposed||job.abort.signal.aborted||!enabled||distance(tile)>unload){result.dispose();result=undefined;discarded++;return;}
    while(resident.size>=limit){const victim=[...resident.values()].sort((a,b)=>Number(a.visible)-Number(b.visible)||distance(b.tile)-distance(a.tile))[0];if(!victim)break;remove(victim.tile.id);}
    const row={tile,asset:result,visible:enabled&&distance(tile)<=show};result.setEnabled(row.visible);resident.set(tile.id,row);
    try{options.onAdded?.(tile,result);}catch(error){remove(tile.id);result=undefined;throw error;}
    loaded++;
   }catch(error){
    if(result&&!resident.has(tile.id))result.dispose();
    if(!disposed&&!job.abort.signal.aborted)failed.set(tile.id,error instanceof Error?error.message:String(error));
   }finally{if(active===job)active=null;changed();pump();idle();}
  })();
 };
 return {
  update(next:{x:number;z:number},detailEnabled=true){
   if(disposed||![next.x,next.z].every(Number.isFinite))return;focus={x:next.x,z:next.z};enabled=detailEnabled;
   for(const [id,row] of resident)if(distance(row.tile)>unload)remove(id);
   if(active&&(!enabled||distance(active.tile)>unload))active.abort.abort();visibility();pump();changed();
  },
  retryFailures(){if(disposed)return;failed.clear();pump();},
  whenIdle():Promise<void>{return !active&&!queued().length?Promise.resolve():new Promise(resolve=>waiters.push(resolve));},
  dispose(){if(disposed)return;disposed=true;enabled=false;active?.abort.abort();for(const id of [...resident.keys()])remove(id);failed.clear();idle();},
  get entries():ReadonlyMap<string,{tile:T;asset:A;visible:boolean}>{return resident;},
  get stats(){return{total:tiles.length,resident:resident.size,visible:[...resident.values()].filter(row=>row.visible).length,loading:Number(!!active),queued:queued().length,failed:failed.size,residentBytes:[...resident.values()].reduce((sum,row)=>sum+row.tile.bytes,0),loaded,unloaded,discarded,errors:[...failed.entries()].map(([id,error])=>`${id}: ${error}`)};},
 };
}
