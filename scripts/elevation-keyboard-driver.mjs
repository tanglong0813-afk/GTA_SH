/** Test-only steering through the application's DOM keyboard listeners, synchronized to render frames. */
export async function startKeyboardRoute(page,route){
  await page.evaluate(route=>{
    const canvas=document.querySelector('#render-canvas'),distances=[0];canvas.focus();
    for(let i=1;i<route.length;i++)distances.push(distances[i-1]+Math.hypot(route[i][0]-route[i-1][0],route[i][1]-route[i-1][1]));
    const held=new Set(),keys={w:'KeyW',a:'KeyA',d:'KeyD',Space:'Space'};
    const set=(key,down)=>{if(held.has(key)===down)return;down?held.add(key):held.delete(key);canvas.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{key:key==='Space'?' ':key,code:keys[key],bubbles:true,cancelable:true}));};
    const control={along:0,total:distances.at(-1),maxY:.075,minPitch:0,maxPitch:0,done:false,paused:false,error:null,samples:[],stop(){this.paused=true;for(const key of [...held])set(key,false);},resume(){this.paused=false;lastMove=performance.now();}};
    window.__elevationDriver=control;let lastMove=performance.now(),lastLog=lastMove,lastPosition=window.__GTA_SH__.state.vehiclePosition;
    const point=s=>{let i=1;while(i<distances.length-1&&distances[i]<s)i++;const t=Math.max(0,Math.min(1,(s-distances[i-1])/(distances[i]-distances[i-1])));return [route[i-1][0]+(route[i][0]-route[i-1][0])*t,route[i-1][1]+(route[i][1]-route[i-1][1])*t];};
    const tick=()=>{
      if(control.done)return;if(control.paused){requestAnimationFrame(tick);return;}
      const v=window.__GTA_SH__.state.vehiclePosition;control.maxY=Math.max(control.maxY,v.y);control.minPitch=Math.min(control.minPitch,v.pitch);control.maxPitch=Math.max(control.maxPitch,v.pitch);
      if(Math.hypot(v.x-lastPosition.x,v.z-lastPosition.z)>1){lastPosition=v;lastMove=performance.now();}
      if(performance.now()-lastMove>30000){control.error=`Stalled ${JSON.stringify(v)} at ${control.along}`;control.stop();return;}
      let nearest={distance:Infinity,s:control.along};
      for(let i=1;i<route.length;i++){
        if(distances[i]<control.along-12||distances[i-1]>control.along+60)continue;
        const [ax,az]=route[i-1],[bx,bz]=route[i],dx=bx-ax,dz=bz-az,t=Math.max(0,Math.min(1,((v.x-ax)*dx+(v.z-az)*dz)/(dx*dx+dz*dz)));
        const distance=Math.hypot(v.x-ax-t*dx,v.z-az-t*dz);if(distance<nearest.distance)nearest={distance,s:distances[i-1]+(distances[i]-distances[i-1])*t};
      }
      control.along=Math.max(control.along,nearest.s);
      if(control.along>control.total-12){control.stop();control.done=true;return;}
      const aim=point(Math.min(control.total,control.along+Math.max(5,v.speed*.65))),desired=Math.atan2(aim[0]-v.x,aim[1]-v.z),error=Math.atan2(Math.sin(desired-v.yaw),Math.cos(desired-v.yaw));
      set('a',error<-.018);set('d',error>.018);
      const ahead=point(Math.min(control.total,control.along+25)),future=Math.atan2(ahead[0]-aim[0],ahead[1]-aim[1]),bend=Math.abs(Math.atan2(Math.sin(future-desired),Math.cos(future-desired)));
      const target=bend>.1||Math.abs(error)>.18?6:16;set('w',v.speed<target);set('Space',v.speed>target+1.5);
      if(performance.now()-lastLog>8000){control.samples.push({along:control.along,x:v.x,y:v.y,z:v.z,pitch:v.pitch});console.log(`Driving ${control.along.toFixed(1)}m/${control.total.toFixed(1)}m, y=${v.y.toFixed(3)} speed=${v.speed.toFixed(2)}m/s`);lastLog=performance.now();}
      requestAnimationFrame(tick);
    };requestAnimationFrame(tick);
  },route);
}
