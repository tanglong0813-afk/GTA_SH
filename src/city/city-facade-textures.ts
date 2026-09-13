import type {BuildingStyle} from './building-detail-types.ts';
export interface FacadePixels {size:number;diffuse:Uint8Array;emission:Uint8Array}
/** Eight authored bays/floors per atlas; no photos or source-building claims. */
export function createFacadePixels(style:BuildingStyle):FacadePixels {
  const size=512,diffuse=new Uint8Array(size*size*3),emission=new Uint8Array(size*size*3);
  const roof=style==='glass'?[64,77,93]:style==='masonry'?[139,137,126]:[103,111,120];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const col=x>>6,row=y>>6,u=x%64,v=y%64;
    const seed=(col*41+row*67+col*row*19+(style==='glass'?17:style==='masonry'?37:71))%101;
    const grain=((x*13+y*7+x*y)%7)-3;
    let r=0,g=0,b=0,window=false;
    if(style==='glass'){
      window=u>=4&&u<=59&&v>=5&&v<=51&&u!==31&&u!==32;
      const reflection=u>=12&&u<=23?13:0;
      r=window?40+seed%9+reflection:69;g=window?65+seed%12+reflection:85;b=window?88+seed%13+reflection:102;
      if(v>=53&&v<=60){r=31;g=46;b=62;}
      if(v===3||v===62){r=117;g=136;b=145;}
    }else if(style==='masonry'){
      const arch=row%3===0;
      window=u>=14&&u<=49&&v>=11&&(v<=43||(arch&&((u-31.5)/17.5)**2+((v-43)/14)**2<=1));
      if(u===31||u===32||v===30)window=false;
      const mortar=v%9===0||(u+Math.floor(v/9)*9)%27===0;
      r=window?59+seed%8:184+grain-(mortar?13:0);g=window?75+seed%9:178+grain-(mortar?12:0);b=window?79+seed%7:157+grain-(mortar?11:0);
      if(v<4||v>60){r=160;g=153;b=137;}
      if((u===11||u===52)&&v>8&&v<57){r=210;g=201;b=179;}
    }else{
      window=u>=10&&u<=53&&v>=15&&v<=47&&u!==30&&u!==31;
      r=window?55+seed%11:141+grain;g=window?77+seed%12:150+grain;b=window?87+seed%11:158+grain;
      if(v<7){r=91;g=108;b=120;}if(u<3||v===9||v===58){r=91;g=100;b=110;}if(v>=50&&v<=54){r=164;g=174;b=179;}
    }
    const index=(y*size+x)*3;
    const corner=(x<4||x>=size-4)&&(y<4||y>=size-4);
    if(corner){r=roof[0];g=roof[1];b=roof[2];window=false;}
    diffuse[index]=r;diffuse[index+1]=g;diffuse[index+2]=b;
    if(window&&seed<(style==='glass'?38:style==='masonry'?48:43)){
      const warm=seed%5<(style==='masonry'?4:3),curtain=(u+seed)%19<3?.66:1;
      emission[index]=(warm?247:90+seed%22)*curtain;
      emission[index+1]=(warm?182+seed%24:178+seed%27)*curtain;
      emission[index+2]=(warm?97+seed%31:237)*curtain;
    }
  }
  return {size,diffuse,emission};
}
