/*
 * The garden behind the conversation (watercolour meadow, Morning).
 * It answers what the two people say: kind, curious and honest messages plant and feed it,
 * flat ones bring wind, hostile ones plant weeds, a repair brings rain. Each person has a tree.
 * The garden follows the conversation slowly, the way a real one would.
 * Explored in briidges/emergent-grounds/garden-lab (watercolour.html). Exposes window.EGGarden.
 */
(function () {
'use strict';
/* ================================================================
   Utilities
   ================================================================ */
const $=id=>document.getElementById(id);
const clamp=(v,a=0,b=1)=>v<a?a:v>b?b:v;
const lerp=(a,b,t)=>a+(b-a)*t;
const ss=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)};
const easeOut=t=>1-Math.pow(1-clamp(t),3);
function hex(h){h=h.trim().replace('#','');const n=parseInt(h,16);return [n>>16&255,n>>8&255,n&255]}
function mix(a,b,t){t=clamp(t);return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]}
function css(c,a=1){return `rgba(${c[0]|0},${c[1]|0},${c[2]|0},${a})`}
function rng(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const TAU=Math.PI*2;

/* ================================================================
   Palette, read from the tokens so Day and Night both work
   ================================================================ */
let C;
function readPalette(){
  const th=document.documentElement.dataset.theme||'',night=/night|dark/.test(th)||(!/day|light/.test(th)&&matchMedia('(prefers-color-scheme: dark)').matches);
  const cs=getComputedStyle(document.documentElement),v=n=>hex(cs.getPropertyValue(n));
  C={night,paper:v('--paper'),deep:v('--paper-deep'),shade:v('--paper-shade'),ink:v('--ink'),inkSoft:v('--ink-soft'),
    ever:v('--evergreen'),teal:v('--teal'),ochre:v('--ochre'),coral:v('--coral-ink'),earth:v('--el-earth'),fire:v('--el-fire'),
    light:v('--el-light'),glow:v('--glow'),water:v('--el-water'),air:v('--el-air'),
    leaf: night?[hex('#5FAE80'),hex('#8AD0A2'),hex('#3F8C64')]:[hex('#2F5D3A'),hex('#4A7842'),hex('#6A8E4C')],
    stem: night?hex('#56A07A'):hex('#36603C'),
    dry:  night?hex('#B29467'):hex('#B0905E'),
    dead: night?hex('#7A684E'):hex('#8C7552'),
    weed: night?hex('#8E8677'):hex('#3A352E'),
    // partner's flowers are warm, yours are cool; insight is light
    petals: night?[hex('#FF9466'),hex('#E0A84D'),hex('#F08A70'),hex('#8BFFE9'),hex('#EDEAE4'),hex('#7FC0D6')]
                 :[hex('#C2512F'),hex('#C8892A'),hex('#A1402B'),hex('#0A8F86'),hex('#F1E4C8'),hex('#2F6F8A')],
  };
}
const WARM=[0,1,2], COOL=[3,4,5];

/* ================================================================
   The shared world: health, wind, time
   T = where the conversation stands (moves with each message)
   V = where the garden is (follows T slowly)
   ================================================================ */
const G={t:0,T:0.3,V:0.3,speed:1,gusts:[],dir:'a',rm:matchMedia('(prefers-reduced-motion: reduce)').matches,low:0.3,good:[0,0]};
function gust(s){G.gusts.push({t0:G.t,s})}
function gustAt(x){let s=0;for(const g of G.gusts){const d=G.t-g.t0-x/520;if(d>-1&&d<3)s+=g.s*Math.exp(-(d-.45)*(d-.45)/.3)}return s}
function windAt(x){if(G.rm)return 0;return Math.sin(G.t*1.1+x*.013)*.5+Math.sin(G.t*2.3+x*.031)*.2+gustAt(x)*2.4}

/* ================================================================
   Particles: leaves, petals, seeds, rain, fireflies, butterflies
   ================================================================ */
class Particles{
  constructor(){this.a=[]}
  add(p,active=true){
    if(p.type==='seed'&&(G.rm||!active)){p.onLand&&p.onLand();return}
    if(G.rm||!active||this.a.length>320)return;
    this.a.push(Object.assign({age:0,life:10,vx:0,vy:0,rot:0,vr:0,size:5,floor:1e9,rest:0,seed:Math.random()*10},p));
  }
  update(dt){
    for(const p of this.a){
      p.age+=dt;
      switch(p.type){
        case 'leaf': case 'petal':{
          if(p.rest){p.rest+=dt;break}
          const w=windAt(p.x);p.vx+=((10+w*36)-p.vx)*Math.min(1,dt*.9);p.vy+=((p.type==='petal'?18:28)-p.vy)*Math.min(1,dt*.9);
          p.x+=p.vx*dt+Math.sin(p.age*3+p.seed)*.6;p.y+=p.vy*dt;p.rot+=p.vr*dt;
          if(p.y>=p.floor){p.y=p.floor;p.rest=.001}break}
        case 'rain':p.x+=p.vx*dt;p.y+=p.vy*dt;if(p.y>p.floor){p.age=p.life}break;
        case 'splash':break;
        case 'seed':p.vy+=200*dt;p.y+=p.vy*dt;p.x+=Math.sin(p.age*7+p.seed)*.4;if(p.y>=p.floor){p.age=p.life;p.onLand&&p.onLand()}break;
        case 'mote':p.y-=7*dt;p.x+=Math.sin(p.age*.8+p.seed)*.25;break;
        case 'firefly':p.x+=Math.sin(p.age*.6+p.seed)*.5+Math.sin(p.age*1.7+p.seed*3)*.2;p.y+=Math.cos(p.age*.45+p.seed*2)*.35;break;
        case 'butterfly':p.x+=Math.cos(p.age*.5+p.seed)*.9+.3;p.y+=Math.sin(p.age*1.3+p.seed)*.6;break;
      }
    }
    this.a=this.a.filter(p=>p.age<p.life&&!(p.rest>6));
  }
  draw(c){
    for(const p of this.a){
      const fade=Math.min(1,p.age/.3)*(p.rest?1-p.rest/6:1)*Math.min(1,(p.life-p.age)/.8);
      if(fade<=0)continue;
      if(p.type==='leaf'){leaf(c,p.x,p.y,p.rot,p.size,p.size*.36,p.col,fade)}
      else if(p.type==='petal'){c.save();c.translate(p.x,p.y);c.rotate(p.rot);c.fillStyle=css(p.col,fade*.9);c.beginPath();c.ellipse(0,0,p.size,p.size*.5,0,0,TAU);c.fill();c.restore()}
      else if(p.type==='seed'){c.fillStyle=css(C.earth,fade);c.beginPath();c.ellipse(p.x,p.y,2.2,3,0,0,TAU);c.fill()}
      else if(p.type==='rain'){c.strokeStyle=css(C.water,.45*fade);c.lineWidth=1;c.beginPath();c.moveTo(p.x,p.y);c.lineTo(p.x-p.vx*.02,p.y-p.vy*.022);c.stroke()}
      else if(p.type==='splash'){const k=p.age/p.life;c.strokeStyle=css(C.water,.5*(1-k));c.lineWidth=1;c.beginPath();c.ellipse(p.x,p.y,1+k*6,.5+k*1.6,0,0,TAU);c.stroke()}
      else if(p.type==='mote'){c.fillStyle=css(C.light,.6*fade*Math.sin(Math.PI*p.age/p.life));c.beginPath();c.arc(p.x,p.y,1.4,0,TAU);c.fill()}
      else if(p.type==='firefly'){const pul=.5+.5*Math.sin(p.age*2.2+p.seed*5);const a=fade*pul*Math.sin(Math.PI*p.age/p.life);
        const gr=c.createRadialGradient(p.x,p.y,0,p.x,p.y,9);gr.addColorStop(0,css(C.glow,.55*a));gr.addColorStop(1,css(C.glow,0));c.fillStyle=gr;c.fillRect(p.x-9,p.y-9,18,18);
        c.fillStyle=css([240,255,230],a);c.beginPath();c.arc(p.x,p.y,1.3,0,TAU);c.fill()}
      else if(p.type==='butterfly'){const f=Math.abs(Math.sin(p.age*11+p.seed));c.fillStyle=css(p.col,.85*fade);
        c.beginPath();c.ellipse(p.x-2.6*f,p.y,3.4*f+.4,2.4,-.5,0,TAU);c.ellipse(p.x+2.6*f,p.y,3.4*f+.4,2.4,.5,0,TAU);c.fill()}
    }
  }
}
function leaf(c,x,y,ang,len,wid,col,alpha=1){
  if(len<.5)return;
  c.save();c.translate(x,y);c.rotate(ang);c.fillStyle=css(col,alpha);
  c.beginPath();c.moveTo(0,0);c.bezierCurveTo(wid,-len*.28,wid*.7,-len*.78,0,-len);c.bezierCurveTo(-wid*.7,-len*.78,-wid,-len*.28,0,0);c.fill();
  if(len>9){c.strokeStyle=css(C.night?[10,20,16]:[255,255,240],.18*alpha);c.lineWidth=.7;c.beginPath();c.moveTo(0,-1);c.lineTo(0,-len*.85);c.stroke()}
  c.restore();
}

/* ================================================================
   A plant. Grows when the conversation is healthy, wilts when it
   isn't, drops leaves and petals, and comes back from the root.
   ================================================================ */
let PID=0;
const KIND={opening:'grass',question:'bud',share:'flower',vulnerable:'flower',listening:'leafy',warm:'leafy',repair:'leafy',insight:'insight',flat:null,defensive:null,dismissive:null,hostile:'weed'};
class Plant{
  constructor(o){
    const r=rng(o.seed??(Math.random()*1e9|0));
    Object.assign(this,{nx:.5,ny:0,kind:'leafy',author:0,h:80,g:0,w:0,bias:0,dead:0,age:0,rate:1,base:0,open:0,active:true},o);
    this.id=PID++;this.ph=r()*TAU;this.curve=(r()-.5)*.5;this.droopDir=o.droopDir??(r()<.5?-1:1);this.thick=1.8+r()*1.1;
    const k=this.kind;
    const nL=o.leavesN??(k==='grass'||k==='weed'?0:(k==='leafy'?5:3)+(r()*2|0));
    this.leaves=[];for(let i=0;i<nL;i++)this.leaves.push({at:.16+.6*i/Math.max(1,nL-1),side:i%2?1:-1,len:(k==='leafy'?15:12)+r()*7,drop:.3+r()*.55,s:0,c:r()*3|0});
    const nP=(k==='flower'||k==='bud'||k==='insight')?5+(r()*3|0)+(k==='insight'?3:0):0;
    this.petals=[];for(let i=0;i<nP;i++)this.petals.push({drop:.15+r()*.45,s:0});
    this.pi=o.pi??(k==='insight'?1:(this.author?WARM:COOL)[r()*3|0]);
    this.blades=k==='grass'?Array.from({length:4+(r()*3|0)},()=>({a:(r()-.5)*1,h:.55+r()*.45,c:r()*3|0})):null;
    this.thorns=k==='weed'?Array.from({length:7},()=>({at:.12+r()*.8,side:r()<.5?-1:1})):null;
  }
  get vis(){return clamp(G.V+this.bias)}
  update(dt,emit){
    if(!this.active)return;
    const v=this.vis;this.age+=dt;
    if(this.kind==='weed'){
      // weeds thrive in a poor conversation, and are shaded out by a good one
      if(v<.45)this.g=Math.min(1,this.g+dt*.12*(.55-v)*2.5);
      else if(v>.55)this.g=Math.max(0,this.g-dt*.045*(v-.45)*2.5);
      return;
    }
    if(v>.38&&this.w<.75)this.g=Math.min(1,this.g+dt*.11*this.rate*(.3+v)*(1-this.w*.8));
    if(v<.4)this.w=Math.min(1,this.w+dt*.075*(.4-v)/.4*2.4);
    else if(v>.46)this.w=Math.max(0,this.w-dt*.09*(v-.4)/.6*2.4);
    this.dead=this.w>=1?this.dead+dt:0;
    if(this.dead>16)this.g=Math.max(.22,this.g-dt*.05);      // collapses to a stalk; the root stays
    const want=this.kind==='bud'?(v>.7&&this.g>.85?1:0):(this.g>.8?1:0);
    this.open+=(want*(1-this.w)-this.open)*Math.min(1,dt*.8);
    for(const L of this.leaves){
      const on=this.g>L.at+.05&&this.w<L.drop;
      if(!on&&L.s>.5&&this.w>=L.drop){emit&&emit('leaf',this,L);L.s=0}
      else if(on)L.s=Math.min(1,L.s+dt*.7);
    }
    for(const p of this.petals){
      const on=this.open>.35&&this.w<p.drop;
      if(!on&&p.s>.6&&this.w>=p.drop){emit&&emit('petal',this,p);p.s=0}
      else if(on)p.s=Math.min(1,p.s+dt*.9);else p.s=Math.max(0,p.s-dt*.5);
    }
  }
  // Side view: returns the stem as points from the base
  stem(X,Y,s,wind){
    const H=this.h*s*easeOut(this.g),N=8,seg=H/N;let x=X,y=Y;const out=[{x,y,a:this.base}];
    const sw=wind*.16*(1-.4*this.w);
    for(let i=1;i<=N;i++){const f=i/N;
      const a=this.base+this.curve*f+sw*f*f+this.droopDir*this.w*this.w*1.9*f*f+Math.sin(G.t*1.7+this.ph)*.02*f;
      x+=Math.sin(a)*seg;y-=Math.cos(a)*seg;out.push({x,y,a})}
    return out;
  }
  at(pts,f){const fi=f*8,i0=Math.min(7,Math.floor(fi)),t=fi-i0,p0=pts[i0],p1=pts[i0+1];return{x:lerp(p0.x,p1.x,t),y:lerp(p0.y,p1.y,t),a:lerp(p0.a,p1.a,t)}}
  draw(c,X,Y,s=1,wind=0){
    const w=this.w;
    if(this.g<.02){c.fillStyle=css(C.earth,.9);c.beginPath();c.ellipse(X,Y-1,2.2*s,1.6*s,0,0,TAU);c.fill();return}
    if(this.kind==='grass'){
      for(const b of this.blades){const H=this.h*s*b.h*easeOut(this.g);const a=this.base+b.a+wind*.22+this.droopDir*w*w*1.3*Math.sign(b.a||1);
        const tx=X+Math.sin(a)*H,ty=Y-Math.cos(a)*H*(1-.25*w);
        c.strokeStyle=css(mix(C.leaf[b.c],C.dry,ss(.05,.8,w)));c.lineWidth=1.6*s;c.lineCap='round';
        c.beginPath();c.moveTo(X,Y);c.quadraticCurveTo(X+Math.sin(a*.4)*H*.5,Y-H*.55,tx,ty);c.stroke()}
      return;
    }
    const pts=this.stem(X,Y,s,wind);
    if(this.kind==='weed'){
      c.strokeStyle=css(C.weed,.9);c.lineWidth=1.6*s;c.lineCap='round';c.beginPath();c.moveTo(X,Y);
      for(let i=1;i<=8;i++)c.lineTo(pts[i].x+(i%2?2:-2)*s,pts[i].y);c.stroke();
      for(const t of this.thorns){if(t.at>this.g)continue;const p=this.at(pts,t.at);const a=p.a+t.side*1.1;
        c.beginPath();c.moveTo(p.x,p.y);c.lineTo(p.x+Math.sin(a)*5*s,p.y-Math.cos(a)*5*s);c.stroke()}
      const tp=pts[8];c.fillStyle=css(C.weed,.9);c.beginPath();
      for(let i=0;i<9;i++){const a=i/9*TAU,r=(i%2?2:5)*s*this.g;c.lineTo(tp.x+Math.cos(a)*r,tp.y+Math.sin(a)*r)}c.fill();
      return;
    }
    const sc=mix(C.stem,C.dry,ss(.1,.9,w));c.strokeStyle=css(sc);c.lineCap='round';
    for(let i=1;i<=8;i++){c.lineWidth=Math.max(.7,this.thick*s*(1-(i/8)*.6));c.beginPath();c.moveTo(pts[i-1].x,pts[i-1].y);c.lineTo(pts[i].x,pts[i].y);c.stroke()}
    for(const L of this.leaves){if(L.s<.02)continue;const p=this.at(pts,L.at);
      const ang=p.a+L.side*(.95+.9*w)+L.side*wind*.04;const len=L.len*s*easeOut(L.s)*(1-.3*w);
      leaf(c,p.x,p.y,ang,len,len*.36*(1-.45*w),mix(C.leaf[L.c],C.dry,ss(.05,.8,w)))}
    if(this.petals.length&&this.g>.55){
      const tp=pts[8],R=(this.kind==='insight'?12:8.5)*s,pc=mix(C.petals[this.pi],C.dry,w*.7);
      if(this.open<.3){ // a closed bud
        c.save();c.translate(tp.x,tp.y);c.rotate(tp.a);c.fillStyle=css(pc,.9);c.beginPath();c.ellipse(0,-R*.35,R*.32,R*.55,0,0,TAU);c.fill();
        c.fillStyle=css(mix(C.leaf[0],C.dry,w));c.beginPath();c.moveTo(-R*.4,0);c.quadraticCurveTo(-R*.3,-R*.6,0,-R*.5);c.quadraticCurveTo(R*.3,-R*.6,R*.4,0);c.fill();c.restore();
      }
      if(this.open>.05){
        if(C.night||this.kind==='insight'){const gr=c.createRadialGradient(tp.x,tp.y,0,tp.x,tp.y,R*2.6);
          const gc=this.kind==='insight'?C.light:C.petals[this.pi];gr.addColorStop(0,css(gc,(C.night?.28:.22)*this.open*(1-w)));gr.addColorStop(1,css(gc,0));c.fillStyle=gr;c.fillRect(tp.x-R*3,tp.y-R*3,R*6,R*6)}
        const n=this.petals.length;
        for(let i=0;i<n;i++){const p=this.petals[i],k=p.s*this.open;if(k<.02)continue;const a=i/n*TAU+this.ph+tp.a*.4;
          c.save();c.translate(tp.x+Math.cos(a)*R*.55*k,tp.y+Math.sin(a)*R*.5*k);c.rotate(a);c.fillStyle=css(pc,.95);
          c.beginPath();c.ellipse(0,0,R*.55*k,R*.27*k,0,0,TAU);c.fill();
          if(this.pi===4&&!C.night){c.strokeStyle=css(C.earth,.45);c.lineWidth=.6;c.stroke()}
          c.restore()}
        c.fillStyle=css(this.pi===1?C.fire:C.ochre,this.open);c.beginPath();c.arc(tp.x,tp.y,R*.24*this.open,0,TAU);c.fill();
      }
    }
  }
}

/* ================================================================
   The simulated conversation
   ================================================================ */
const TAGNAME={opening:'opening',question:'curious',share:'sharing',vulnerable:'vulnerable',listening:'warm',repair:'repair',insight:'insight',flat:'flat',defensive:'defensive',dismissive:'dismissive',hostile:'hostile'};
function guess(text){
  const t=text.toLowerCase();
  if(/\b(stupid|idiot|ridiculous|shut up|hate|pathetic)\b/.test(t))return 'hostile';
  if(/\b(whatever|wrong|nonsense|overthinking)\b/.test(t))return 'dismissive';
  if(/\b(sorry|apolog|unfair of me|i was wrong)\b/.test(t))return 'repair';
  if(/\b(scared|afraid|never told|honestly i|hard to say|i feel)\b/.test(t))return 'vulnerable';
  if(t.includes('?'))return 'question';
  if(t.split(/\s+/).filter(Boolean).length<4)return 'flat';
  return 'listening';
}

/* ================================================================
   The meadow: one behaviour, four looks.
   D owns the physics (what grows, wilts, falls, rains). A style only
   decides how each thing is drawn.
   ================================================================ */
const HGT={grass:30,leafy:58,bud:92,flower:80,insight:112,weed:50};
G.dir='d';G.style='layers';

/* ---- shared drawing helpers ---- */
function ribbon(c,pts,w0,w1,jit=0){
  const n=pts.length;if(n<2)return;const L=[],R=[];
  for(let i=0;i<n;i++){const p=pts[i],q=pts[Math.min(i+1,n-1)],o=pts[Math.max(i-1,0)];
    const dx=q.x-o.x,dy=q.y-o.y,d=Math.hypot(dx,dy)||1,nx=-dy/d,ny=dx/d;
    const w=Math.max(.15,lerp(w0,w1,i/(n-1))*(1+(jit?Math.sin(i*2.3+p.x*.1)*jit:0)))/2;
    L.push(p.x+nx*w,p.y+ny*w);R.push(p.x-nx*w,p.y-ny*w)}
  c.beginPath();c.moveTo(L[0],L[1]);for(let i=2;i<L.length;i+=2)c.lineTo(L[i],L[i+1]);
  for(let i=R.length-2;i>=0;i-=2)c.lineTo(R[i],R[i+1]);c.closePath();c.fill();
}
function quadPts(x0,y0,cx,cy,x1,y1,n=6){const o=[];for(let i=0;i<=n;i++){const t=i/n,u=1-t;o.push({x:u*u*x0+2*u*t*cx+t*t*x1,y:u*u*y0+2*u*t*cy+t*t*y1})}return o}
function almond(c,x,y,ang,len,wid){c.save();c.translate(x,y);c.rotate(ang);c.beginPath();c.moveTo(0,0);
  c.bezierCurveTo(wid,-len*.28,wid*.7,-len*.78,0,-len);c.bezierCurveTo(-wid*.7,-len*.78,-wid,-len*.28,0,0);c.restore()}
function blob(c,x,y,r,seed,k=.18){c.beginPath();for(let i=0;i<=14;i++){const a=i/14*TAU,rr=r*(1+Math.sin(a*3+seed)*k*.6+Math.sin(a*5+seed*2)*k*.4);
  i?c.lineTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr):c.moveTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr)}c.closePath()}
