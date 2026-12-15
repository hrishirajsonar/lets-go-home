const fs=require('fs'); eval(fs.readFileSync(require('path').join(__dirname,'../js/hrishi.js'),'utf8')+';globalThis.H=Hrishi;');
const args=process.argv.slice(2), SPEED=+(args[0]||14), HURT=+(args[1]||0), RIDE=args[2]==='ride';   // node tools/arm-smoothness.js 22 0 ride
let prev=null, maxJ=0, maxAcc=0, pv=null;
for(let i=0;i<600;i++){ H.update(1/60,SPEED,0,HURT,RIDE);
  const p=H._arms.map(a=>[a.hd.x,a.hd.y,a.hd.z]).flat();
  if(prev){ const v=p.map((x,j)=>x-prev[j]); const j=Math.max(...v.map(Math.abs)); maxJ=Math.max(maxJ,j);
    if(pv){ maxAcc=Math.max(maxAcc,...v.map((x,k)=>Math.abs(x-pv[k]))); } pv=v; }
  prev=p; }
console.log(`speed ${SPEED} hurt ${HURT}${RIDE?' riding':''}:`,'max hand move per frame (m):',maxJ.toFixed(4),' max change in velocity (m):',maxAcc.toFixed(5));
