/* GloriusRails fleet + procedural 3D models (glTF: +Y up, +Z forward, metres).
   Compositions are the typical unit per route, not the unit running that day.
   Reference for formations: vagonweb.cz */
(function(){
// id: [label, cars, carLength, noseLength, decks, end, body, stripe, window band, nose]
// end: H = streamlined cab car, P = power car, L = locomotive + coaches
const F={
 etr1000:["Frecciarossa 1000 (ETR 400)",8,25.2,9,1,"H","#b0101c","#d9d9d9","#111418","#b0101c"],
 etr500:["ETR 500 Frecciarossa",13,26,7,1,"P","#b0101c","#d9d9d9","#15181c","#b0101c"],
 etr600:["Frecciarossa/Frecciargento ETR 600",7,26.5,7,1,"H","#e8e8e8","#b0101c","#15181c","#b0101c"],
 agv:["Italo AGV 575",11,18.5,8,1,"H","#7a0c20","#c5a253","#111111","#7a0c20"],
 evo:["Italo EVO (ETR 675)",7,26.2,7,1,"H","#7a0c20","#c5a253","#111111","#7a0c20"],
 duplex:["TGV inOui Duplex",10,20,8,2,"P","#e9ebee","#8b1e5b","#2b3038","#8b1e5b"],
 ouigo:["TGV OUIGO Duplex",10,20,8,2,"P","#1fa4d8","#e5006d","#20252c","#1fa4d8"],
 lyria:["TGV Lyria Duplex",10,20,8,2,"P","#e9ebee","#e30613","#2b3038","#e30613"],
 ice1:["ICE 1",14,26,6,1,"P","#f2f2f2","#ec0016","#1a1d22","#f2f2f2"],
 ice3:["ICE 3",8,25,8,1,"H","#f2f2f2","#ec0016","#1a1d22","#f2f2f2"],
 ice4:["ICE 4",12,28.5,6,1,"H","#f2f2f2","#ec0016","#1a1d22","#f2f2f2"],
 e320:["Eurostar e320",16,25,8,1,"H","#e8e8ea","#f2c200","#10163a","#10163a"],
 s103:["Renfe AVE S-103",8,25,8,1,"H","#f4f4f4","#6a1b6e","#1c1f26","#f4f4f4"],
 railjet:["ÖBB Railjet (Taurus + 7)",8,26,3,1,"L","#8d1b2c","#c9c9c9","#1a1a1a","#8d1b2c"],
 ic_it:["E.464 + Intercity coaches",8,26,2,1,"L","#e8e8e8","#12347a","#20242c","#12347a"],
 pop:["Pop (ETR 104)",4,21,4,1,"H","#e9ecef","#00875a","#14233f","#14233f"],
 rock:["Rock (ETR 521)",5,27,4,2,"H","#e9ecef","#00875a","#14233f","#14233f"],
 caravaggio:["Caravaggio (Trenord)",5,27,4,2,"H","#f2f2f2","#00873e","#16261c","#00873e"],
 minuetto:["Minuetto",3,17,4,1,"H","#e9ecef","#1b4f9c","#1c2430","#1b4f9c"]
};
// Eastern Europe. Field 11: locomotive colour; field 12: diesel
const E=(id,label,cars,len,nose,decks,end,body,stripe,glass,front,diesel)=>F[id]=[label,cars,len,nose,decks,end,body,stripe,glass,front,front,diesel];
E("ed250","PKP ED250 Pendolino",7,26,7,1,"H","#e9ebee","#e2001a","#14213d","#14213d");
E("pkp","PKP EU07 + Intercity coaches",8,26,2,1,"L","#e9ebee","#f28c00","#14213d","#1d3c78");
E("cdpen","ČD Pendolino 680",7,26,7,1,"H","#f2f2f2","#1b4f9c","#14181f","#1b4f9c");
E("cdrj","ČD Railjet (Taurus + 7)",8,26,3,1,"L","#123a6b","#00a3e0","#0d1420","#123a6b");
E("zssk","ZSSK Vectron 383 + coaches",8,26,2,1,"L","#f0f0f0","#d0112b","#1c2128","#d0112b");
E("mavic","MÁV Vectron + IC coaches",8,26,2,1,"L","#1f4e8c","#f2c200","#12161d","#20386b");
E("mavflirt","MÁV-START FLIRT",4,19,5,1,"H","#f2f2f2","#d52b1e","#1b1f26","#20386b");
E("cfr","CFR Class 40 + coaches",6,26,1,1,"L","#e8e8e8","#1b4f9c","#1c2430","#1b4f9c");
E("bdz","BDŽ Class 44 + coaches",5,26,1,1,"L","#e8e8e8","#00754a","#1c2430","#c8102e");
E("srb","Srbija Voz FLIRT",4,19,5,1,"H","#f4f4f4","#c8102e","#1b1f26","#c8102e");
E("hzdmu","HŽPP 7022 DMU",2,21,4,1,"H","#e9ecef","#1b4f9c","#18202c","#1b4f9c",true);
E("hrcs2","UZ Hyundai Rotem HRCS2",9,19.5,5,1,"H","#1456b8","#ffd700","#111a2b","#1456b8");
E("sapsan","Sapsan (Velaro RUS)",10,25,8,1,"H","#e4e6ea","#d0112b","#1c1f26","#e4e6ea");
E("lastochka","Lastochka (ES2G)",5,25,5,1,"H","#d9dce0","#d0112b","#1c1f26","#d0112b");
E("elron","Elron FLIRT",4,19,5,1,"H","#f28c00","#f2f2f2","#1b1f26","#f28c00");
E("vivi","Vivi Škoda 16Ev",4,27,5,1,"H","#f2f2f2","#6cc24a","#1b1f26","#2b2f36");
E("ltg","LTG Link Pesa 730ML",3,18,4,1,"H","#f2f2f2","#e30613","#1b1f26","#e30613",true);
function fleetFor(t){
  const o=t.operator||"",s=t.service||"",c=t.country;
  if(t.type==="freight") return null;
  if(o==="Italo") return /Venezia/.test((t.stops||[]).join())?"evo":"agv";
  if(o.startsWith("Trenitalia")){
    if(/Frecciargento/i.test(s)) return "etr600";
    if(/Frecciarossa/i.test(s)) return "etr1000";
    if(/Intercity/i.test(s)) return "ic_it";
    if(t.electrified===false) return "minuetto";
    return /Veloce/i.test(s)?"rock":"pop";
  }
  if(o==="Trenord") return t.electrified===false?"minuetto":"caravaggio";
  if(o==="SNCF") return /OUIGO/i.test(s)?"ouigo":/Lyria/i.test(s)?"lyria":/TGV/i.test(s)?"duplex":/^ICE/.test(s)?"ice3":null;
  if(o==="Deutsche Bahn"&&/^ICE/.test(s)){
    const st=(t.stops||[]).join();
    return /Köln.*Frankfurt Flug/.test(st)?"ice3":/Hamburg.*München|Berlin.*München/.test(st)?"ice4":/Dresden/.test(st)?"ice1":"ice4";
  }
  if(o==="Eurostar") return "e320";
  if(o==="Renfe"&&/^AVE/.test(s)) return "s103";
  if(o==="ÖBB"&&/Railjet/i.test(s)) return "railjet";
  if(o==="PKP Intercity") return /EIP|Pendolino|Express InterCity Premium/i.test(s)?"ed250":"pkp";
  if(o.startsWith("České dráhy")||o==="ČD / PID"){ if(/Pendolino|SC\b/i.test(s)) return "cdpen"; return /Railjet/i.test(s)?"cdrj":null; }
  if(o==="ZSSK") return "zssk";
  if(o.startsWith("MÁV")) return /InterCity|^IC|EuroCity/i.test(s)?"mavic":"mavflirt";
  if(o==="CFR Călători") return "cfr";
  if(o==="BDŽ") return "bdz";
  if(o==="Srbija Voz") return "srb";
  if(o==="HŽ Putnički"&&t.electrified===false) return "hzdmu";
  if(o==="Ukrzaliznytsia") return /Intercity\+|InterCity|IC\+/i.test(s)?"hrcs2":null;
  if(o==="RZD") return /Sapsan/i.test(s)?"sapsan":/Lastochka/i.test(s)?"lastochka":null;
  if(o==="Elron") return "elron";
  if(o==="Pasažieru vilciens") return "vivi";
  if(o==="LTG Link") return "ltg";
  return null;
}
/* ---- geometry ---- */
function builder(){
  const m={};
  const tri=(col,a,b,c)=>{
    const u=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],v=[c[0]-a[0],c[1]-a[1],c[2]-a[2]];
    let n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    const l=Math.hypot(...n)||1; n=n.map(x=>x/l);
    const g=m[col]||(m[col]={p:[],n:[]});
    for(const q of [a,b,c]){ g.p.push(...q); g.n.push(...n); }
  };
  const quad=(col,a,b,c,d)=>{ tri(col,a,b,c); tri(col,a,c,d); };
  // prism between two cross-sections [z, halfWidth, yBottom, yTop]
  const seg=(col,A,B,caps=true)=>{
    const r=([z,w,y0,y1])=>[[-w,y0,z],[w,y0,z],[w,y1,z],[-w,y1,z]];
    const a=r(A),b=r(B);
    for(let i=0;i<4;i++){const j=(i+1)%4; quad(col,a[i],a[j],b[j],b[i]);}
    if(caps){ quad(col,a[3],a[2],a[1],a[0]); quad(col,b[0],b[1],b[2],b[3]); }
  };
  const box=(col,w,y0,y1,z0,z1)=>seg(col,[z0,w,y0,y1],[z1,w,y0,y1]);
  return {m,seg,box};
}
function vehicle(id,kind){ // kind: end | mid | panto
  const [,, L, nose, decks, end, body, stripe, glass, noseCol, locoCol, diesel]=F[id];
  const g=builder(), W=1.45, floor=1.0, H=decks===2?4.3:3.9, len=L-0.6;
  const isEnd=kind==="end", loco=isEnd&&end==="L";
  const z0=-len/2, z1=len/2, zf=isEnd?z1-nose:z1;
  g.box(loco?(locoCol||noseCol):body,W,floor,H-0.35,z0,zf);                 // shell
  g.seg("#8b9096",[z0,W,H-0.35,H-0.35],[z0+0.01,W*0.8,H-0.35,H]); // roof
  g.box("#8b9096",W*0.8,H-0.35,H,z0+0.01,zf);
  const bands=decks===2?[[1.55,2.25],[2.85,3.5]]:[[2.25,3.05]];
  if(!loco){ for(const [a,b] of bands) g.box(glass,W+0.02,a,b,z0+1.6,zf-(isEnd?0.3:1.6));
    for(const z of [z0+0.5,zf-1.3]) g.box("#4a4f57",W+0.03,floor+0.1,3.1,z,z+0.8); }
  g.box(stripe,W+0.035,floor+0.25,floor+0.45,z0,zf);             // livery stripe
  if(isEnd){
    const z2=zf+nose*0.55, mid=end==="L"?H-0.9:H*0.62;
    g.seg(noseCol,[zf,W,floor,H-0.35],[z2,W*0.82,floor-0.3,mid],false);
    g.seg(noseCol,[z2,W*0.82,floor-0.3,mid],[z1,W*0.35,floor-0.3,floor+0.6]);
    g.seg("#0b0e13",[zf+nose*0.12,W*0.86,H-1.0,H-0.28],[z2+0.03,W*0.7,mid-0.5,mid+0.03]); // windscreen
    for(const x of [-0.55,0.55]) g.seg("#fff6d0",[z1-0.02,0.1,floor+0.15,floor+0.3],[z1+0.05,0.1,floor+0.15,floor+0.3]);
  }
  g.box("#2b2e33",W*0.85,0.65,floor,z0+0.3,zf);                  // underframe
  for(const z of [z0+3,z1-(isEnd?nose*0.8+1:3)]){
    g.box("#1b1d20",W*0.75,0.45,0.75,z-1.6,z+1.6);
    for(const dz of [-1.1,1.1]) g.box("#101113",0.8,0,0.9,z+dz-0.45,z+dz+0.45);
  }
  if(!isEnd) g.box("#33363b",W*0.82,floor+0.1,H-0.5,z1,z1+0.3);   // gangway
  if((kind==="panto"||loco)&&!diesel){
    g.seg("#30343a",[-2,0.06,H,H+0.08],[0,0.06,H+0.9,H+0.98]);
    g.seg("#30343a",[0,0.06,H+0.9,H+0.98],[-1,0.06,H+1.5,H+1.58]);
    g.box("#30343a",0.9,H+1.5,H+1.58,-1.15,-0.85);
  }
  return g.m;
}
const rgb=h=>[1,3,5].map(i=>Math.pow(parseInt(h.slice(i,i+2),16)/255,2.2));
function glb(meshes){
  const bufs=[],views=[],acc=[],mats=[],prims=[]; let off=0;
  const add=(arr,extra)=>{ const f=new Float32Array(arr);
    views.push({buffer:0,byteOffset:off,byteLength:f.byteLength}); bufs.push(f); off+=f.byteLength;
    acc.push({bufferView:views.length-1,componentType:5126,count:arr.length/3,type:"VEC3",...extra}); return acc.length-1; };
  for(const [col,d] of Object.entries(meshes)){
    const min=[1e9,1e9,1e9],max=[-1e9,-1e9,-1e9];
    d.p.forEach((v,i)=>{min[i%3]=Math.min(min[i%3],v);max[i%3]=Math.max(max[i%3],v);});
    mats.push({pbrMetallicRoughness:{baseColorFactor:[...rgb(col),1],metallicFactor:0.1,roughnessFactor:0.55},doubleSided:true});
    prims.push({attributes:{POSITION:add(d.p,{min,max}),NORMAL:add(d.n)},material:mats.length-1});
  }
  let json=JSON.stringify({asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:prims}],
    materials:mats,accessors:acc,bufferViews:views,buffers:[{byteLength:off}]});
  while(json.length%4) json+=" ";
  const out=new Uint8Array(28+json.length+off),dv=new DataView(out.buffer);
  [0x46546C67,2,out.length,json.length,0x4E4F534A].forEach((v,i)=>dv.setUint32(i*4,v,true));
  out.set(new TextEncoder().encode(json),20);
  let p=20+json.length; dv.setUint32(p,off,true); dv.setUint32(p+4,0x004E4942,true); p+=8;
  for(const b of bufs){ out.set(new Uint8Array(b.buffer),p); p+=b.byteLength; }
  return out;
}
const cache={};
function uri(id,kind){
  const k=id+"_"+kind;
  return cache[k]||(cache[k]=URL.createObjectURL(new Blob([glb(vehicle(id,kind))],{type:"model/gltf-binary"})));
}
const api={F,fleetFor,vehicle,glb,uri};
if(typeof module!=="undefined") module.exports=api; else window.GR_FLEET=api;
})();