function halftone(c,W,y0,y1,step,dens,clip){c.save();if(clip){c.beginPath();clip(c);c.clip()}c.beginPath();
  for(let y=y0,row=0;y<y1;y+=step,row++){const off=row%2?step/2:0;for(let x=-step+off;x<W+step;x+=step){const d=dens(x,y);if(d<.03)continue;const r=step*.58*Math.sqrt(Math.min(1,d));c.moveTo(x+r,y);c.arc(x,y,r,0,TAU)}}
  c.fill();c.restore()}
function hillPath(c,h,W,base,amp,bottom){c.moveTo(0,bottom);for(let i=0;i<=60;i++)c.lineTo(i/60*W,base-h[i]*amp);c.lineTo(W,bottom);c.closePath()}
// paper: a still, fine grain and a few fibres, made once
const PAPER=(()=>{const cv=document.createElement('canvas');cv.width=cv.height=320;const c=cv.getContext('2d'),r=rng(5);
  const img=c.createImageData(320,320);for(let i=0;i<img.data.length;i+=4){const v=r();img.data[i]=img.data[i+1]=img.data[i+2]=v<.5?0:255;img.data[i+3]=(Math.abs(v-.5)*2)**3*60}
  c.putImageData(img,0,0);c.lineWidth=.5;for(let i=0;i<90;i++){const x=r()*320,y=r()*320,a=r()*TAU,l=6+r()*16;c.strokeStyle=r()<.5?'rgba(0,0,0,.12)':'rgba(255,255,255,.18)';c.beginPath();c.moveTo(x,y);c.lineTo(x+Math.cos(a)*l,y+Math.sin(a)*l);c.stroke()}
  return cv})();
