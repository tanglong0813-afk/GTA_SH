import type{ParkData}from'./park-types.ts';import type{VehicleState}from'./driving.ts';import type{WalkerState}from'./walking.ts';
import{createVehicle}from'./driving.ts';import{createWalker,isWalkerPositionClear,isParkedVehicleBlocking}from'./walking.ts';
export function planParkTravel(park:ParkData,vehicle:VehicleState,walker:WalkerState,blocked:(x:number,z:number)=>boolean):{ok:true;vehicle:VehicleState;walker:WalkerState}|{ok:false;message:string}{
 if(!Number.isFinite(vehicle.speed)||Math.abs(vehicle.speed)>.6)return{ok:false,message:'请先停车，再前往复兴公园入口。'};
 const a=park.arrival;if(![a.x,a.z,a.walkX,a.walkZ,a.yaw].every(Number.isFinite))return{ok:false,message:'公园入口位置无效。'};
 for(let right=-1;right<=1;right+=.25)for(let along=-2.25;along<=2.25;along+=.25){if(blocked(a.x+Math.cos(a.yaw)*right+Math.sin(a.yaw)*along,a.z-Math.sin(a.yaw)*right+Math.cos(a.yaw)*along))return{ok:false,message:'公园入口停车位置暂被占用，请稍后重试。'};}
 const nextVehicle={...createVehicle(a),distance:vehicle.distance};
 if(!isWalkerPositionClear(a.walkX,a.walkZ,(x,z)=>blocked(x,z)||isParkedVehicleBlocking(x,z,nextVehicle)))return{ok:false,message:'公园步行入口暂被占用，请稍后重试。'};
 const nextWalker={...createWalker({x:a.walkX,z:a.walkZ,yaw:Math.atan2(park.focus.x-a.walkX,park.focus.z-a.walkZ)}),distance:walker.distance};
 return{ok:true,vehicle:nextVehicle,walker:nextWalker};
}