let paperPat=null;
function paperOver(c,W,H,a){paperPat=paperPat||c.createPattern(PAPER,'repeat');c.save();c.globalAlpha=a;c.fillStyle=paperPat;c.fillRect(0,0,W,H);c.restore()}

/* ---- geometry the styles draw from ---- */
function geom(p,X,Y,s,wind){
  const o={p,kind:p.kind,w:p.w,g:p.g,X,Y,s};
  if(p.g<.02){o.seed=true;return o}
  if(p.kind==='grass'){o.blades=p.blades.map(b=>{const H=p.h*s*b.h*easeOut(p.g),a=p.base+b.a+wind*.22+p.droopDir*p.w*p.w*1.3*Math.sign(b.a||1);
    return{x0:X,y0:Y,cx:X+Math.sin(a*.4)*H*.5,cy:Y-H*.55,x1:X+Math.sin(a)*H,y1:Y-Math.cos(a)*H*(1-.25*p.w),c:b.c}});return o}
  const pts=p.stem(X,Y,s,wind);o.pts=pts;o.thick=p.thick*s;
  if(p.kind==='weed'){o.thorns=p.thorns.filter(t=>t.at<=p.g).map(t=>{const q=p.at(pts,t.at),a=q.a+t.side*1.1;return{x:q.x,y:q.y,x2:q.x+Math.sin(a)*5*s,y2:q.y-Math.cos(a)*5*s}});return o}
  o.leaves=p.leaves.filter(L=>L.s>.02).map(L=>{const q=p.at(pts,L.at),ang=q.a+L.side*(.95+.9*p.w)+L.side*wind*.04,len=L.len*s*easeOut(L.s)*(1-.3*p.w);
    return{x:q.x,y:q.y,ang,len,wid:len*.36*(1-.45*p.w),c:L.c,side:L.side}});
  if(p.petals.length&&p.g>.55){const tp=pts[8],n=p.petals.length;
    o.fl={x:tp.x,y:tp.y,a:tp.a,R:(p.kind==='insight'?12:8.5)*s,open:p.open,pi:p.pi,bud:p.open<.3,insight:p.kind==='insight',
      petals:p.petals.map((q,i)=>({a:i/n*TAU+p.ph+tp.a*.4,k:q.s*p.open}))}}
  return o;
}

/* ================================================================
   Watercolour. Pigment is laid down as a shape, then the water
   carries it: it spreads along the paper's fibres, thins as it goes,
   and gathers in a darker rim where it dries (as in the design
   system's water, density turns to colour like ink in water:
   1 - e^(-k·d), dense in the middle, thinning to nothing).
   Drawn parts (stems, petal curves) stay nearly crisp; shading
   (leaf masses, grass, hills) is where the water is let loose.
   ================================================================ */
const TUNE={wet:.37,edge:.2,gran:.6,pigment:.67,sway:2.15,layers:7,haze:.34,shadow:.64,sunH:.46,warm:.55,rays:.6};

/* ---- noise and the wash itself ---- */
function hash2(x,y,s){let h=(Math.imul(x,374761393)+Math.imul(y,668265263)+Math.imul(s,982451653))|0;h=Math.imul(h^(h>>>13),1274126177);return((h^(h>>>16))>>>0)/4294967296}
function vnoise(x,y,s){const xi=Math.floor(x),yi=Math.floor(y),xf=x-xi,yf=y-yi,u=xf*xf*(3-2*xf),v=yf*yf*(3-2*yf);
  const a=hash2(xi,yi,s),b=hash2(xi+1,yi,s),c=hash2(xi,yi+1,s),d=hash2(xi+1,yi+1,s);return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v}
function simWash(m,w,h,seed,spread=1){
  const n=w*h;let a=new Float32Array(n),b=new Float32Array(n);const fib=new Float32Array(n);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,f=.55*vnoise(x*.16,y*.16,seed)+.3*vnoise(x*.45,y*.45,seed+7)+.15*vnoise(x*1.2,y*1.2,seed+3);
    fib[i]=f;const v=m[i];a[i]=v<=0?0:v>=.999?1:v*(f>.45?1.25:.55)}            // the ragged wet edge catches on the fibres
  const steps=Math.round((2+TUNE.wet*30)*spread);
  for(let s=0;s<steps;s++){for(let y=1;y<h-1;y++){const r=y*w;for(let x=1;x<w-1;x++){const i=r+x;b[i]=a[i]+(.07+.17*fib[i])*(a[i-1]+a[i+1]+a[i-w]+a[i+w]-4*a[i])}}const t=a;a=b;b=t}
  const out=new Float32Array(n),E=TUNE.edge,Gr=TUNE.gran,K=2.4*TUNE.pigment;
  for(let i=0;i<n;i++){const d=a[i];if(d<.004){out[i]=0;continue}
    const rim=ss(.015,.16,d)*(1-ss(.16,.5,d));
    let dens=d*(1-E*.45)+rim*E*.85;
    const g=hash2(i%w,(i/w)|0,seed+11);dens*=(1-Gr*.5*Math.max(0,g-.45)*1.8)*(.85+.3*fib[i]*Gr);
    out[i]=1-Math.exp(-K*dens)}
  return out;
}
function alphaCanvas(out,w,h){const cv=document.createElement('canvas');cv.width=w;cv.height=h;const c=cv.getContext('2d'),img=c.createImageData(w,h);
  for(let i=0;i<out.length;i++){img.data[i*4]=img.data[i*4+1]=img.data[i*4+2]=255;img.data[i*4+3]=Math.min(255,out[i]*255)}c.putImageData(img,0,0);return cv}
function maskOf(cv){const d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data,m=new Float32Array(cv.width*cv.height);for(let i=0;i<m.length;i++)m[i]=d[i*4+3]/255;return m}

/* ---- small washes, made once per setting, then tinted and reused ---- */
const SPR={round:[],leaf:[],long:[]},TINT=new Map();let sprVer=0;
function buildSprites(){
  const S=72;
  for(const shape of ['round','leaf','long'])for(let v=0;v<3;v++){
    const cv=document.createElement('canvas');cv.width=cv.height=S;const c=cv.getContext('2d');c.fillStyle='#fff';const seed=v*31+shape.length*7;
    if(shape==='round'){const R=rng(seed+5);c.beginPath();for(let i=0;i<=24;i++){const a=i/24*TAU,rr=18*(1+.08*Math.sin(a*2+R()*6)+.05*(R()-.5));c.lineTo(36+Math.cos(a)*rr*(1+.1*v),36+Math.sin(a)*rr*(1-.06*v))}c.fill()}
    else if(shape==='leaf'){almond(c,36,64,(v-1)*.08,50,18);c.fill()}
    else{c.beginPath();c.ellipse(36,36,6+v,28,0,0,TAU);c.fill()}
    SPR[shape][v]=alphaCanvas(simWash(maskOf(cv),S,S,seed+sprVer*3,.55),S,S);
  }
  sprVer++;TINT.clear();WASH.clear();
}
function tinted(shape,v,col){const key=shape+v+'|'+(col[0]>>3)+','+(col[1]>>3)+','+(col[2]>>3);let t=TINT.get(key);
  if(!t){t=document.createElement('canvas');t.width=t.height=72;const c=t.getContext('2d');c.drawImage(SPR[shape][v],0,0);c.globalCompositeOperation='source-in';c.fillStyle=css(col);c.fillRect(0,0,72,72);
    if(TINT.size>600)TINT.delete(TINT.keys().next().value);TINT.set(key,t)}return t}
// draw a wash: round/long centred on x,y with size = diameter; leaf anchored at its base, size = length
function wash(c,shape,v,col,a,x,y,size,rot=0,sx=1){if(a<=.01||size<.5)return;const t=tinted(shape,v%3,col);c.save();c.globalAlpha=a;c.translate(x,y);c.rotate(rot);
  if(shape==='leaf'){const k=size/50;c.scale(k*sx,k);c.drawImage(t,-36,-64)}else{const k=size/(shape==='round'?38:56);c.scale(k*sx,k);c.drawImage(t,-36,-36)}c.restore()}
// a big wash for the background: paint a shape, let the water spread it, tint it
// The water's work (simWash) depends only on the shape, so it is done once per shape and size.
// When the conversation moves, the washes are only re-tinted, which is quick: no hitch.
const WASH=new Map();let washSize='';
function bgWash(c,W,H,paint,col,a,seed,scale=4,spread=1){
  const M=10,iw=Math.ceil(W/scale),ih=Math.ceil(H/scale),w=iw+2*M,h=ih+2*M;
  const size=W+'x'+H;if(size!==washSize){WASH.clear();washSize=size}
  const key=seed+'|'+scale+'|'+spread+'|'+(paint.key||'');
  let e=WASH.get(key);
  if(!e){const cv=document.createElement('canvas');cv.width=w;cv.height=h;const m=cv.getContext('2d');
    m.translate(M,M);m.scale(1/scale,1/scale);m.fillStyle='#fff';m.strokeStyle='#fff';
    // what touches the edge of the page keeps going past it, so the edge isn't a dry rim
    m.save();m.translate(-W*.02,0);m.scale(1.04,1);paint(m);m.restore();
    const mask=alphaCanvas(simWash(maskOf(cv),w,h,seed,spread),w,h),tint=document.createElement('canvas');tint.width=w;tint.height=h;
    e={mask,tint,tc:tint.getContext('2d')};WASH.set(key,e)}
  const k=e.tc;k.globalCompositeOperation='copy';k.drawImage(e.mask,0,0);k.globalCompositeOperation='source-in';k.fillStyle=css(col);k.fillRect(0,0,w,h);
  c.save();c.globalAlpha=a;c.imageSmoothingQuality='high';c.drawImage(e.tint,M,M,iw,ih,0,0,iw*scale,ih*scale);c.restore()
}
// ink that is drawn, then softens a little into the paper
function inkLine(c,pts,w0,w1,col,a=.92,jit=.35){const d=TUNE.dilute??.3;
  if(d>.02){c.fillStyle=css(col,.16*d*a);ribbon(c,pts,w0*(1.8+3*d),w1*(1.6+2*d),.4)}
  c.fillStyle=css(col,a);ribbon(c,pts,w0,w1,jit)}
function bird(c,x,y,f,s,col,a){c.strokeStyle=css(col,a);c.lineWidth=1.3*s;c.lineCap='round';c.beginPath();
  c.moveTo(x-7*s,y-(1+3*f)*s);c.quadraticCurveTo(x-3*s,y-(2+2*f)*s,x,y);c.quadraticCurveTo(x+3*s,y-(2+2*f)*s,x+7*s,y-(1+3*f)*s);c.stroke()}

/* Sun rays (crepuscular rays). What they really do:
   - They are parallel shafts of sunlight seen in perspective, so they all fan out from the sun.
   - You only see them where something breaks the light up (clouds, trees, hills): light and shadow alternate.
   - They need something in the air to show (haze, mist, dust), so they are faint and fade with distance.
   - High sun: they fall mostly downward, toward the ground. Low sun: they spread wide, almost sideways,
     and the faint ones climb into the sky above the sun.
   - They are never still: as clouds and leaves move, shafts brighten, fade, and drift a little sideways. */
function sunRays(c,W,H,hz,sp,k,P){
  const str=(TUNE.rays??.6)*k*(.6+TUNE.warm*.6),low=1-TUNE.sunH;
  const centre=Math.PI/2,half=lerp(.75,1.6,low),N=16,reach=Math.hypot(W,H)*.9;
  c.save();c.globalCompositeOperation='lighter';
  for(let i=0;i<N;i++){
    const base=centre-half+(i+.5)/N*half*2,drift=Math.sin(G.t*.05+i*1.7)*.03;
    const a=base+drift,width=.025+.05*vnoise(i*3.1,G.t*.03,17);
    const on=ss(.35,.8,vnoise(i*1.3,G.t*.08,29));          // a shaft shows when the gap in front of the sun opens
    const alpha=.11*str*on;if(alpha<.003)continue;
    const g=c.createRadialGradient(sp.x,sp.y,H*.03,sp.x,sp.y,reach);g.addColorStop(0,css(P.rim,alpha));g.addColorStop(.35,css(P.rim,alpha*.55));g.addColorStop(1,css(P.rim,0));
    c.fillStyle=g;c.beginPath();c.moveTo(sp.x,sp.y);c.lineTo(sp.x+Math.cos(a-width)*reach,sp.y+Math.sin(a-width)*reach);c.lineTo(sp.x+Math.cos(a+width)*reach,sp.y+Math.sin(a+width)*reach);c.fill()}
  // faint upward ones when the sun is low
  if(low>.4)for(let i=0;i<6;i++){const a=-Math.PI/2+(i-2.5)*.32+Math.sin(G.t*.04+i)*.03,on=ss(.4,.8,vnoise(i*2.3,G.t*.07,41)),alpha=.05*str*on*(low-.4)/.6;if(alpha<.003)continue;
    const g=c.createRadialGradient(sp.x,sp.y,H*.03,sp.x,sp.y,reach*.6);g.addColorStop(0,css(P.rim,alpha));g.addColorStop(1,css(P.rim,0));c.fillStyle=g;c.beginPath();c.moveTo(sp.x,sp.y);
    c.lineTo(sp.x+Math.cos(a-.03)*reach,sp.y+Math.sin(a-.03)*reach);c.lineTo(sp.x+Math.cos(a+.03)*reach,sp.y+Math.sin(a+.03)*reach);c.fill()}
  // the glare round the sun itself
  const gl=c.createRadialGradient(sp.x,sp.y,0,sp.x,sp.y,H*.22);gl.addColorStop(0,css(P.rim,.22*str));gl.addColorStop(1,css(P.rim,0));c.fillStyle=gl;c.fillRect(sp.x-H*.22,sp.y-H*.22,H*.44,H*.44);
  c.restore();
}
const STYLES={};

/* ---------- Direction 2 · Watercolour in layers ----------
   No ink. Hills recede in washes, each a little paler and bluer, each
   casting a soft shadow on the one behind, under a low or high sun. */
STYLES.layers={
  pal(){const n=C.night,wm=TUNE.warm;
    return n?{paper:hex('#0F1517'),skyTop:hex('#0B1A22'),skyLow:mix(hex('#1E3440'),hex('#3A2E2A'),wm*.6),sun:hex('#E8E4D8'),
        near:hex('#2C5A46'),far:hex('#2A4A55'),dryNear:hex('#4E4434'),dryFar:hex('#3C3C3A'),dark:hex('#05090A'),leaf:hex('#4E9C74'),leaf2:hex('#3D7F66'),dry:hex('#A8895E'),stroke:hex('#9FD2B4'),cloud:hex('#2E3A3E'),rim:hex('#E8E4D8')}
      :{paper:hex('#F4EFE6'),skyTop:mix(hex('#BFD6E0'),hex('#F1D3AE'),wm),skyLow:mix(hex('#F2EEE3'),hex('#F6B66E'),wm),sun:mix(hex('#FFF4D8'),hex('#F59A3C'),wm),
        near:mix(hex('#5D8A50'),hex('#6E7A3C'),wm*.5),far:mix(hex('#8DB0B0'),hex('#C79A7A'),wm*.6),dryNear:hex('#B08F5A'),dryFar:hex('#CDBA98'),dark:mix(hex('#24364A'),hex('#5A2A1E'),wm),
        leaf:hex('#6E9A5E'),leaf2:hex('#4F7F55'),dry:hex('#BC9255'),stroke:mix(hex('#2F4A30'),hex('#4A3A1E'),wm*.5),cloud:hex('#9A9C99'),rim:hex('#FFD58A')}},
  sunPos(W,H,hz){return{x:W*.76,y:lerp(hz-H*.15,H*.11,TUNE.sunH)}},
  bg(c,W,H,hz,fg,V,D){const P=this.P=this.pal(),k=ss(.25,.8,V);
    c.fillStyle=css(P.paper);c.fillRect(0,0,W,H);
    // sky wash: top colour fading into the horizon colour, the sun's warmth around it
    const sp=this.sunPos(W,H,hz);
    bgWash(c,W,H,m=>{const g=m.createLinearGradient(0,0,0,hz);g.addColorStop(0,'rgba(255,255,255,.95)');g.addColorStop(1,'rgba(255,255,255,.25)');m.fillStyle=g;m.fillRect(0,0,W,hz+H*.05)},P.skyTop,.75*(.5+.5*k),3,6,.6);
    bgWash(c,W,H,m=>{const g=m.createRadialGradient(sp.x,sp.y,0,sp.x,sp.y,H*.7);g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(1,'rgba(255,255,255,0)');m.fillStyle=g;m.fillRect(0,0,W,hz+H*.05)},P.skyLow,.6*(.4+.6*k),4,6,.6);
    // the hills: far to near, each paler and closer to the sky the further it is
    const N=Math.round(TUNE.layers);
    for(let i=0;i<N;i++){const t=N===1?1:i/(N-1),prof=D.layerProf[i%D.layerProf.length];
      if(i===1||N<2&&i===0)bgWash(c,W,H,m=>{m.beginPath();m.arc(sp.x,sp.y,H*.045,0,TAU);m.fill()},P.sun,(C.night?.75:.95)*(.4+.6*k),5,3,.6);
      const base=lerp(hz-H*.13,hz+H*.01,t),amp=H*lerp(.035,.06,t);
      const col=mix(mix(mix(P.dryFar,P.far,k),mix(P.dryNear,P.near,k),t),P.skyLow,TUNE.haze*(1-t)*.7);
      const shape=(m,dy=0)=>{m.beginPath();m.moveTo(0,H);for(let j=0;j<=60;j++)m.lineTo(j/60*W,base+dy-prof[j]*amp);m.lineTo(W,H);m.closePath();m.fill()};
      if(i>0&&TUNE.shadow>.02)bgWash(c,W,H,m=>shape(m,-H*.016),P.dark,.5*TUNE.shadow*(C.night?1.3:1),61+i,4,.7);
      bgWash(c,W,H,m=>shape(m),col,lerp(.75,.95,t),71+i,4);
    }
    // meadow in front
    bgWash(c,W,H,m=>{m.beginPath();m.moveTo(0,H);for(let i=0;i<=40;i++)m.lineTo(i/40*W,hz+H*.03+Math.sin(i*1.1)*4);m.lineTo(W,H);m.fill()},mix(P.dryNear,P.near,k),.7+D.wet*.1,91,4);
    if(TUNE.shadow>.02)bgWash(c,W,H,m=>{m.beginPath();m.moveTo(0,hz+H*.06);for(let i=0;i<=40;i++)m.lineTo(i/40*W,hz+H*.018+Math.sin(i*1.1)*4);m.lineTo(W,hz+H*.06);m.fill()},P.dark,.3*TUNE.shadow,93,4,.7);
    bgWash(c,W,H,m=>{for(let i=0;i<14;i++){const x=hash2(i,1,5)*W,y=fg+hash2(i,2,5)*(H-fg),r=H*(.04+hash2(i,3,5)*.06);m.beginPath();m.ellipse(x,y,r*2.4,r*.7,0,0,TAU);m.fill()}},mix(P.leaf2,P.dry,1-k),.35,41,4);
  },
  sky(c,W,H,hz,V,D){const P=this.P,sp=this.sunPos(W,H,hz),k=ss(.35,.9,V);
    // light from living light: soft shafts, warmer and stronger the lower the sun
    if(!C.night&&k>.05&&(TUNE.rays??.6)>.01)sunRays(c,W,H,hz,sp,k,P);
    if(C.night)for(const s of D.stars){c.fillStyle=css(P.sun,(.2+.35*Math.sin(G.t*.8+s.tw)**2)*V);c.fillRect(s.nx*W,s.ny*hz*.8,s.r,s.r)}
    const cloud=clamp((.55-V)*1.8)+D.rainT*.15;
    if(cloud>.01)for(const k2 of D.clouds){const x=((k2.nx+G.t*k2.sp)%1.3-.15)*W,y=k2.ny*H*.8,w=k2.w*W;
      wash(c,'round',k2.ny*10|0,P.cloud,.45*clamp(cloud),x,y,w*.35,0,3.4)}
  },
  tree(c,T){const P=this.P,V=G.V,col=mix(P.dry,P.leaf,ss(.35,.75,V)),col2=mix(P.dry,P.leaf2,ss(.35,.75,V)),trunk=mix(P.stroke,P.skyLow,.25);
    for(const b of T.segs){c.fillStyle=css(trunk,.16);ribbon(c,b.pts,b.w0*2.2,b.w1*1.8)}for(const b of T.segs){c.fillStyle=css(trunk,.88);ribbon(c,b.pts,b.w0,b.w1,b.d<1?.04:.15);if(b.d>0){c.beginPath();c.arc(b.x1,b.y1,b.w0*.5,0,TAU);c.fill()}}
    for(const t of T.tips){wash(c,'round',t.c,t.c%2?col:col2,.6*t.on,t.x+2,t.y,t.r*3.2);
      if(!C.night&&TUNE.warm>.4)wash(c,'round',(t.c+1)%3,P.rim,.25*t.on*TUNE.warm*ss(.4,.9,V),t.x+t.r*.6,t.y-t.r*.4,t.r*1.6);
      if(t.bl)wash(c,'round',t.c,C.petals[t.c%3],.75*t.bl,t.x-t.r*.3,t.y-t.r*.4,Math.max(3,t.r*.6))}
  },
  blade(c,b){const P=this.P;
    if(b.i%4===0)wash(c,'long',b.i%3,mix(P.leaf,P.dry,b.dry),.3*(.4+.6*b.ny),(b.x0+b.x1)/2,(b.y0+b.y1)/2,Math.hypot(b.x1-b.x0,b.y1-b.y0)*1.1,Math.atan2(b.x1-b.x0,b.y0-b.y1),1.4);
    c.fillStyle=css(mix(P.stroke,P.dry,b.dry*.8),.25+.45*b.ny);ribbon(c,quadPts(b.x0,b.y0,b.cx,b.cy,b.x1,b.y1,5),1.4*b.s,.2);
    if(!C.night&&TUNE.warm>.5&&b.i%3===0){c.strokeStyle=css(P.rim,.5*(TUNE.warm-.4)*b.ny*ss(.35,.9,G.V));c.lineWidth=.7;const q=quadPts(b.x0,b.y0,b.cx,b.cy,b.x1,b.y1,4);c.beginPath();q.slice(2).forEach((p,i)=>i?c.lineTo(p.x+.7,p.y):c.moveTo(p.x+.7,p.y));c.stroke()}},
  plant(c,o){const P=this.P,w=o.w;
    if(o.seed){c.fillStyle=css(P.stroke,.8);c.beginPath();c.arc(o.X,o.Y-1,1.6*o.s,0,TAU);c.fill();return}
    const sc=mix(P.stroke,P.dry,ss(.1,.9,w));
    if(o.blades){for(const b of o.blades){wash(c,'long',1,mix(P.leaf,P.dry,ss(.05,.8,w)),.4,(b.x0+b.x1)/2,(b.y0+b.y1)/2,Math.hypot(b.x1-b.x0,b.y1-b.y0),Math.atan2(b.x1-b.x0,b.y0-b.y1),1.5);
      c.fillStyle=css(sc,.75);ribbon(c,quadPts(b.x0,b.y0,b.cx,b.cy,b.x1,b.y1,5),1.5*o.s,.2)}return}
    if(o.kind==='weed'){wash(c,'round',2,P.dark,.15,o.pts[6].x,o.pts[6].y,20*o.s);c.fillStyle=css(P.dark,.85);ribbon(c,o.pts,2*o.s,.6,1.2);return}
    const wc=mix(P.leaf,P.dry,ss(.05,.8,w)),wc2=mix(P.leaf2,P.dry,ss(.05,.8,w));
    c.fillStyle=css(sc,.2);ribbon(c,o.pts,o.thick*2.6,1);c.fillStyle=css(sc,.85);ribbon(c,o.pts,o.thick*1.1,.45,.3);
    for(const L of o.leaves){wash(c,'leaf',L.c,L.c%2?wc:wc2,.9,L.x,L.y,L.len*1.2,L.ang,1.2);
      c.strokeStyle=css(mix(wc2,P.stroke,.5),.55);c.lineWidth=.7;const sx=Math.sin(L.ang),cy=-Math.cos(L.ang);c.beginPath();c.moveTo(L.x,L.y);c.lineTo(L.x+sx*L.len*.85,L.y+cy*L.len*.85);c.stroke()}
    const f=o.fl;if(!f)return;const pc=mix(C.petals[f.pi],P.dry,w*.7);
    if(f.bud)wash(c,'leaf',1,pc,.85,f.x,f.y+f.R*.2,f.R*1.2,f.a);
    if(!C.night&&f.open>.1&&TUNE.warm>.3)wash(c,'round',0,P.rim,.35*f.open*TUNE.warm,f.x,f.y,f.R*3);
    for(const q of f.petals){if(q.k<.02)continue;wash(c,'round',(q.a*3|0)%3,pc,.85,f.x+Math.cos(q.a)*f.R*.62*q.k,f.y+Math.sin(q.a)*f.R*.56*q.k,f.R*1.15*q.k,q.a,1.7)}
    if(f.open>.2){c.strokeStyle=css(mix(pc,P.dark,.45),.5);c.lineWidth=.7;for(const q of f.petals){if(q.k<.2)continue;c.beginPath();c.ellipse(f.x+Math.cos(q.a)*f.R*.55*q.k,f.y+Math.sin(q.a)*f.R*.5*q.k,f.R*.55*q.k,f.R*.27*q.k,q.a,-.6,1.6);c.stroke()}
      wash(c,'round',2,f.insight?C.light:mix(C.ochre,P.dark,.2),.95,f.x,f.y,f.R*.6*f.open)}
  },
  particle(c,p,a){const P=this.P;
    if(p.type==='leaf'){wash(c,'leaf',1,P.dry,.85*a,p.x,p.y,p.size*1.3,p.rot);return true}
    if(p.type==='petal'){wash(c,'round',1,p.col,.75*a,p.x,p.y,p.size*1.6,p.rot,1.6);return true}
    if(p.type==='rain'){c.strokeStyle=css(C.night?P.sun:P.dark,.22*a);c.lineWidth=.7;c.beginPath();c.moveTo(p.x,p.y);c.lineTo(p.x-p.vx*.025,p.y-p.vy*.03);c.stroke();return true}
    if(p.type==='butterfly'){bird(c,p.x,p.y-20,Math.sin(p.age*7+p.seed),1,mix(P.stroke,P.skyLow,.2),.75*a);return true}
  },
  post(c,W,H){paperOver(c,W,H,C.night?.2:.36)},
};

/* ================================================================
   The meadow itself (same physics as before)
   ================================================================ */
const D={
  plants:[],layer:[],parts:new Particles(),rainT:0,wet:0,tg:[.3,.3],W:0,H:0,
  init(cv){this.cv=cv;this.c=this.cv.getContext('2d');const r=rng(21);
    this.bg=document.createElement('canvas');this.bgc=this.bg.getContext('2d');
    this.blades=Array.from({length:420},(_,i)=>({i,nx:r(),ny:Math.pow(r(),.8),h:.5+r()*.5,c:r()*3|0,lean:(r()-.5)*.5,blade:1}));
    this.stars=Array.from({length:140},()=>({nx:r(),ny:r()*.55,r:.4+r()*1.1,tw:r()*TAU}));
    this.motes=Array.from({length:140},()=>({x:r(),y:.05+r()*.9,vx:(r()-.3)*.004,f:.2+r()*.5,p:r()*TAU,r:.6+r()*1.3}));
    this.layerProf=Array.from({length:8},(_,k)=>Array.from({length:61},(_,i)=>Math.sin(i*(.12+k*.02)+k*1.7)*.5+Math.sin(i*(.33+k*.03)+k)*.3+vnoise(i*.4,k,9)*.25));
    this.hills=[0,1].map(k=>Array.from({length:61},(_,i)=>Math.sin(i*.17+k*2)*.5+Math.sin(i*.41+k)*.25+r()*.08));
    this.clouds=Array.from({length:7},()=>({nx:r(),ny:.06+r()*.3,w:.12+r()*.18,sp:.004+r()*.006}));
    // trees: each branch knows its parent, so it bends from where it grows and sways with what holds it.
    // widths follow the pipe rule: a branch is as thick as all the twigs it carries put together (w² = Σ w²)
    this.trees=[0,1].map(k=>{const R=rng(k?99:42),nodes=[];
      const grow=(parent,rel,len,d)=>{const n={parent,rel,len,d,bend:(R()-.5)*.35,kids:[],leaves:0,tip:null};nodes.push(n);if(parent)parent.kids.push(n);
        if(d>=5){n.tip={th:.25+R()*.6,r:.07+R()*.05,c:R()*3|0,on:0,bl:R()};return n}
        // one leader carries on nearly straight; side branches leave at a wider angle and stay shorter
        const side=d<1?2:1+(R()<.55?1:0)+(R()<.25?1:0),lead=d>0||R()<.5;
        if(lead)grow(n,(R()-.5)*.25,len*(.74+R()*.1),d+1);
        for(let i=0;i<side;i++){const sgn=(i%2?1:-1)*(R()<.5?1:-1);grow(n,sgn*(.5+R()*.45),len*(.58+R()*.14),d+1)}
        return n};
      const root=grow(null,(R()-.5)*.08,1.45,0);
      const count=n=>n.leaves=n.tip?1:n.kids.reduce((a,c)=>a+count(c),0);count(root);
      return{nodes,root,owner:k?0:1}});
  },
  hz(){return this.H*.6},fg(){return this.H*.74},
  onMessage(m){
    if(m.tag==='hostile'){gust(1.2);this.addPlant(new Plant({kind:'weed',author:m.a,nx:Math.random(),ny:.2+Math.random()*.8,h:46}));return}
    if(m.tag==='dismissive'||m.tag==='defensive'){gust(.9);return}
    if(m.tag==='flat'){gust(.4);return}
    if(m.tag==='repair')this.rainT=4;
    const kind=KIND[m.tag];if(!kind)return;
    const nx=m.a===1?Math.random()*.55:.45+Math.random()*.55;
    this.addPlant(new Plant({kind,author:m.a,nx,ny:.25+Math.random()*.75,h:HGT[kind]*(.85+Math.random()*.4),bias:(Math.random()-.5)*.12}));
  },
  addPlant(p){this.plants.push(p);this.layer=[...this.blades,...this.plants].sort((a,b)=>a.ny-b.ny)},
  emit(type,pl,o){const s=.6+pl.ny*.8,X=pl.nx*D.W,Y=D.fg()+pl.ny*(D.H-D.fg());
    D.parts.add({type,x:X,y:Y-pl.h*s*easeOut(pl.g)*(type==='leaf'?o.at:1),vy:-3,vr:(Math.random()-.5)*3,rot:Math.random()*TAU,size:(type==='leaf'?o.len*.8:3.2)*s,
      col:type==='leaf'?C.dry:mix(C.petals[pl.pi],C.dry,.3),floor:Y+4,life:14})},
  update(dt){
    for(const p of this.plants)p.update(dt,this.emit);
    const before=this.plants.length;this.plants=this.plants.filter(p=>!(p.kind==='weed'&&p.g<.01&&p.age>3));
    if(this.plants.length!==before)this.layer=[...this.blades,...this.plants].sort((a,b)=>a.ny-b.ny);
    for(const k of [0,1]){const target=Math.min(1,.3+.08*G.good[k]);if(G.V>.45)this.tg[k]+=(target-this.tg[k])*Math.min(1,dt*.35)}
    if(this.rainT>0){this.rainT-=dt;this.wet=Math.min(1,this.wet+dt*.3);
      for(let i=0;i<6;i++)this.parts.add({type:'rain',x:Math.random()*this.W*1.15,y:-10,vx:-40,vy:620,life:3,floor:this.fg()+Math.random()*(this.H-this.fg())})}
    else this.wet=Math.max(0,this.wet-dt*.02);
    if(!G.rm){
      const ff=this.parts.a.filter(p=>p.type==='firefly').length,want=C.night&&G.style!=='light'?Math.round(30*ss(.55,1,G.V)):0;
      if(ff<want&&Math.random()<.3)this.parts.add({type:'firefly',x:Math.random()*this.W,y:this.hz()+Math.random()*(this.H-this.hz())*.9,life:6+Math.random()*6});
      const bf=this.parts.a.filter(p=>p.type==='butterfly').length,wb=!C.night?Math.round(5*(TUNE.birds??1)*ss(.72,1,G.V)):0;
      if(bf<wb&&Math.random()<.02)this.parts.add({type:'butterfly',x:-10,y:this.fg()-20-Math.random()*this.H*.25,life:40,col:C.petals[[0,1,3,4][Math.random()*4|0]]});
      if(G.V<.3&&Math.random()<.25)this.parts.add({type:'leaf',x:-10,y:this.fg()+Math.random()*(this.H-this.fg()),vx:80,vy:-10,rot:Math.random()*TAU,vr:4,size:5,col:C.dry,floor:1e9,life:12});
    }
    this.parts.update(dt);
  },
  treeGeom(t,X,Y,L,g){
    const V=G.V,maxD=g*6,segs=[],tips=[],total=t.root.leaves,kW=L*.12/Math.sqrt(total);
    const wind=windAt(X)*(TUNE.sway??1),breathe=G.rm?0:Math.sin(G.t*.6+X)*.012;
    const rad=n=>kW*Math.sqrt(n.leaves);
    const walk=(n,x,y,a0)=>{if(n.d>maxD)return;const part=clamp(maxD-n.d);
      // thinner branches give more to the wind; each adds to what its parent already leans
      const flex=1/(1+rad(n)/(kW*1.6));const a1=a0+n.rel+(wind*.035+breathe)*flex*(n.d+1)*.6;
      const pts=[{x,y}],steps=6,seg=n.len*L*easeOut(part)/steps;let px=x,py=y;
      for(let i=1;i<=steps;i++){const f=i/steps,a=lerp(a0,a1,ss(0,.55,f))+n.bend*Math.sin(Math.PI*f)*.6;px+=Math.sin(a)*seg;py-=Math.cos(a)*seg;pts.push({x:px,y:py})}
      const w0=rad(n)*(n.d===0?1.35:1),w1=n.kids.length&&part>=1?Math.max(...n.kids.map(rad))*1.02:rad(n)*.55;
      segs.push({pts,w0,w1,d:n.d,x1:x,y1:y,x2:px,y2:py,w:w0});
      if(n.d===0){const f=[pts[0],{x:lerp(pts[0].x,pts[1].x,.5),y:lerp(pts[0].y,pts[1].y,.5)}];segs.unshift({pts:f,w0:w0*2,w1:w0*1.05,d:-1,x1:x,y1:y,x2:f[1].x,y2:f[1].y,w:w0})}
      if(n.tip&&maxD>=4.2){const tp=n.tip,on=V>tp.th&&maxD>=4.6;
        if(!on&&tp.on>.6&&!G.rm&&V<tp.th)this.parts.add({type:'leaf',x:px,y:py,vy:0,vx:10,rot:Math.random()*TAU,vr:3,size:5,col:C.dry,floor:this.fg()+Math.random()*40,life:14});
        tp.on+=((on?1:0)-tp.on)*.03;
        if(tp.on>.02)tips.push({x:px,y:py,r:tp.r*L*3.6*ss(4.2,5.6,maxD),on:tp.on,c:tp.c,bl:V>.85&&tp.bl<.5?ss(.85,.95,V):0})}
      if(part>=1)for(const k of n.kids)walk(k,px,py,a1)};
    walk(t.root,X,Y,0);
    return{segs,tips,owner:t.owner};
  },
  draw(){
    const st=STYLES[G.style],c=this.c,W=this.W,H=this.H,V=G.V,hz=this.hz(),fg=this.fg();
    const key=[G.style,C.night,Math.round(V*40),Math.round(this.wet*10),W,H,sprVer,JSON.stringify(TUNE)].join('|');
    if(this.bgKey!==key){
      // every wash is made at a quarter of the page's size, so the background is put together at that size too
      // and stretched once: sixteen times fewer pixels to blend when the conversation moves.
      const bw=Math.ceil(W/4),bh=Math.ceil(H/4);if(this.bg.width!==bw||this.bg.height!==bh){this.bg.width=bw;this.bg.height=bh}
      this.bgc.setTransform(bw/W,0,0,bh/H,0,0);st.bg(this.bgc,W,H,hz,fg,V,this);this.bgKey=key}
    c.save();c.imageSmoothingQuality='high';c.drawImage(this.bg,0,0,W,H);c.restore();
    st.P=st.P||st.pal();
    st.sky(c,W,H,hz,V,this);
    const trees=this.trees.map((t,k)=>this.treeGeom(t,k===0?W*.13:W*.87,hz-H*.015,H*.085,this.tg[t.owner]));
    const grow=.3+.7*ss(.15,.8,V),dryK=1-ss(.25,.7,V);
    const items=this.layer.map(it=>{const s=.55+it.ny*.85,X=it.nx*W,Y=fg+it.ny*(H-fg)-(1-it.ny)*(fg-hz)*.55;
      if(it.blade){const h=(10+it.h*22)*s*grow,a=it.lean+windAt(X)*.2*TUNE.sway;return{b:{i:it.i,x0:X,y0:Y,cx:X+Math.sin(a)*h*.4,cy:Y-h*.6,x1:X+Math.sin(a)*h,y1:Y-Math.cos(a)*h,s,ny:it.ny,c:it.c,dry:dryK}}}
      const o=geom(it,X,Y,s,windAt(X)*TUNE.sway);if(o.fl)o.fl.author=it.author;return{o}});
    for(const pass of (st.passes||[null])){
      c.save();if(pass)st.begin(c,pass);
      for(const t of trees)st.tree(c,t,pass);
      for(const it of items)it.b?st.blade(c,it.b,pass):st.plant(c,it.o,pass);
      for(const p of this.parts.a){const fade=Math.min(1,p.age/.3)*(p.rest?1-p.rest/6:1)*Math.min(1,(p.life-p.age)/.8);if(fade<=0)continue;
        if(!(st.particle&&st.particle(c,p,fade,pass))&&!pass){const keep=this.parts.a;this.parts.a=[p];this.parts.draw(c);this.parts.a=keep}}
      c.restore();
    }
    st.post&&st.post(c,W,H,V);
  },
};
const DIRS=[D];

/* ---- the look: Morning, with Flow's values ---- */
const Q={opening:.3,question:.6,share:.65,vulnerable:.9,listening:.7,warm:.85,repair:.8,insight:.9,flat:-.1,defensive:-.35,dismissive:-.5,hostile:-.9};

function fit(o){const r=o.cv.getBoundingClientRect(),dpr=Math.min(2,devicePixelRatio||1);
  if(r.width<1)return false;const w=Math.round(r.width*dpr),h=Math.round(r.height*dpr);
  if(o.cv.width!==w||o.cv.height!==h){o.cv.width=w;o.cv.height=h}o.c.setTransform(dpr,0,0,dpr,0,0);o.W=r.width;o.H=r.height;return true}
function tick(dt){G.t+=dt;G.V+=(G.T-G.V)*(1-Math.exp(-dt*.45));G.gusts=G.gusts.filter(g=>G.t-g.t0<6);D.update(dt)}
let started=false,last=0,running=true;
function frame(now){if(!running){started=false;return}const dt=Math.min(.05,(now-last)/1000);last=now;tick(dt);if(fit(D))D.draw();requestAnimationFrame(frame)}
function start(){if(started)return;started=true;last=performance.now();requestAnimationFrame(frame)}
function onTheme(){readPalette();for(const k in STYLES)STYLES[k].P=null;D.bgKey=null}

window.EGGarden={
  mount(cv){readPalette();D.init(cv);buildSprites();
    new MutationObserver(onTheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change',onTheme);
    new ResizeObserver(()=>{D.bgKey=null}).observe(cv);
    document.addEventListener('visibilitychange',()=>{running=!document.hidden;if(running)start()});
    if(fit(D))D.draw();start()},
  // a participant's message: mine is true for this reader's own words
  // reading is the facilitator's { kind, care } from the server; without it, a light guess from the words
  message(text,{mine=false,reading=null}={}){
    const ok=reading&&KIND.hasOwnProperty(reading.kind)&&Number.isFinite(reading.care);
    const tag=ok?reading.kind:guess(text),q=ok?clamp(reading.care,-1,1):(Q[tag]??.4),a=mine?0:1;
    G.T=clamp(G.T+(q>0?q*.12:q*.26),.04,1);if(q>=.3)G.good[a]++;
    D.onMessage({a,q,tag,t:text});
    return {tag,q};
  },
  // let a reloaded conversation arrive grown, rather than replaying every message
  settle(){G.V=G.T;for(let i=0;i<200;i++)tick(1/20)},
  get health(){return G.V},
};
})();
