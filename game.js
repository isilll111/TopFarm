import {
  createIslandPolygon,
  findOpenPosition,
  hasAnimalCapacity,
  MAX_ANIMALS,
  migrateSaveData,
  pointInPolygon,
  screenToTile as screenToTileFromPointer,
  worldPositionToTile
} from "./src/game-logic.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

let W, H, scale = 1;

function resize() {
  scale = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth;
  H = innerHeight;
  canvas.width = W * scale;
  canvas.height = H * scale;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingEnabled=false;
}
addEventListener("resize", resize);
resize();

const mapSize = 15;
const tileW = 68;
const tileH = 34;
const islandVertices=createIslandPolygon();

const map = Array.from({length:mapSize}, () =>
  Array.from({length:mapSize}, () => ({
    type:"grass",
    crop:false,
    stage:0
  }))
);

const CROPS = {
  turnip:{name:"Şalgam",icon:"🥕",seedPrice:35,sellPrice:90,growth:2,yieldMin:2,yieldMax:3,seasons:["İlkbahar","Sonbahar"]},
  wheat:{name:"Buğday",icon:"🌾",seedPrice:20,sellPrice:55,growth:2,yieldMin:3,yieldMax:5,seasons:["İlkbahar","Yaz","Sonbahar"]},
  strawberry:{name:"Çilek",icon:"🍓",seedPrice:75,sellPrice:190,growth:3,yieldMin:2,yieldMax:4,seasons:["İlkbahar","Yaz"]},
  pumpkin:{name:"Kabak",icon:"🎃",seedPrice:100,sellPrice:280,growth:4,yieldMin:2,yieldMax:3,seasons:["Yaz","Sonbahar"]}
};
const HOTBAR_ITEMS=[
  ...Object.entries(CROPS).map(([id,crop])=>({id:`seed:${id}`,type:"seed",itemId:id,label:`${crop.name} tohumu`,icon:crop.icon})),
  {id:"feed",type:"feed",label:"Hayvan yemi",icon:"<span class=\"hotbarIcon\"><svg viewBox=\"0 0 32 32\" aria-hidden=\"true\"><path d=\"M8 9h16l-2 17H10z\" fill=\"#d9aa5d\" stroke=\"#7a5935\" stroke-width=\"2\"/><path d=\"M11 9V6h10v3M10 16h12M12 22h8\" fill=\"none\" stroke=\"#f2d28a\" stroke-width=\"2\"/></svg></span>"},
  {id:"straw",type:"straw",label:"Saman demeti",icon:"<span class=\"hotbarIcon\"><svg viewBox=\"0 0 32 32\" aria-hidden=\"true\"><path d=\"M5 25 14 7M12 25 18 5M20 25l7-16M8 25h18\" fill=\"none\" stroke=\"#d4ad47\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"M9 21c4-3 10-3 15 0l-2 6H11z\" fill=\"#a96f32\"/><path d=\"M10 21c4-2 9-2 13 0\" fill=\"none\" stroke=\"#6f502f\" stroke-width=\"2\"/></svg></span>"},
  {id:"produce:egg",type:"produce",itemId:"egg",label:"Yumurta",icon:"🥚"},
  {id:"produce:milk",type:"produce",itemId:"milk",label:"Süt",icon:"🥛"},
  {id:"produce:wool",type:"produce",itemId:"wool",label:"Yün",icon:"🧶"}
];
const SEASONS=["İlkbahar","Yaz","Sonbahar","Kış"];
const STORAGE_KEY="kiyi-ciftligi-save-v2";
const STORAGE_BACKUP_KEY=`${STORAGE_KEY}-backup`;
const SAVE_VERSION=3;
const DAY_LENGTH=90;
const NIGHT_LENGTH=20;
const DUSK_LENGTH=18;
const DAWN_LENGTH=6;

let stock={
  seeds:{turnip:5,wheat:4,strawberry:0,pumpkin:0},
  produce:{},
  straw:0,
  feed:8
};
let selectedCrop="turnip";
let selectedHotbarItem="seed:turnip";
let expandedPlots=[];
let buildingLevel=1;
let weather="Güneşli";
let activeOrder=null;
let orderCompletedToday=false;
let pendingAnimalInteraction=null;
let dailyStats={planted:0,harvested:0,fed:0,collected:0,sold:0};
let lifetime={harvested:0,days:1,sold:0};
let quests=[];
let achievements={};
let paused=false;
let saveReadOnly=false;
let welcomeSeen=false;
let tutorialSeen=false;
let tutorialStep=0;
let reducedMotion=window.matchMedia?.("(prefers-reduced-motion: reduce)").matches||false;
let particles=[];

const player = {
  x:7.5,
  y:9.3,
  facing:"south",
  moving:false,
  stepPhase:0,
  actionUntil:0,
  target:null,
  style:"classic",
  gender:"female",
  name:"Toprak"
};

let money = 10000;
let energy = 100;
let day = 1;
let cycleTime=0;
let lastClockUpdate=0;
let nightBlackRemaining=0;

let selected = {x:7,y:8};
let keys = {};
let joystick = {x:0,y:0};
let audioEnabled = true;
let audioContext = null;
let lastStepTime = 0;
const camera={x:0,y:0};
let mapZoom=1;

function ensureAudio() {
  if(!audioEnabled) return null;

  if(!audioContext) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if(AudioContext) audioContext = new AudioContext();
  }

  if(audioContext?.state==="suspended") audioContext.resume();
  return audioContext;
}

function playFootstep(strength=1) {
  const ac=ensureAudio();
  if(!ac || ac.state==="suspended") return;

  const now=ac.currentTime;
  const oscillator=ac.createOscillator();
  const gain=ac.createGain();
  oscillator.type="triangle";
  oscillator.frequency.setValueAtTime(95+strength*18,now);
  oscillator.frequency.exponentialRampToValueAtTime(45,now+.07);
  gain.gain.setValueAtTime(.035*strength,now);
  gain.gain.exponentialRampToValueAtTime(.001,now+.08);
  oscillator.connect(gain);
  gain.connect(ac.destination);
  oscillator.start(now);
  oscillator.stop(now+.09);
}

function playCue(kind="ui") {
  const ac=ensureAudio();
  if(!ac||ac.state==="suspended") return;
  const now=ac.currentTime;
  const notes=kind==="harvest"?[660,880]:kind==="plant"?[420,560]:kind==="rain"?[300,240]:kind==="bird"?[1180,1540,1280]:[520];
  notes.forEach((frequency,index)=>{
    const oscillator=ac.createOscillator();
    const gain=ac.createGain();
    const start=now+index*.09;
    oscillator.type=kind==="rain"?"sine":"triangle";
    oscillator.frequency.setValueAtTime(frequency,start);
    oscillator.frequency.exponentialRampToValueAtTime(frequency*(kind==="bird"?1.12:.72),start+.16);
    gain.gain.setValueAtTime(.025,start);
    gain.gain.exponentialRampToValueAtTime(.001,start+.18);
    oscillator.connect(gain);
    gain.connect(ac.destination);
    oscillator.start(start);
    oscillator.stop(start+.19);
  });
}

const buildings = [
  {x:7,y:3,type:"house",name:"EV"},
  {x:11,y:6,type:"barn",name:"AHIR"},
  {x:3,y:10,type:"greenhouse",name:"SERA"},
  {x:12,y:11,type:"cafe",name:"KAFE"}
];

const animals = [
  {id:"hen1",name:"Papatya",kind:"chicken",product:"egg",x:10.7,y:7.8,color:"#fff",targetX:10.7,targetY:7.8,phase:0.2,speed:0.28,pause:1.2,happiness:65,fedDay:0,ready:false},
  {id:"cow1",name:"Misket",kind:"cow",product:"milk",x:11.7,y:8.6,color:"#a77954",targetX:11.7,targetY:8.6,phase:1.1,speed:0.24,pause:2.1,happiness:65,fedDay:0,ready:false},
  {id:"hen2",name:"Boncuk",kind:"chicken",product:"egg",x:12.4,y:7.7,color:"#fff",targetX:12.4,targetY:7.7,phase:2.4,speed:0.26,pause:.8,happiness:65,fedDay:0,ready:false},
  {id:"sheep1",name:"Pamuk",kind:"sheep",product:"wool",x:10.3,y:8.9,color:"#f0dfb8",targetX:10.3,targetY:8.9,phase:3.2,speed:0.22,pause:1.7,happiness:65,fedDay:0,ready:false}
];

expandedPlots=[1,3,4,5,7,8];

function parcelFor(x,y) {
  return Math.floor(y/5)*3+Math.floor(x/5);
}

function plotIsUnlocked(x,y) {
  return expandedPlots.includes(parcelFor(x,y));
}

function parcelCost(id) {
  return 3000+expandedPlots.filter(item=>[0,2,6].includes(item)).length*3500;
}

function inventoryCapacity() {
  return 40+(buildingLevel-1)*20;
}

function inventoryUsed() {
  return Object.values(stock.seeds).reduce((total,count)=>total+count,0)
    +Object.values(stock.produce).reduce((total,count)=>total+count,0)
    +stock.feed+stock.straw;
}

function hasStorageSpace(amount=1) {
  return inventoryUsed()+amount<=inventoryCapacity();
}

function currentSeason() {
  return SEASONS[Math.floor((day-1)/7)%SEASONS.length];
}

function seasonalSunriseX() {
  const seasonIndex=SEASONS.indexOf(currentSeason());
  const progress=((day-1)%7)/7;
  const anchors=[.36,.38,.62,.64];
  const current=anchors[seasonIndex];
  const next=anchors[(seasonIndex+1)%anchors.length];
  return W*(current+(next-current)*progress);
}

function makeDailyQuests() {
  dailyStats={planted:0,harvested:0,fed:0,collected:0,sold:0};
  quests=[
    {id:"plant",label:"Tohum ek",target:2,reward:180},
    {id:"harvest",label:"Ürün hasat et",target:1,reward:220},
    {id:"feed",label:"Bir hayvanı besle",target:1,reward:140},
    {id:"collect",label:"Hayvan ürünü topla",target:1,reward:180}
  ];
}

function newMarketOrder() {
  const cropId=Object.keys(CROPS)[(day+Math.floor(Math.random()*Object.keys(CROPS).length))%Object.keys(CROPS).length];
  return {crop:cropId,quantity:2+Math.floor(Math.random()*3),reward:0};
}

function saveGame() {
  if(saveReadOnly) return false;
  const data={
    version:SAVE_VERSION,day,cycleTime,money,energy,map,
    stock,selectedCrop,selectedHotbarItem,expandedPlots,buildingLevel,weather,activeOrder,orderCompletedToday,
    player:{x:player.x,y:player.y,style:player.style,gender:player.gender,name:"Toprak"},
    dailyStats,lifetime,quests,achievements,welcomeSeen,tutorialSeen,
    animals:animals.map(({id,kind,name,x,y,targetX,targetY,phase,pause,happiness,fedDay,ready})=>({id,kind,name,x,y,targetX,targetY,phase,pause,happiness,fedDay,ready})),
    settings:{audioEnabled,reducedMotion}
  };
  try {
    const serialized=JSON.stringify(data);
    const previous=localStorage.getItem(STORAGE_KEY);
    if(previous) {
      try {
        const previousData=migrateSaveData(JSON.parse(previous));
        if(previousData||!localStorage.getItem(STORAGE_BACKUP_KEY)) {
          localStorage.setItem(STORAGE_BACKUP_KEY,previous);
        }
      }
      catch(error) {
        console.warn("Önceki kayıt yedeklenemedi:",error);
      }
    }
    localStorage.setItem(STORAGE_KEY,serialized);
    const saved=document.getElementById("saveStatus");
    if(saved) saved.textContent="Kaydedildi";
    return true;
  }
  catch(error) {
    console.error("Oyun kaydedilemedi:",error);
    toast("Kayıt yapılamadı. Tarayıcı depolama alanı dolu olabilir.");
    return false;
  }
}

function loadGame() {
  try {
    let data=null;
    let hasStoredSave=false;
    for(const key of [STORAGE_KEY,STORAGE_BACKUP_KEY]) {
      const raw=localStorage.getItem(key);
      if(!raw) continue;
      hasStoredSave=true;
      try {
        const candidate=JSON.parse(raw);
        if(Number.isInteger(candidate?.version)&&candidate.version>SAVE_VERSION) {
          saveReadOnly=true;
          toast("Bu kayıt oyunun daha yeni bir sürümüne ait; üzerine yazılmadı.");
          return false;
        }
        data=migrateSaveData(candidate);
        if(data) break;
      }
      catch(error) {
        console.warn("Bir kayıt kopyası okunamadı:",error);
      }
    }
    if(!data&&hasStoredSave) {
      toast("Kayıt okunamadı; yeni çiftlik başlatıldı. Önceki kayıt yedekte tutuldu.");
      return false;
    }
    if(!data) return false;
    day=Number.isInteger(data.day)&&data.day>0?data.day:1;
    cycleTime=Number.isFinite(data.cycleTime)?Math.max(0,Math.min(DAY_LENGTH+NIGHT_LENGTH,data.cycleTime)):0;
    money=Number.isFinite(data.money)&&data.money>=0?data.money:10000;
    energy=Number.isFinite(data.energy)?Math.max(0,Math.min(100,data.energy)):100;
    for(let y=0;y<mapSize;y++) {
      if(!Array.isArray(data.map[y])||data.map[y].length!==mapSize) continue;
      for(let x=0;x<mapSize;x++) {
        const tile=data.map[y][x];
        if(tile && ["grass","tilled"].includes(tile.type)) {
          map[y][x]={type:tile.type,crop:tile.crop&&CROPS[tile.crop.type]?tile.crop:false,stage:Number.isInteger(tile.stage)?Math.max(0,Math.min(4,tile.stage)):0};
        }
      }
    }
    if(data.player&&Number.isFinite(data.player.x)&&Number.isFinite(data.player.y)) {
      player.x=Math.max(0,Math.min(mapSize-1,data.player.x));
      player.y=Math.max(0,Math.min(mapSize-1,data.player.y));
      if(["classic","ranger","farmer","adventure"].includes(data.player.style)) player.style=data.player.style;
      if(["female","male"].includes(data.player.gender)) player.gender=data.player.gender;
      player.name="Toprak";
    }
    if(data.stock&&data.stock.seeds&&data.stock.produce) {
      for(const id of Object.keys(CROPS)) {
        stock.seeds[id]=Math.max(0,Number(data.stock.seeds[id])||0);
        stock.produce[id]=Math.max(0,Number(data.stock.produce[id])||0);
      }
      for(const id of ["egg","milk","wool"]) stock.produce[id]=Math.max(0,Number(data.stock.produce[id])||0);
      stock.feed=Math.max(0,Number(data.stock.feed)||0);
      stock.straw=Math.max(0,Number(data.stock.straw)||0);
    }
    if(CROPS[data.selectedCrop]) selectedCrop=data.selectedCrop;
    selectedHotbarItem=HOTBAR_ITEMS.some(item=>item.id===data.selectedHotbarItem)
      ?data.selectedHotbarItem:`seed:${selectedCrop}`;
    if(Array.isArray(data.expandedPlots)) expandedPlots=[...new Set(data.expandedPlots.filter(id=>Number.isInteger(id)&&id>=0&&id<9))];
    buildingLevel=Number.isInteger(data.buildingLevel)?Math.max(1,Math.min(5,data.buildingLevel)):1;
    weather=["Güneşli","Yağmurlu","Bulutlu"].includes(data.weather)?data.weather:"Güneşli";
    activeOrder=data.activeOrder&&CROPS[data.activeOrder.crop]?data.activeOrder:null;
    orderCompletedToday=data.orderCompletedToday===true;
    if(data.dailyStats) dailyStats={...dailyStats,...data.dailyStats};
    if(data.lifetime) lifetime={...lifetime,...data.lifetime};
    if(Array.isArray(data.quests)) quests=data.quests;
    if(data.achievements) achievements=data.achievements;
    welcomeSeen=data.welcomeSeen===true;
    tutorialSeen=typeof data.tutorialSeen==="boolean"?data.tutorialSeen:false;
    if(data.settings) {
      audioEnabled=data.settings.audioEnabled!==false;
      reducedMotion=typeof data.settings.reducedMotion==="boolean"?data.settings.reducedMotion:reducedMotion;
    }
    if(Array.isArray(data.animals)) {
      for(const saved of data.animals) {
        if(!["chicken","cow","sheep"].includes(saved.kind)||typeof saved.id!=="string") continue;
        let animal=animals.find(item=>item.id===saved.id);
        const defaults=({
          chicken:{kind:"chicken",product:"egg",color:"#fff"},
          cow:{kind:"cow",product:"milk",color:"#a77954"},
          sheep:{kind:"sheep",product:"wool",color:"#f0dfb8"}
        })[saved.kind];
        if(!animal) {
          animal={id:saved.id,name:String(saved.name||"Hayvan"),...defaults,x:11,y:8,targetX:11,targetY:8,phase:0,speed:.23,pause:1,happiness:60,fedDay:0,ready:false};
          animals.push(animal);
        }
        for(const key of ["x","y","targetX","targetY"]) {
          if(Number.isFinite(saved[key])) animal[key]=Math.max(0,Math.min(mapSize-1,saved[key]));
        }
        animal.happiness=Math.max(0,Math.min(100,Number(saved.happiness)||0));
        animal.fedDay=Number(saved.fedDay)||0;
        animal.ready=saved.ready===true;
      }
    }
    return true;
  }
  catch(error) {
    console.error("Kayıt okunamadı:",error);
    toast("Kayıt okunamadı; yeni çiftlik başlatıldı.");
    return false;
  }
}

const trees = [
  [2,3],[3,4],[13,3],[13,4],
  [2,13],[4,13],[13,13]
];

function iso(x,y) {
  return {
    x:W/2+(x-y)*tileW/2,
    y:H*.42+(x+y)*tileH/2
  };
}

function polygon(points,color,stroke) {
  ctx.beginPath();
  points.forEach((p,i) =>
    i ? ctx.lineTo(p.x,p.y) : ctx.moveTo(p.x,p.y)
  );
  ctx.closePath();
  ctx.fillStyle=color;
  ctx.fill();
  if(stroke) {
    ctx.strokeStyle=stroke;
    ctx.stroke();
  }
}

function drawField() {
  const horizonY=Math.floor(H*.36);
  const sky=ctx.createLinearGradient(0,0,0,horizonY);
  sky.addColorStop(0,"#62a9cb");
  sky.addColorStop(.72,"#9ed0d5");
  sky.addColorStop(1,"#d1e5d1");
  ctx.fillStyle=sky;
  ctx.fillRect(0,0,W,H);

  const sea=ctx.createLinearGradient(0,horizonY,0,H);
  sea.addColorStop(0,"#78bec3");
  sea.addColorStop(.28,"#55a3b0");
  sea.addColorStop(1,"#286f87");
  ctx.fillStyle=sea;
  ctx.fillRect(0,horizonY,W,H-horizonY);

  const horizonGlow=ctx.createLinearGradient(0,horizonY-5,0,horizonY+12);
  horizonGlow.addColorStop(0,"rgba(255,244,204,0)");
  horizonGlow.addColorStop(.45,"rgba(255,244,204,.48)");
  horizonGlow.addColorStop(1,"rgba(255,244,204,0)");
  ctx.fillStyle=horizonGlow;
  ctx.fillRect(0,horizonY-5,W,17);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0,horizonY+12,W,H-horizonY-12);
  ctx.clip();
  for(let i=0;i<52;i++) {
    const x=(i*137+35)%W;
    const y=horizonY+25+(i*89)%(Math.max(1,H-horizonY-25));
    ctx.fillStyle=i%3===0?"rgba(199,236,219,.28)":"rgba(22,87,111,.18)";
    ctx.fillRect(Math.round(x),Math.round(y),i%5===0?13:6,1);
  }
  ctx.restore();

  drawDaySun();
  drawSunriseBehindIsland();

  const shallowEdge=islandVertices.map(([x,y])=>iso(7.5+(x-7.5)*1.035,7.5+(y-7.5)*1.035));
  polygon(shallowEdge,"#64afb0");
  const edge=islandVertices.map(([x,y])=>iso(x,y));
  polygon(edge,"#e7d19a");
  const grassEdge=islandVertices.map(([x,y])=>iso(7.5+(x-7.5)*.965,7.5+(y-7.5)*.965));
  polygon(grassEdge,"#85b876");
  ctx.save();
  ctx.beginPath();
  edge.forEach((point,index)=>index?ctx.lineTo(point.x,point.y):ctx.moveTo(point.x,point.y));
  ctx.closePath();
  ctx.strokeStyle="#f5f0d4";
  ctx.lineWidth=3;
  ctx.setLineDash([5,7]);
  ctx.stroke();
  ctx.restore();
}

function drawDaySun() {
  if(cycleTime>=DAY_LENGTH) return;

  const progress=cycleTime/DAY_LENGTH;
  const riseX=seasonalSunriseX();
  const setX=W-riseX;
  const sunX=riseX+(setX-riseX)*progress;
  const sunY=H*.42-16-Math.sin(progress*Math.PI)*H*.2;
  const glow=ctx.createRadialGradient(sunX,sunY,8,sunX,sunY,46);
  glow.addColorStop(0,"rgba(255,220,125,.8)");
  glow.addColorStop(.5,"rgba(255,190,90,.25)");
  glow.addColorStop(1,"rgba(255,190,90,0)");
  ctx.fillStyle=glow;
  ctx.fillRect(sunX-46,sunY-46,92,92);
  ctx.fillStyle="#ffd36b";
  ctx.beginPath();
  ctx.arc(sunX,sunY,18,0,Math.PI*2);
  ctx.fill();
  ctx.fillStyle="#fff0a8";
  ctx.beginPath();
  ctx.arc(sunX-5,sunY-6,5,0,Math.PI*2);
  ctx.fill();
}

function drawSunriseBehindIsland() {
  const dawnStart=DAY_LENGTH+NIGHT_LENGTH-DAWN_LENGTH;
  if(cycleTime<dawnStart||cycleTime>=DAY_LENGTH+NIGHT_LENGTH) return;

  const rawProgress=Math.max(0,Math.min(1,(cycleTime-dawnStart)/DAWN_LENGTH));
  const progress=rawProgress*rawProgress*(3-2*rawProgress);
  const sunX=seasonalSunriseX();
  const horizonY=H*.42+6;
  const radius=22;
  const sunY=horizonY+radius-progress*radius*2;
  const glow=ctx.createRadialGradient(sunX,sunY,4,sunX,sunY,90);
  glow.addColorStop(0,`rgba(255,190,103,${.35*progress})`);
  glow.addColorStop(1,"rgba(255,190,103,0)");
  ctx.fillStyle=glow;
  ctx.fillRect(sunX-90,sunY-90,180,180);

  ctx.fillStyle="#f6b55f";
  ctx.beginPath();
  ctx.arc(sunX,sunY,radius,0,Math.PI*2);
  ctx.fill();
  ctx.fillStyle="#ffdc8a";
  ctx.beginPath();
  ctx.arc(sunX-6,sunY-7,7,0,Math.PI*2);
  ctx.fill();
}

function drawTerrainSpeckles() {
  let seed=81421;
  const random=()=>{
    seed=(seed*1664525+1013904223)>>>0;
    return seed/4294967296;
  };
  const greens=["#6da45e","#75aa61","#a0c77a","#b6cf80","#558c54"];
  for(let i=0;i<390;i++) {
    const x=random()*(mapSize-1);
    const y=random()*(mapSize-1);
    const p=iso(x,y);
    const sx=Math.round(p.x+(random()-.5)*28);
    const sy=Math.round(p.y+14+(random()-.5)*10);
    const kind=random();
    if(kind<.67) {
      const tint=greens[Math.floor(random()*greens.length)];
      pxRect(sx,sy,random()>.7?4:2,2,tint);
      pxRect(sx+2,sy-3,2,4,"#63974f");
      if(random()>.5) pxRect(sx-3,sy-2,2,3,"#82b967");
    }
    else if(kind<.84) {
      pxRect(sx,sy,3,3,"#d4c77c");
      pxRect(sx-2,sy+2,2,2,"#f1df9b");
      pxRect(sx+3,sy+2,2,2,"#f1df9b");
      pxRect(sx+1,sy-2,2,2,"#fff0b2");
    }
    else {
      pxRect(sx,sy,5,3,"#a3aa83");
      pxRect(sx+2,sy-2,3,2,"#c0bd94");
      pxRect(sx+1,sy+3,4,1,"#838f70");
    }
  }
}

function drawLockedParcels() {
  for(let row=0;row<3;row++) {
    for(let column=0;column<3;column++) {
      const id=row*3+column;
      if(expandedPlots.includes(id)) continue;

      const corners=[
        iso(column*5-.5,row*5-.5),
        iso(column*5+4.5,row*5-.5),
        iso(column*5+4.5,row*5+4.5),
        iso(column*5-.5,row*5+4.5)
      ];
      polygon(corners,"rgba(30,48,50,.58)");

      ctx.save();
      ctx.strokeStyle="#f2d580";
      ctx.lineWidth=3;
      ctx.setLineDash([8,5]);
      ctx.beginPath();
      corners.forEach((point,index)=>{
        if(index===0) ctx.moveTo(point.x,point.y);
        else ctx.lineTo(point.x,point.y);
      });
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      const center=iso(column*5+2,row*5+2);

      pxRect(center.x-26,center.y-5,52,34,"#263e3d");
      pxRect(center.x-23,center.y-2,46,28,"#d7c184");
      pxRect(center.x-20,center.y+1,40,22,"#4f6963");

      ctx.fillStyle="#f7e6a2";
      ctx.beginPath();
      ctx.arc(center.x,center.y+7,9,0,Math.PI*2);
      ctx.fill();
      pxRect(center.x-10,center.y+13,20,13,"#f7e6a2");
      pxRect(center.x-5,center.y+8,10,13,"#263e3d");

      label("KİLİTLİ",center.x,center.y+34,11);
      label(`${parcelCost(id).toLocaleString("tr-TR")} TL`,center.x,center.y+48,10);

      ctx.fillStyle="#263e3d";
      ctx.beginPath();
      ctx.ellipse(corners[0].x,corners[0].y+3,7,4,0,0,Math.PI*2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(corners[1].x,corners[1].y+3,7,4,0,0,Math.PI*2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(corners[2].x,corners[2].y+3,7,4,0,0,Math.PI*2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(corners[3].x,corners[3].y+3,7,4,0,0,Math.PI*2);
      ctx.fill();
      pxRect(corners[0].x-3,corners[0].y-17,6,20,"#263e3d");
      pxRect(corners[1].x-3,corners[1].y-17,6,20,"#263e3d");
      pxRect(corners[2].x-3,corners[2].y-17,6,20,"#263e3d");
      pxRect(corners[3].x-3,corners[3].y-17,6,20,"#263e3d");
      pxRect(corners[0].x-5,corners[0].y-20,10,6,"#f2d580");
      pxRect(corners[1].x-5,corners[1].y-20,10,6,"#f2d580");
      pxRect(corners[2].x-5,corners[2].y-20,10,6,"#f2d580");
      pxRect(corners[3].x-5,corners[3].y-20,10,6,"#f2d580");
    }
  }
}

function pxRect(x,y,w,h,color) {
  ctx.fillStyle=color;
  ctx.fillRect(Math.round(x),Math.round(y),w,h);
}

function drawTileDetails(x,y,tilled,now) {
  const p=iso(x,y);
  if(!tilled) return;
  ctx.fillStyle="#0002";
  ctx.beginPath();
  ctx.ellipse(p.x,p.y+21,24,9,0,0,Math.PI*2);
  ctx.fill();
  polygon([
    {x:p.x-22,y:p.y+19},
    {x:p.x-15,y:p.y+14},
    {x:p.x+9,y:p.y+13},
    {x:p.x+23,y:p.y+18},
    {x:p.x+14,y:p.y+26},
    {x:p.x-12,y:p.y+27}
  ],"#98734f");
  pxRect(p.x-13,p.y+17,20,2,"#b18c60");
  pxRect(p.x-8,p.y+22,22,2,"#795b40");
  pxRect(p.x-18,p.y+24,8,2,"#b18c60");
  pxRect(p.x+12,p.y+15,6,2,"#b18c60");
}

function label(s,x,y,size=11) {
  ctx.font=`bold ${size}px system-ui`;
  ctx.textAlign="center";
  ctx.fillStyle="#24474a";
  ctx.fillText(s,x,y);
}

function drawTree(x,y) {
  const p=iso(x,y);
  const sway=reducedMotion||paused?0:Math.sin(performance.now()/900+(x+y)*.8)*1.8;
  pxRect(p.x-5,p.y-34,10,36,"#76563b");
  pxRect(p.x-2,p.y-34,4,36,"#9b7450");
  pxRect(p.x-7,p.y-20,4,5,"#76563b");
  pxRect(p.x+4,p.y-24,5,4,"#76563b");

  pxRect(p.x-17+sway,p.y-55,34,18,"#39734b");
  pxRect(p.x-22+sway,p.y-49,44,24,"#4f9562");
  pxRect(p.x-13+sway,p.y-61,26,14,"#69a85f");
  pxRect(p.x-8+sway,p.y-68,16,10,"#82bb68");
  pxRect(p.x-20+sway,p.y-43,8,8,"#66a45a");
  pxRect(p.x+11+sway,p.y-38,9,7,"#39734b");
  pxRect(p.x-4+sway,p.y-58,7,5,"#a0cf78");
  pxRect(p.x+15+sway,p.y-50,4,4,"#82bb68");
}

function drawBuilding(b) {
  const p=iso(b.x,b.y);

  if(b.type==="house") {
    pxRect(p.x-27,p.y-48,54,45,"#f0d69f");
    pxRect(p.x-27,p.y-48,54,5,"#fff2c7");
    pxRect(p.x-27,p.y-8,54,5,"#c6a76f");
    polygon([{x:p.x-34,y:p.y-48},{x:p.x,y:p.y-76},{x:p.x+34,y:p.y-48}],"#527f9b");
    polygon([{x:p.x-34,y:p.y-48},{x:p.x,y:p.y-70},{x:p.x,y:p.y-48}],"#6d96a7");
    pxRect(p.x-28,p.y-52,56,5,"#3d6d82");
    pxRect(p.x-20,p.y-35,14,13,"#74aeba");
    pxRect(p.x-17,p.y-32,8,7,"#b9e6dd");
    pxRect(p.x+7,p.y-35,14,13,"#74aeba");
    pxRect(p.x+10,p.y-32,8,7,"#b9e6dd");
    pxRect(p.x-5,p.y-19,12,16,"#9b704d");
    pxRect(p.x-5,p.y-19,12,3,"#bd9870");
    pxRect(p.x+3,p.y-12,3,3,"#f2cf78");
    pxRect(p.x-24,p.y-3,48,3,"#9b7d55");
  }

  if(b.type==="barn") {
    pxRect(p.x-29,p.y-40,58,39,"#d7d7c5");
    pxRect(p.x-29,p.y-40,58,6,"#eff0df");
    pxRect(p.x-29,p.y-7,58,6,"#8eaa8e");
    polygon([{x:p.x-34,y:p.y-40},{x:p.x,y:p.y-64},{x:p.x+34,y:p.y-40}],"#4f7e92");
    pxRect(p.x-28,p.y-44,56,5,"#3d6877");
    pxRect(p.x-10,p.y-25,20,24,"#7f5a43");
    pxRect(p.x-7,p.y-22,14,21,"#a77a57");
    pxRect(p.x-1,p.y-21,3,20,"#634838");
    pxRect(p.x-10,p.y-25,20,4,"#634838");
    pxRect(p.x-21,p.y-34,7,7,"#bce2d7");
    pxRect(p.x+14,p.y-34,7,7,"#bce2d7");
  }

  if(b.type==="greenhouse") {
    pxRect(p.x-32,p.y-34,64,34,"#91cbb9");
    pxRect(p.x-32,p.y-34,64,5,"#d8f2e8");
    pxRect(p.x-32,p.y-2,64,4,"#4f8072");
    for(let i=-20;i<=20;i+=10) {
      pxRect(p.x+i,p.y-31,3,29,"#eefbf5");
    }
    pxRect(p.x-29,p.y-31,7,29,"#78a999");
    pxRect(p.x+22,p.y-31,7,29,"#78a999");
    pxRect(p.x-24,p.y-20,48,3,"#eefbf5");
    pxRect(p.x-8,p.y-31,16,29,"#b5ddd0");
    pxRect(p.x-5,p.y-25,4,4,"#eaf8cf");
  }

  if(b.type==="cafe") {
    pxRect(p.x-31,p.y-27,62,27,"#edc992");
    pxRect(p.x-31,p.y-27,62,5,"#fff0c8");
    polygon([{x:p.x-35,y:p.y-27},{x:p.x,y:p.y-47},{x:p.x+35,y:p.y-27}],"#de8065");
    pxRect(p.x-29,p.y-31,58,5,"#f4aa78");
    pxRect(p.x-22,p.y-18,12,12,"#72aab7");
    pxRect(p.x+10,p.y-18,12,12,"#72aab7");
    pxRect(p.x-6,p.y-18,12,18,"#8b6547");
    pxRect(p.x-22,p.y-15,12,3,"#bce2dd");
    pxRect(p.x+10,p.y-15,12,3,"#bce2dd");
  }

  label(b.name,p.x,p.y+27);
}

function drawAnimal(a) {
  const p=iso(a.x,a.y);
  const walking=Math.hypot(a.x-a.targetX,a.y-a.targetY)>.02 || a.pause<=0;
  const gait=reducedMotion||paused?0:Math.sin(performance.now()/180+a.phase)*2.5;

  pxRect(p.x-13,p.y+2,26,5,"#0003");
  const lift=walking?Math.max(0,gait*.25):0;
  pxRect(p.x-12,p.y-14-lift,24,14,a.color);
  pxRect(p.x-10,p.y-16-lift,20,4,"#fff"===a.color?"#f7f7e8":a.color);
  pxRect(p.x+7,p.y-19-lift,10,10,a.color);
  pxRect(p.x+8,p.y-22-lift,4,4,"#ded9ca");
  pxRect(p.x+14,p.y-22-lift,3,5,"#ded9ca");
  pxRect(p.x+16,p.y-16-lift,3,3,"#242e2d");
  if(a.kind==="chicken") {
    pxRect(p.x+17,p.y-13-lift,7,3,"#e59b45");
    pxRect(p.x+9,p.y-25-lift,4,4,"#d95d4f");
    pxRect(p.x-5,p.y-11-lift,8,5,"#e8e1cd");
  }
  else if(a.kind==="cow") {
    pxRect(p.x-9,p.y-12-lift,7,6,"#f3eee1");
    pxRect(p.x+1,p.y-8-lift,6,5,"#f3eee1");
    pxRect(p.x+9,p.y-21-lift,3,4,"#eee2c9");
    pxRect(p.x+15,p.y-21-lift,3,4,"#eee2c9");
    pxRect(p.x-1,p.y-1-lift,8,4,"#e7b5a2");
  }
  else {
    pxRect(p.x-13,p.y-15-lift,5,5,"#fffaf0");
    pxRect(p.x-5,p.y-18-lift,6,5,"#fffaf0");
    pxRect(p.x+2,p.y-14-lift,6,5,"#fffaf0");
    pxRect(p.x-1,p.y-9-lift,4,3,"#e0d9c5");
  }
  pxRect(p.x-9,p.y-lift,4,9,"#4b4d45");
  pxRect(p.x+6,p.y-lift,4,9,"#4b4d45");
  pxRect(p.x-11,p.y-6-lift,3,5,"#e0d9c5");
  pxRect(p.x+9,p.y-6-lift,3,5,"#e0d9c5");
  pxRect(p.x-2,p.y-8-lift,4,3,"#87926b");
}

function drawPlayer() {
  const p=iso(player.x,player.y);
  const moving=player.moving;
  const gait=moving&&!reducedMotion&&!paused?Math.sin(player.stepPhase):0;
  const bob=reducedMotion||paused?0:moving?Math.abs(gait)*1.4:Math.sin(performance.now()/700)*.35;
  const actionProgress=performance.now()<player.actionUntil?Math.sin((player.actionUntil-performance.now())/180*Math.PI):0;
  const facingEast=player.facing==="east"||player.facing==="northeast"||player.facing==="southeast";
  const facingWest=player.facing==="west"||player.facing==="northwest"||player.facing==="southwest";
  const facingNorth=player.facing==="north"||player.facing==="northeast"||player.facing==="northwest";
  const horizontal=facingEast?1:facingWest?-1:0;
  const styles={
    classic:{shirt:"#3f7182",trim:"#76a2aa",hair:"female"===player.gender?"#8a5a3c":"#6b4a32",skin:"#e2b184"},
    ranger:{shirt:"#6d7e52",trim:"#98a86b",hair:"female"===player.gender?"#b26d45":"#3f342c",skin:"#dba77a"},
    farmer:{shirt:"#9b7048",trim:"#d1b17a",hair:"female"===player.gender?"#d0ad78":"#7a5a38",skin:"#efbd8c"},
    adventure:{shirt:"#7a5b91",trim:"#b59ac5",hair:"female"===player.gender?"#4b3a3a":"#2e2a28",skin:"#c99570"}
  };
  const style=styles[player.style]||styles.classic;

  pxRect(p.x-10,p.y+2,20,5,"#0003");

  ctx.save();
  ctx.translate(p.x,p.y-bob);

  pxRect(-7,4-Math.max(0,gait)*2,6,9,"#5a4938");
  pxRect(2,4+Math.max(0,gait)*2,6,9,"#44382f");
  pxRect(-5,10-Math.max(0,gait)*2,6,3,"#332e29");
  pxRect(3,10+Math.max(0,gait)*2,6,3,"#332e29");

  pxRect(-9,-13,18,19,style.shirt);
  pxRect(-7,-16,14,6,style.trim);
  pxRect(-9,-10,4,13,style.shirt);
  pxRect(5,-10,4,13,style.shirt);
  pxRect(-3,-13,6,18,style.trim);
  pxRect(-1,-10,2,14,"#b8d1c2");

  pxRect(-8,-21,16,10,style.skin);
  pxRect(-6,-24,12,5,style.skin);
  pxRect(-9,-23,18,4,style.hair);
  pxRect(-10,-20,20,3,style.hair);
  if(player.gender==="female") {
    pxRect(-10,-18,3,8,style.hair);
    pxRect(7,-18,3,8,style.hair);
  }
  else {
    pxRect(-6,-14,12,3,style.hair);
  }
  pxRect(horizontal>0?5:horizontal<0?-7:-3,-20,3,3,"#4a3428");
  pxRect(horizontal>0?7:horizontal<0?-5:-1,-17,2,2,"#4a3428");
  pxRect(-10,-9+actionProgress*5,5,12-actionProgress*3,"#d99d66");
  pxRect(5,-9-actionProgress*5,5,12-actionProgress*3,"#d99d66");
  pxRect(-12,-8+actionProgress*5,4,4,"#5a4938");
  pxRect(8,-8-actionProgress*5,4,4,"#5a4938");

  ctx.restore();
}

function drawNightOverlay() {
  const duskStart=DAY_LENGTH-DUSK_LENGTH;
  if(nightBlackRemaining>0) {
    ctx.fillStyle="#02040a";
    ctx.fillRect(0,0,W,H);
    return;
  }
  const dawnStart=DAY_LENGTH+NIGHT_LENGTH-DAWN_LENGTH;

  if(cycleTime>DAY_LENGTH-DUSK_LENGTH&&cycleTime<=DAY_LENGTH) {
    const sunset=Math.min(1,(cycleTime-duskStart)/DUSK_LENGTH);
    const sunsetEase=sunset*sunset*(3-2*sunset);
    ctx.fillStyle=`rgba(96,48,82,${.14*sunsetEase})`;
    ctx.fillRect(0,0,W,H);
    ctx.fillStyle=`rgba(255,140,70,${.28*sunsetEase})`;
    ctx.fillRect(0,Math.floor(H*.38),W,Math.ceil(H*.62));
  }

  let darkness=0;
  let sunriseWarmth=0;
  if(cycleTime>=DAY_LENGTH&&cycleTime<dawnStart) {
    const nightProgress=Math.max(0,Math.min(1,(cycleTime-DAY_LENGTH)/(dawnStart-DAY_LENGTH)));
    const nightEase=nightProgress*nightProgress*(3-2*nightProgress);
    darkness=.72*nightEase;
  }
  else if(cycleTime>=dawnStart) {
    const rawProgress=Math.max(0,Math.min(1,(cycleTime-dawnStart)/DAWN_LENGTH));
    const dawnProgress=rawProgress*rawProgress*(3-2*rawProgress);
    darkness=.72*(1-dawnProgress);
    sunriseWarmth=Math.sin(dawnProgress*Math.PI)*.62;
  }
  if(darkness>0) {
    ctx.fillStyle=`rgba(8,15,37,${darkness})`;
    ctx.fillRect(0,0,W,H);
  }
  if(sunriseWarmth>0) {
    const sunriseGlow=ctx.createLinearGradient(0,0,0,H);
    sunriseGlow.addColorStop(0,`rgba(255,145,91,${sunriseWarmth})`);
    sunriseGlow.addColorStop(.55,`rgba(255,177,106,${sunriseWarmth*.82})`);
    sunriseGlow.addColorStop(1,`rgba(255,190,115,${sunriseWarmth*.18})`);
    ctx.fillStyle=sunriseGlow;
    ctx.fillRect(0,0,W,H);
  }

  let celestialAlpha=0;
  if(cycleTime>=duskStart&&cycleTime<DAY_LENGTH) {
    const moonProgress=Math.max(0,Math.min(1,(cycleTime-duskStart)/DUSK_LENGTH));
    celestialAlpha=moonProgress*moonProgress*(3-2*moonProgress);
  }
  else if(cycleTime>=DAY_LENGTH&&cycleTime<dawnStart) {
    celestialAlpha=1;
  }
  else if(cycleTime>=dawnStart&&cycleTime<DAY_LENGTH+NIGHT_LENGTH) {
    const dawnProgress=Math.max(0,Math.min(1,(cycleTime-dawnStart)/DAWN_LENGTH));
    celestialAlpha=1-dawnProgress*dawnProgress*(3-2*dawnProgress);
  }
  if(celestialAlpha>0) {
    ctx.save();
    ctx.globalAlpha=celestialAlpha;
    ctx.fillStyle="#fff0b8";
    for(let i=0;i<34;i++) {
      const x=(i*137+53)%W;
      const y=(i*71+29)%Math.max(1,Math.floor(H*.46));
      pxRect(x,y,i%5===0?3:2,i%5===0?3:2,"#fff0b8");
    }

    ctx.fillStyle="#fff0b8";
    ctx.beginPath();
    ctx.arc(W*.82,H*.18,13,0,Math.PI*2);
    ctx.fill();
    ctx.fillStyle="#35405d";
    ctx.beginPath();
    ctx.arc(W*.82+6,H*.18-4,12,0,Math.PI*2);
    ctx.fill();
    ctx.restore();
  }

  const nightStart=DAY_LENGTH-DUSK_LENGTH;
  const nightStartFade=cycleTime>=nightStart&&cycleTime<=DAY_LENGTH
    ?Math.min(1,(cycleTime-nightStart)/DUSK_LENGTH)
    :0;
  const windowLightAlpha=Math.max(celestialAlpha,nightStartFade);
  if(windowLightAlpha>0) {
    ctx.save();
    ctx.globalAlpha=windowLightAlpha;
    const house=iso(7,3);
    pxRect(house.x-20,house.y-35,14,13,"#ffd36b");
    pxRect(house.x+7,house.y-35,14,13,"#ffd36b");
    const cafe=iso(12,11);
    pxRect(cafe.x-22,cafe.y-18,12,12,"#ffd36b");
    pxRect(cafe.x+10,cafe.y-18,12,12,"#ffd36b");
    ctx.restore();
  }
}

let lastFrame=performance.now();

function updateAnimals(dt) {
  if(paused||reducedMotion) return;
  for(const animal of animals) {
    animal.phase+=dt*4;

    if(animal.pause>0) {
      animal.pause-=dt;
      continue;
    }

    let dx=animal.targetX-animal.x;
    let dy=animal.targetY-animal.y;
    const distance=Math.hypot(dx,dy);

    if(distance<.05) {
      animal.pause=.8+Math.random()*2.2;
      const angle=Math.random()*Math.PI*2;
      const radius=.7+Math.random()*.9;
      animal.targetX=Math.max(9.4,Math.min(13.5,animal.x+Math.cos(angle)*radius));
      animal.targetY=Math.max(6.8,Math.min(10.2,animal.y+Math.sin(angle)*radius));
    }
    else {
      animal.x+=dx/distance*animal.speed*dt;
      animal.y+=dy/distance*animal.speed*dt;
    }
  }
}

function draw(now=performance.now()) {
  const dt=Math.min(.05,(now-lastFrame)/1000);
  lastFrame=now;
  updateAnimals(dt);
  updateDayCycle(dt,now);
  ctx.clearRect(0,0,W,H);
  ctx.save();
  ctx.translate(W/2+camera.x,H*.42+camera.y);
  ctx.scale(mapZoom,mapZoom);
  ctx.translate(-W/2,-H*.42);
  drawField();
  drawTerrainSpeckles();

  for(let y=0;y<mapSize;y++) {
    for(let x=0;x<mapSize;x++) {
      const t=map[y][x];

      drawTileDetails(x,y,t.type==="tilled",now);

      const p=iso(x,y);

      if(t.crop) {
        const sway=reducedMotion||paused?0:Math.sin(now/700+(x*17+y*11))*1.6*t.stage;
        const height=5+t.stage*4;
        const stemX=p.x+Math.round(sway*.15);
        const cropColors={
          turnip:{stem:"#477b48",leaf:"#7eb65a",produce:"#e2d4a0"},
          wheat:{stem:"#a27b39",leaf:"#b6a34d",produce:"#e9bf59"},
          strawberry:{stem:"#477b48",leaf:"#62a84d",produce:"#d94e54"},
          pumpkin:{stem:"#477b48",leaf:"#568b43",produce:"#e78c3b"}
        }[t.crop.type];
        pxRect(stemX-2,p.y+20-height,4,height,cropColors.stem);
        pxRect(stemX-8,p.y+16-height,8,5,cropColors.leaf);
        pxRect(stemX,p.y+12-height,8,5,cropColors.leaf);
        pxRect(stemX-11,p.y+20-height*.65,7,5,cropColors.leaf);
        pxRect(stemX+4,p.y+17-height*.55,7,5,cropColors.leaf);
        if(t.stage>=CROPS[t.crop.type].growth) {
          if(t.crop.type==="wheat") {
            pxRect(stemX-3,p.y+9-height,6,10,cropColors.produce);
            pxRect(stemX-6,p.y+11-height,4,4,"#f4d77d");
            pxRect(stemX+3,p.y+15-height,4,4,"#f4d77d");
          }
          else if(t.crop.type==="strawberry") {
            pxRect(stemX-9,p.y+5-height*.45,8,8,cropColors.produce);
            pxRect(stemX+3,p.y+7-height*.4,8,8,cropColors.produce);
            pxRect(stemX-7,p.y+3-height*.45,4,3,"#ffe38b");
            pxRect(stemX+5,p.y+5-height*.4,4,3,"#ffe38b");
          }
          else if(t.crop.type==="pumpkin") {
            pxRect(stemX-8,p.y+6-height*.45,16,10,cropColors.produce);
            pxRect(stemX-3,p.y+4-height*.45,6,3,"#5a8b43");
            pxRect(stemX-12,p.y+8-height*.45,5,5,"#f4ac52");
          }
          else {
            pxRect(stemX-7,p.y+7-height*.35,14,7,cropColors.produce);
            pxRect(stemX-10,p.y+10-height*.35,5,5,"#f2cf78");
            pxRect(stemX+5,p.y+10-height*.35,5,5,"#f2cf78");
            pxRect(stemX-2,p.y+6-height*.35,5,5,"#fff0a0");
          }
        }
      }
    }
  }

  drawLockedParcels();
  const p=iso(selected.x,selected.y);
  ctx.strokeStyle="#fff3a1dd";
  ctx.lineWidth=2;
  ctx.setLineDash([3,3]);
  ctx.beginPath();
  ctx.ellipse(p.x,p.y+18,17,7,0,0,Math.PI*2);
  ctx.stroke();
  ctx.setLineDash([]);

  const entities=[];
  trees.forEach(t=>entities.push({depth:t[0]+t[1],draw:()=>drawTree(t[0],t[1])}));
  buildings.forEach(b=>entities.push({depth:b.x+b.y,draw:()=>drawBuilding(b)}));
  animals.forEach(a=>entities.push({depth:a.x+a.y,draw:()=>drawAnimal(a)}));
  entities.push({depth:player.x+player.y,draw:drawPlayer});
  entities.sort((a,b)=>a.depth-b.depth).forEach(entity=>entity.draw());

  if(weather==="Yağmurlu"&&!reducedMotion&&!paused) {
    ctx.strokeStyle="#d6f1ff88";
    ctx.lineWidth=1;
    for(let i=0;i<36;i++) {
      const rx=(i*83+now*.16)%W;
      const ry=(i*47+now*.32)%H;
      ctx.beginPath();
      ctx.moveTo(rx,ry);
      ctx.lineTo(rx-3,ry+9);
      ctx.stroke();
    }
  }
  updateParticles(dt);
  ctx.restore();
  drawNightOverlay();
  requestAnimationFrame(draw);
}

function burst(x,y,color="#ffe17d") {
  if(reducedMotion) return;
  for(let i=0;i<8;i++) particles.push({x,y,vx:(Math.random()-.5)*55,vy:-20-Math.random()*40,life:.45,color});
}

function strawBurst(x,y,count) {
  if(reducedMotion) return;
  for(let i=0;i<count;i++) {
    particles.push({
      kind:"straw",
      x:x+(i-(count-1)/2)*11,
      y:y-4,
      vx:(Math.random()-.5)*28,
      vy:-38-Math.random()*28,
      life:.9,
      color:"#d4ad47"
    });
  }
}

function updateParticles(dt) {
  if(paused) return;
  for(const particle of particles) {
    particle.life-=dt;
    particle.x+=particle.vx*dt;
    particle.y+=particle.vy*dt;
    particle.vy+=65*dt;
    ctx.globalAlpha=Math.max(0,particle.life/.45);
    if(particle.kind==="straw") {
      pxRect(particle.x-8,particle.y+2,16,7,"#9a6934");
      pxRect(particle.x-6,particle.y-4,12,7,"#d4ad47");
      pxRect(particle.x-10,particle.y-2,5,10,"#c49a3d");
      pxRect(particle.x+5,particle.y-3,5,10,"#c49a3d");
      pxRect(particle.x-5,particle.y+4,10,2,"#70502f");
      pxRect(particle.x-3,particle.y-7,3,5,"#e4c45c");
      pxRect(particle.x+1,particle.y-8,3,6,"#e4c45c");
    }
    else {
      pxRect(particle.x,particle.y,4,4,particle.color);
    }
  }
  ctx.globalAlpha=1;
  particles=particles.filter(particle=>particle.life>0);
}

function toast(s) {
  const el=document.getElementById("message");
  el.textContent=s;
  el.style.opacity=1;
  clearTimeout(toast.timer);
  toast.timer=setTimeout(()=>el.style.opacity=0,1800);
}

function hotbarItemCount(item) {
  if(item.type==="seed") return stock.seeds[item.itemId]||0;
  if(item.type==="produce") return stock.produce[item.itemId]||0;
  if(item.type==="feed") return stock.feed;
  if(item.type==="straw") return stock.straw;
  return 0;
}

function occupiedHotbarItems() {
  return HOTBAR_ITEMS.filter(item=>hotbarItemCount(item)>0);
}

function renderHotbar() {
  const hotbar=document.getElementById("hotbar");
  const focusedIndex=document.activeElement?.dataset.hotbarIndex;
  const occupied=occupiedHotbarItems();
  const slots=[];
  for(let index=0;index<9;index++) {
    slots.push(occupied[index]||null);
  }
  hotbar.innerHTML=slots.map((item,index)=>{
    if(!item) {
      return `<button class="hotbarSlot" type="button" data-hotbar-index="${index}" aria-label="${index+1}. boş slot" aria-pressed="false" disabled>
        <span class="hotbarKey">${index+1}</span>
      </button>`;
    }
    const count=hotbarItemCount(item);
    const shortcut=index<9?`<span class="hotbarKey">${index+1}</span>`:"";
    return `<button class="hotbarSlot" type="button" data-hotbar-index="${index}" aria-label="${item.label}, ${count} adet" aria-pressed="${selectedHotbarItem===item.id}" title="${item.label} · ${count}">
      ${shortcut}<span aria-hidden="true">${item.icon}</span><span class="hotbarCount">${count}</span>
    </button>`;
  }).join("");
  if(focusedIndex!==undefined) hotbar.querySelector(`[data-hotbar-index="${focusedIndex}"]:not(:disabled)`)?.focus({preventScroll:true});
}

function selectHotbarSlot(index) {
  const item=occupiedHotbarItems()[index];
  if(!item||hotbarItemCount(item)<=0) return;
  selectedHotbarItem=item.id;
  if(item.type==="seed") selectedCrop=item.itemId;
  renderHotbar();
  saveGame();
  toast(`${item.label} seçildi.`);
}

function updateUI() {
  document.getElementById("money").textContent=money.toLocaleString("tr-TR")+" TL";
  document.getElementById("day").textContent=`${weather==="Yağmurlu"?"🌧️":weather==="Bulutlu"?"☁️":"☀️"} ${day}. Gün · ${currentSeason()}`;
  document.getElementById("energy").textContent=energy;
  document.getElementById("soundToggle").textContent=audioEnabled?"🔊 Ses":"🔇 Ses";
  document.body.classList.toggle("reduce-motion",reducedMotion);
  renderHotbar();
  updateClockUI();
}

function skySunSvg() {
  return `<svg class="skySvg" viewBox="0 0 48 48" role="img" aria-hidden="true">
    <g fill="none" stroke="#a86f32" stroke-width="2.2" stroke-linecap="round">
      <path d="M24 3v6M24 39v6M3 24h6M39 24h6M9 9l4 4M35 35l4 4M39 9l-4 4M13 35l-4 4"/>
    </g>
    <circle cx="24" cy="24" r="10" fill="#f7ca55" stroke="#a86f32" stroke-width="2"/>
    <circle cx="21" cy="21" r="2" fill="#fff1a4"/>
  </svg>`;
}

function skySunriseSvg() {
  return `<svg class="skySvg" viewBox="0 0 48 48" role="img" aria-hidden="true">
    <g fill="none" stroke="#c47a3a" stroke-width="2" stroke-linecap="round">
      <path d="M24 5v6M9 14l4 4M39 14l-4 4M5 25h5M38 25h5"/>
    </g>
    <path d="M15 27a9 9 0 0 1 18 0" fill="#f7b84d" stroke="#9a5d32" stroke-width="2"/>
    <path d="M7 31c5-4 10-3 14 0 4-4 10-4 20 1v7H7z" fill="#79a66d" stroke="#4f7654" stroke-width="1.5"/>
    <path d="M3 38h42" stroke="#55745a" stroke-width="3" stroke-linecap="round"/>
    <path d="M13 34c3-2 6-1 8 1M30 34c3-2 6-1 8 1" fill="none" stroke="#d7dcaa" stroke-width="1.5"/>
  </svg>`;
}

function skySunsetSvg() {
  return `<svg class="skySvg" viewBox="0 0 48 48" role="img" aria-hidden="true">
    <circle cx="24" cy="24" r="10" fill="#ed8a4e" stroke="#9b5540" stroke-width="2"/>
    <g fill="none" stroke="#d66f48" stroke-width="2" stroke-linecap="round">
      <path d="M24 4v6M8 13l5 5M40 13l-5 5M4 27h7M37 27h7"/>
    </g>
    <path d="M3 32c7-5 14-4 20 0 6-5 14-5 22 0v10H3z" fill="#6d5d69" opacity=".78"/>
    <path d="M3 38c8-3 15-2 21 1 7-4 14-4 21-1" fill="none" stroke="#9b6a78" stroke-width="2"/>
    <path d="M5 42h38" stroke="#4f5961" stroke-width="3" stroke-linecap="round"/>
  </svg>`;
}

function skyMoonSvg() {
  return `<svg class="skySvg" viewBox="0 0 48 48" role="img" aria-hidden="true">
    <path d="M31 5a17 17 0 1 0 10 27A14 14 0 0 1 31 5z" fill="#f4edbd" stroke="#738097" stroke-width="2"/>
    <circle cx="18" cy="20" r="2" fill="#b9b999"/>
    <circle cx="24" cy="31" r="2.5" fill="#b9b999"/>
    <circle cx="13" cy="29" r="1.5" fill="#c9c69f"/>
    <g fill="#fff7b7">
      <circle cx="38" cy="9" r="1.5"/>
      <circle cx="42" cy="17" r="1"/>
      <circle cx="8" cy="10" r="1"/>
    </g>
  </svg>`;
}

function skyEveningSvg() {
  return `<svg class="skySvg" viewBox="0 0 48 48" role="img" aria-hidden="true">
    <path d="M4 37c7-5 14-5 20-1 7-5 14-4 20 1" fill="#9b7891" opacity=".72"/>
    <circle cx="24" cy="24" r="8" fill="#e6a05c" stroke="#9b5540" stroke-width="2"/>
    <g fill="#fff1a4">
      <circle cx="9" cy="12" r="1.5"/>
      <circle cx="38" cy="10" r="1"/>
    </g>
    <path d="M5 40h38" stroke="#725f70" stroke-width="3" stroke-linecap="round"/>
  </svg>`;
}

function updateClockUI() {
  const dawnStart=DAY_LENGTH+NIGHT_LENGTH-DAWN_LENGTH;
  const night=cycleTime>=DAY_LENGTH&&cycleTime<dawnStart;
  document.querySelector(".skyMark.sun").innerHTML=skySunSvg();
  document.querySelector(".skyMark.noon").innerHTML=skySunSvg();
  document.querySelector(".skyMark.evening").innerHTML=skyEveningSvg();
  document.querySelector(".skyMark.moon").innerHTML=skyMoonSvg();
  const compassAngle=cycleTime<=DAY_LENGTH
    ?90+cycleTime/DAY_LENGTH*180
    :270+(cycleTime-DAY_LENGTH)/NIGHT_LENGTH*90;
  document.getElementById("clockMarker").style.transform=`rotate(${compassAngle}deg)`;
  const sleepButton=document.getElementById("nextDay");
  sleepButton.textContent=night?"🌙 Uykuya geç":"🌌 Geceyi bekle";
  sleepButton.disabled=!night||nightBlackRemaining>0;
}

function addQuestProgress(id,amount=1) {
  const statKey={plant:"planted",harvest:"harvested",feed:"fed",collect:"collected",sell:"sold"}[id];
  if(statKey) dailyStats[statKey]=(dailyStats[statKey]||0)+amount;
  for(const quest of quests) {
    if(quest.id===id&&!quest.completed) {
      quest.progress=Math.min(quest.target,(quest.progress||0)+amount);
      if(quest.progress>=quest.target) {
        quest.completed=true;
        money+=quest.reward;
        toast(`🎯 Görev tamamlandı: ${quest.label} (+${quest.reward} TL)`);
      }
    }
  }
}

function checkAchievements() {
  const checks=[
    ["first-harvest",lifetime.harvested>=1,"İlk hasat"],
    ["harvest-10",lifetime.harvested>=10,"Bereketli tarla"],
    ["week-one",lifetime.days>=7,"Bir haftalık çiftçi"],
    ["big-seller",lifetime.sold>=20,"Pazarın yıldızı"]
  ];
  for(const [id,earned,name] of checks) {
    if(earned&&!achievements[id]) {
      achievements[id]=true;
      money+=250;
      toast(`🏅 Başarım: ${name} (+250 TL)`);
    }
  }
}

function isGreenhouseTile(x,y) {
  return buildings.some(building=>building.type==="greenhouse"&&Math.abs(building.x-x)<=2&&Math.abs(building.y-y)<=2);
}

function animalAtSelectedTile() {
  return animals.find(animal=>Math.hypot(animal.x-selected.x,animal.y-selected.y)<1.1);
}

function canOccupy(x,y) {
  if(x<.15||y<.15||x>mapSize-.15||y>mapSize-.15) return false;
  if(!pointInPolygon(x,y,islandVertices)) return false;

  for(const building of buildings) {
    const radiusX=building.type==="greenhouse"?.9:.82;
    const radiusY=building.type==="house"?.68:.58;
    const dx=(x-building.x)/radiusX;
    const dy=(y-building.y)/radiusY;
    if(dx*dx+dy*dy<1) return false;
  }

  for(const tree of trees) {
    if(Math.hypot(x-tree[0],y-tree[1])<.32) return false;
  }

  for(const animal of animals) {
    if(Math.hypot(x-animal.x,y-animal.y)<.42) return false;
  }

  return true;
}

function findAnimalSpawn(preferred) {
  return findOpenPosition(preferred,(x,y)=>{
    if(x<9.3||x>13.6||y<6.7||y>10.4||!canOccupy(x,y)) return false;
    if(Math.hypot(x-player.x,y-player.y)<.7) return false;
    if(animals.some(animal=>Math.hypot(x-animal.x,y-animal.y)<.78)) return false;
    for(const building of buildings) {
      if(Math.hypot((x-building.x)*.8,y-building.y)<1.05) return false;
    }
    return trees.every(tree=>Math.hypot(x-tree[0],y-tree[1])>=.65);
  });
}

function interactAnimal(animal) {
  const distance=Math.hypot(player.x-animal.x,player.y-animal.y);
  if(distance>1.15) {
    const dx=player.x-animal.x;
    const dy=player.y-animal.y;
    const length=distance||1;
    player.target={
      x:Math.max(.2,Math.min(mapSize-.2,animal.x+dx/length*.82)),
      y:Math.max(.2,Math.min(mapSize-.2,animal.y+dy/length*.82))
    };
    pendingAnimalInteraction=animal.id;
    toast(`${animal.name} yanına yaklaşıyorsun...`);
    if(document.getElementById("menuOverlay").classList.contains("open")) closeMenu();
    return;
  }

  if(animal.ready) {
    if(!hasStorageSpace()) {
      toast(`Çanta dolu (${inventoryUsed()}/${inventoryCapacity()}). Önce ürün sat veya ambarı yükselt.`);
      return;
    }
    animal.ready=false;
    stock.produce[animal.product]=(stock.produce[animal.product]||0)+1;
    addQuestProgress("collect");
    const point=iso(animal.x,animal.y);
    burst(point.x,point.y-18,"#fff1a1");
    playCue("harvest");
    toast(`${animal.name} ürün verdi: ${productName(animal.product)}.`);
  }
  else if(animal.fedDay!==day&&(stock.feed>0||stock.straw>0)) {
    if(stock.straw>0) stock.straw--;
    else stock.feed--;
    animal.fedDay=day;
    animal.happiness=Math.min(100,animal.happiness+18);
    addQuestProgress("feed");
    toast(`${animal.name} beslendi. Mutluluk ${animal.happiness}%.`);
  }
  else {
    toast(stock.feed===0&&stock.straw===0?"Yem kalmadı; pazardan yem veya saman al.":"Bu hayvan bugün zaten beslendi.");
  }
  updateUI();
  saveGame();
}

function action() {
  const t=map[selected.y]?.[selected.x];
  player.actionUntil=performance.now()+360;
  ensureAudio();

  const nearbyAnimal=animalAtSelectedTile();
  if(nearbyAnimal) {
    interactAnimal(nearbyAnimal);
    return;
  }

  if(!t) {
    toast("Burada işlem yapılamıyor.");
    return;
  }

  if(!plotIsUnlocked(selected.x,selected.y)) {
    const id=parcelFor(selected.x,selected.y);
    toast(`Bu arazi kilitli · Açılış bedeli ${parcelCost(id).toLocaleString("tr-TR")} TL`);
    return;
  }

  if(buildings.some(building=>Math.abs(building.x-selected.x)<1.2&&Math.abs(building.y-selected.y)<1.2)) {
    toast("Bina üzerine ekim yapılamaz.");
    return;
  }

  if(energy<5) {
    toast("Enerjin azaldı. Dinlenmelisin.");
    return;
  }

  if(t.crop && t.stage>=CROPS[t.crop.type].growth) {
    const crop=t.crop.type;
    const cropDetails=CROPS[crop];
    const yieldCount=cropDetails.yieldMin
      +Math.floor(Math.random()*(cropDetails.yieldMax-cropDetails.yieldMin+1))
      +(buildingLevel>=3?1:0);
    const strawCount=crop==="wheat"?2+Math.floor(Math.random()*2):0;
    if(!hasStorageSpace(yieldCount+strawCount)) {
      toast(`Çanta dolu (${inventoryUsed()}/${inventoryCapacity()}). Önce ürün sat veya ambarı yükselt.`);
      return;
    }
    t.crop=false;
    t.stage=0;
    stock.produce[crop]=(stock.produce[crop]||0)+yieldCount;
    if(crop==="wheat") {
      stock.straw=(stock.straw||0)+strawCount;
    }
    energy=Math.max(0,energy-2);
    lifetime.harvested+=yieldCount;
    addQuestProgress("harvest",yieldCount);
    checkAchievements();
    const harvestedPoint=iso(selected.x,selected.y);
    burst(harvestedPoint.x,harvestedPoint.y-10,"#f3d16b");
    if(crop==="wheat") strawBurst(harvestedPoint.x+18,harvestedPoint.y-12,Math.min(3,strawCount));
    playCue("harvest");
    toast(crop==="wheat"
      ?`${CROPS[crop].icon} ${CROPS[crop].name} hasat edildi: +${yieldCount}, saman: +${strawCount}.`
      :`${CROPS[crop].icon} ${CROPS[crop].name} hasat edildi: +${yieldCount}.`);
  }
  else if(t.crop) {
    toast(`${CROPS[t.crop.type].name} ${Math.max(0,CROPS[t.crop.type].growth-t.stage)} gün sonra hasat edilebilir.`);
  }
  else if(t.type==="grass") {
    t.type="tilled";
    energy-=5;
    toast("🪴 Toprak hazırlandı. Tohum seçip tekrar işlem yap.");
  }
  else {
    if(HOTBAR_ITEMS.find(item=>item.id===selectedHotbarItem)?.type!=="seed") {
      toast("Ekim yapmak için alttaki envanterden bir tohum seç.");
      return;
    }
    const crop=CROPS[selectedCrop];
    if(!crop) return;
    if((stock.seeds[selectedCrop]||0)<1) {
      toast(`${crop.name} tohumu yok. Menüden satın al.`);
      updateUI();
      return;
    }
    const season=currentSeason();
    if(!crop.seasons.includes(season)&&!isGreenhouseTile(selected.x,selected.y)) {
      toast(`${crop.name} ${season} mevsiminde yetişmez. Serada deneyebilirsin.`);
      return;
    }
    stock.seeds[selectedCrop]--;
    t.crop={type:selectedCrop};
    t.stage=1;
    energy-=5;
    addQuestProgress("plant");
    burst(iso(selected.x,selected.y).x,iso(selected.x,selected.y).y+7,"#91ce72");
    playCue("plant");
    toast(`${crop.icon} ${crop.name} tohumu ekildi.`);
  }

  updateUI();
  if(document.getElementById("menuOverlay").classList.contains("open")) renderMenu();
  saveGame();
}

document.getElementById("action").onclick=action;

function advanceDay() {
  const previousDay=day;
  day++;
  cycleTime=0;
  nightBlackRemaining=0;
  lifetime.days++;
  energy=100;
  weather=["Güneşli","Güneşli","Bulutlu","Yağmurlu"][Math.floor(Math.random()*4)];

  for(let y=0;y<mapSize;y++) {
    for(let x=0;x<mapSize;x++) {
      const tile=map[y][x];
      if(tile.crop) {
        const crop=CROPS[tile.crop.type];
        if(crop.seasons.includes(currentSeason())||isGreenhouseTile(x,y)) {
          tile.stage=Math.min(crop.growth,tile.stage+(weather==="Yağmurlu"?2:1));
        }
      }
    }
  }

  for(const animal of animals) {
    if(animal.fedDay===previousDay) {
      animal.happiness=Math.min(100,animal.happiness+10);
      if(animal.happiness>=35) animal.ready=true;
    }
    else {
      animal.happiness=Math.max(0,animal.happiness-12);
    }
  }
  makeDailyQuests();
  orderCompletedToday=false;
  activeOrder=newMarketOrder();
  checkAchievements();
  toast(`Yeni gün başladı: ${weather}. Bitkiler ve hayvanlarını kontrol et.`);
  if(weather==="Yağmurlu") playCue("rain");
  else if(weather==="Güneşli") playCue("bird");
  updateUI();
  saveGame();
}

function beginNight() {
  const dawnStart=DAY_LENGTH+NIGHT_LENGTH-DAWN_LENGTH;
  if(cycleTime<DAY_LENGTH||cycleTime>=dawnStart||nightBlackRemaining>0) return;
  cycleTime=dawnStart;
  nightBlackRemaining=3.5;
  updateClockUI();
  toast("Uyudun. Gün doğumuyla uyanacaksın.");
  saveGame();
}

function updateDayCycle(dt,now) {
  if(!paused) {
    if(nightBlackRemaining>0) {
      nightBlackRemaining=Math.max(0,nightBlackRemaining-dt);
    }
    else {
      cycleTime+=dt;
      if(cycleTime>=DAY_LENGTH+NIGHT_LENGTH) {
        advanceDay();
      }
    }
  }

  if(now-lastClockUpdate>350) {
    updateClockUI();
    lastClockUpdate=now;
  }
}

document.getElementById("nextDay").onclick=beginNight;

function productName(id) {
  return ({egg:"Yumurta",milk:"Süt",wool:"Yün"})[id]||CROPS[id]?.name||id;
}

function openMenu(tab="overview") {
  paused=true;
  document.getElementById("menuOverlay").classList.add("open");
  if(tab==="tutorial") renderTutorial();
  else renderMenu(tab);
  const firstButton=document.querySelector("#menuActions button, #menuContent button");
  firstButton?.focus();
}

function closeMenu() {
  document.getElementById("menuOverlay").classList.remove("open");
  paused=false;
  welcomeSeen=true;
  tutorialSeen=true;
  saveGame();
  document.getElementById("menuButton").focus();
}

function card(title,description,buttonText="",actionName="",id="",badge="") {
  const safe=value=>String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  return `<article class="menuCard"><div><strong>${safe(title)}</strong><small>${safe(description)}</small>${badge?`<span class="statusBadge">${safe(badge)}</span>`:""}</div>${buttonText?`<button data-action="${safe(actionName)}" data-id="${safe(id)}">${safe(buttonText)}</button>`:""}</article>`;
}

const tutorialPages=[
  {
    icon:"🧭",
    title:"Çiftliğinde gez",
    text:"WASD veya yön tuşlarıyla yürü; telefonda sol alttaki joystick’i kullan. Haritaya dokunarak hedef belirleyebilirsin. İki parmakla haritayı büyültüp küçültebilir ve aynı hareketle kaydırabilirsin. Ağaçların, binaların ve hayvanların içinden geçemezsin."
  },
  {
    icon:"🌱",
    title:"Ekin yetiştir",
    text:"Boş bir arazi seçip İşlem’e basarak toprağı sür. Alttaki envanterden tohuma dokun veya 1–9 tuşlarıyla seç; sürülmüş toprağa tekrar İşlem yaparak ek. Birkaç oyun günü bekle, olgunlaşınca İşlem’le hasat et. Her bitki en az 2 ürün verir."
  },
  {
    icon:"🐔",
    title:"Hayvanlarına bak",
    text:"Hayvan menüsünden bir hayvanı besle veya ürününü topla. Uzakta olsan bile karakter yanına yürür. Hayvanları düzenli beslemek mutluluklarını ve üretimlerini korur."
  },
  {
    icon:"🛒",
    title:"Çiftliğini büyüt",
    text:"Ürünlerini Çanta’dan sat; Pazar’dan tohum, yem ve yeni arazi al. Günlük siparişleri ve görevleri tamamlayarak para kazan. Zaman kendi ilerler: gündüzden sonra kısa bir gece olur, şafakta ekinler büyür. Oyun bu cihazda otomatik kaydedilir."
  }
];

function characterPortraitSvg(style,gender) {
  const female=gender==="female";
  const skin=({classic:"#e2b184",ranger:"#dba77a",farmer:"#efbd8c",adventure:"#c99570"})[style]||"#e2b184";
  const shirt=({classic:"#3f7182",ranger:"#6d7e52",farmer:"#9b7048",adventure:"#7a5b91"})[style]||"#3f7182";
  const trim=({classic:"#76a2aa",ranger:"#98a86b",farmer:"#d1b17a",adventure:"#b59ac5"})[style]||"#76a2aa";
  const hair=({classic:"#8a5a3c",ranger:"#b26d45",farmer:"#d0ad78",adventure:"#4b3a3a"})[style]||"#8a5a3c";
  const maleHair=style==="ranger"?"#3f342c":style==="classic"?"#6b4a32":hair;
  const hat=style==="farmer"
    ?`<path d="M13 16h38l-5 7H18z" fill="#d6b76f" stroke="#7d6541" stroke-width="2"/><rect x="24" y="10" width="16" height="9" rx="3" fill="#caa85e" stroke="#7d6541" stroke-width="2"/>`
    :style==="ranger"
      ?`<path d="M17 17c3-10 15-12 22-4l4 7H17z" fill="#7f8e5d" stroke="#46533a" stroke-width="2"/><path d="M14 20h28" stroke="#46533a" stroke-width="3"/>`
      :style==="adventure"
        ?`<path d="M18 15l10-7 10 7v5H18z" fill="#9a7ab1" stroke="#584668" stroke-width="2"/><path d="M15 18h30" stroke="#584668" stroke-width="3"/>`
        :`<path d="M18 15c3-7 17-7 20 0v5H18z" fill="${hair}" stroke="#5d3f31" stroke-width="2"/>`;
  const locks=female
    ?`<rect x="14" y="19" width="7" height="20" rx="3" fill="${hair}"/><rect x="35" y="19" width="7" height="20" rx="3" fill="${hair}"/>`
    :`<rect x="17" y="24" width="22" height="7" rx="3" fill="${maleHair}"/>`;
  return `<svg class="characterPortrait" viewBox="0 0 56 56" role="img" aria-label="${female?"Kadın":"Erkek"} karakter" style="width:56px;height:56px">
    <rect x="11" y="43" width="34" height="8" rx="4" fill="#9b8f74" opacity=".45"/>
    ${hat}
    ${locks}
    <rect x="17" y="17" width="22" height="25" rx="7" fill="${skin}" stroke="#704f3d" stroke-width="1.5"/>
    <rect x="15" y="39" width="26" height="13" rx="5" fill="${shirt}" stroke="#4d4f48" stroke-width="1.5"/>
    <rect x="23" y="41" width="10" height="11" fill="${trim}"/>
    <circle cx="23" cy="29" r="1.5" fill="#3f332b"/>
    <circle cx="33" cy="29" r="1.5" fill="#3f332b"/>
    <path d="M24 35c3 2 6 2 9 0" fill="none" stroke="#835d4d" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`;
}

function renderTutorial() {
  const page=tutorialPages[tutorialStep];
  document.getElementById("menuTitle").textContent="Çiftlik Rehberi";
  const creator=tutorialStep===0?`
    <div class="characterCreator" aria-label="Karakter seçimi">
      <p><b>Karakterini seç</b> — Adın: <b>Toprak</b></p>
      <div class="characterGender">
        <button type="button" data-character-gender="female" aria-pressed="${player.gender==="female"}" title="Kadın karakter">${characterPortraitSvg("classic","female")}<b>Kadın</b></button>
        <button type="button" data-character-gender="male" aria-pressed="${player.gender==="male"}" title="Erkek karakter">${characterPortraitSvg("classic","male")}<b>Erkek</b></button>
      </div>
      ${[
        ["classic","Klasik"],
        ["ranger","Ranger"],
        ["farmer","Çiftçi"],
        ["adventure","Maceracı"]
      ].map(([style,label])=>`<button type="button" data-character="${style}" aria-pressed="${player.style===style}" title="${label}">${characterPortraitSvg(style,player.gender)}<small>${label}</small></button>`).join("")}
    </div>`:"";
  document.getElementById("menuContent").innerHTML=`
    <p><b>${page.icon} Adım ${tutorialStep+1} / ${tutorialPages.length}: ${page.title}</b></p>
    <p>${page.text}</p>${creator}
    <div class="statusBadge" aria-live="polite">${tutorialPages.map((_,index)=>index===tutorialStep?"●":"○").join(" ")}</div>`;
  const back=tutorialStep>0?`<button data-action="tutorial-prev">← Geri</button>`:"";
  const forward=tutorialStep<tutorialPages.length-1
    ?`<button data-action="tutorial-next">İleri →</button>`
    :`<button data-action="tutorial-finish">Çiftliğe başla 🌱</button>`;
  document.getElementById("menuActions").innerHTML=`
    ${back}${forward}
    <button data-action="tutorial-skip">Rehberi atla</button>`;
}

function renderMenu(tab="overview") {
  const content=document.getElementById("menuContent");
  const actions=document.getElementById("menuActions");
  document.getElementById("menuTitle").textContent=({
    overview:"Çiftlik Menüsü",inventory:"Çanta ve Envanter",shop:"Çiftlik Pazarı",
    market:"Köy Siparişleri",animals:"Hayvanlar",quests:"Görevler ve Başarımlar",
    settings:"Ayarlar",help:"Nasıl Oynanır"
  })[tab]||"Çiftlik Menüsü";
  const tabs=["overview","inventory","shop","market","animals","quests"];
  const labels={overview:"Menü",inventory:"Çanta",shop:"Pazar",market:"Sipariş",animals:"Hayvan",quests:"Görev"};
  const tabMarkup=`<nav class="menuTabs" aria-label="Çiftlik bölümleri">${tabs.map(item=>`<button data-tab="${item}" aria-pressed="${item===tab}">${labels[item]}</button>`).join("")}</nav>`;

  if(tab==="inventory") {
    const seedCards=Object.entries(CROPS).map(([id,crop])=>card(`${crop.icon} ${crop.name} tohumu`,`Çantada ${stock.seeds[id]||0} · Mevsim: ${crop.seasons.join(", ")}`,`Ekim seç`,"set-crop",id,`Tohum ${crop.seedPrice} TL`)).join("");
    const produceIds=[...Object.keys(CROPS),"egg","milk","wool"];
    const produceCards=produceIds.map(id=>{
      const count=stock.produce[id]||0;
      const price=CROPS[id]?.sellPrice||({egg:85,milk:160,wool:210})[id];
      return card(`${CROPS[id]?.icon||({egg:"🥚",milk:"🥛",wool:"🧶"})[id]} ${productName(id)}`,`Stokta ${count} · Birim fiyat ${price} TL`,count?`Hepsini sat`:"",count?"sell":"",id);
    }).join("");
    content.innerHTML=tabMarkup+`<p>Depo: <b>${inventoryUsed()}/${inventoryCapacity()}</b> · Yem: <b>${stock.feed}</b> · Saman: <b>${stock.straw||0}</b> · Seçili ekin: <b>${CROPS[selectedCrop].name}</b></p><h3>Tohumlar</h3>${seedCards}<h3>Ürünler</h3>${produceCards}${card("Saman demeti","Buğday hasadında çıkan demetler; hayvanları beslemek için kullanılabilir.","","", "",`${stock.straw||0} adet`)}`;
  }
  else if(tab==="shop") {
    const seedCards=Object.entries(CROPS).map(([id,crop])=>card(`${crop.icon} ${crop.name} tohumu`,`Büyüme ${crop.growth} gün · Hasat ${crop.yieldMin}-${crop.yieldMax} adet · ${crop.seasons.join(", ")}`,`${crop.seedPrice} TL al`,"buy-seed",id)).join("");
    const nextPlot=[0,2,6].find(id=>!expandedPlots.includes(id));
    const plotCost=nextPlot===undefined?0:3000+expandedPlots.filter(id=>[0,2,6].includes(id)).length*3500;
    content.innerHTML=tabMarkup+`<p>Cüzdan: <b>${money.toLocaleString("tr-TR")} TL</b> · Depo seviyesi ${buildingLevel}</p><h3>Tohumlar</h3>${seedCards}
      ${card("🌾 Hayvan yemi","Her hayvanı günde bir kez besleyebilirsin.","120 TL al","buy-feed")}
      ${nextPlot!==undefined?card("🗺️ Yeni arazi parseli","25 ekim alanı açılır; parsel haritada kilit işaretiyle gösterilir.",`${plotCost.toLocaleString("tr-TR")} TL aç`,"buy-plot",String(nextPlot)):card("🗺️ Arazi","Tüm parseller açıldı.","Tamam")}
      ${buildingLevel<5?card("🏚️ Ambar yükseltmesi",`Seviye ${buildingLevel+1}: depo kapasitesi +20${buildingLevel===2?" ve hasat başına +1 ürün":""}.`,`${2500*buildingLevel} TL yükselt`,"upgrade"):card("🏚️ Ambar","En yüksek seviye.","Seviye 5")}`;
  }
  else if(tab==="market") {
    if(!activeOrder&&!orderCompletedToday) activeOrder=newMarketOrder();
    if(orderCompletedToday) content.innerHTML=tabMarkup+"<p>Bugünkü kasaba siparişi tamamlandı. Yarın yenisi gelecek.</p>";
    else {
      const crop=CROPS[activeOrder.crop];
      const canFill=(stock.produce[activeOrder.crop]||0)>=activeOrder.quantity;
      const reward=activeOrder.reward||Math.round(crop.sellPrice*activeOrder.quantity*1.35);
      activeOrder.reward=reward;
      content.innerHTML=tabMarkup+`<p>Kasaba her gün yeni bir sipariş yayınlar. Sipariş, normal satıştan daha fazla kazandırır.</p>${card(`📦 ${crop.icon} ${crop.name} siparişi`,`İstenen: ${activeOrder.quantity} · Sende: ${stock.produce[activeOrder.crop]||0} · Ödül: ${reward} TL`,canFill?"Siparişi teslim et":"Ürün bekleniyor",canFill?"fulfill-order":"", "",canFill?"Hazır":"Eksik ürün")}`;
    }
  }
  else if(tab==="animals") {
    const animalCards=animals.map(animal=>{
      const kind=({chicken:"Tavuk",cow:"İnek",sheep:"Koyun"})[animal.kind];
      const product=productName(animal.product);
      const badge=animal.ready?`${product} hazır`:animal.fedDay===day?"Bugün beslendi":`Mutluluk ${animal.happiness}%`;
      return card(`${animal.kind==="chicken"?"🐔":animal.kind==="cow"?"🐄":"🐑"} ${animal.name} · ${kind}`,`Günde bir yem tüketir. Ürün: ${product}. Mutluluk düşerse üretim durur.`,animal.ready?"Ürünü topla":animal.fedDay===day?"":`Besle · ${stock.feed} yem` ,animal.ready?"animal-collect":animal.fedDay===day?"":"animal-feed",animal.id,badge);
    }).join("");
    content.innerHTML=tabMarkup+`<p>Hayvanları her gün besle; ertesi gün ürünleri hazır olur. Beslenmeyen hayvanların mutluluğu düşer. Kapasite: ${animals.length}/${MAX_ANIMALS}.</p>${animalCards}
      ${card("🐔 Yeni tavuk","Yumurta üretir. Başlangıç maliyeti 900 TL.","900 TL al","buy-animal","chicken")}
      ${card("🐄 Yeni inek","Süt üretir. Başlangıç maliyeti 1.800 TL.","1.800 TL al","buy-animal","cow")}
      ${card("🐑 Yeni koyun","Yün üretir. Başlangıç maliyeti 1.500 TL.","1.500 TL al","buy-animal","sheep")}`;
  }
  else if(tab==="quests") {
    const questCards=quests.map(quest=>card(quest.label,`İlerleme ${quest.progress||0}/${quest.target} · Ödül ${quest.reward} TL`,quest.completed?"Tamamlandı":"", "", "",quest.completed?"Bitti":"Günlük")).join("");
    const earned=Object.entries(achievements).filter(([,value])=>value).map(([id])=>({ "first-harvest":"İlk hasat","harvest-10":"Bereketli tarla","week-one":"Bir haftalık çiftçi","big-seller":"Pazarın yıldızı"}[id]||id));
    content.innerHTML=tabMarkup+`<p>Görevler her sabah yenilenir. Başarımlar kalıcıdır.</p><h3>Bugünün görevleri</h3>${questCards}<h3>Başarımlar (${earned.length}/4)</h3>${earned.length?earned.map(name=>card(`🏅 ${name}`,"Kalıcı başarım")).join(""):card("Henüz başarım yok","İlk ürününü hasat et.")}`;
  }
  else if(tab==="settings") {
    content.innerHTML=tabMarkup+`
      ${card("👤 Karakter · Toprak",`Görünüm: ${player.gender==="male"?"Erkek":"Kadın"} · ${({classic:"Klasik",ranger:"Ranger",farmer:"Çiftçi",adventure:"Maceracı"})[player.style]||"Klasik"}.`,"Karakter seç","character")}
      ${card("🔊 Ses efektleri","Adım, ekim ve hasat seslerini aç/kapat.",audioEnabled?"Kapat":"Aç","toggle-audio","",audioEnabled?"Açık":"Kapalı")}
      ${card("🌿 Hareket azaltma","Bitki salınımı, parçacıklar ve dekoratif hareketleri azaltır.",reducedMotion?"Kapat":"Aç","toggle-motion","",reducedMotion?"Açık":"Kapalı")}
      ${card("💾 Kayıt durumu",`${saveReadOnly?"Daha yeni sürüme ait kayıt korumalı; bu oturum kaydedilmiyor.":"Oyun bu cihazın tarayıcısına otomatik kaydedilir."} Depo ${inventoryUsed()}/${inventoryCapacity()}.`,"Şimdi kaydet","save")}
      ${card("⏸️ Duraklat","Menü açıkken oyun zaten duraklatılır.","Oyuna dön","resume")}
      ${card("🗑️ Yeni çiftlik","Mevcut cihaz kaydını silip sıfırdan başlatır.","Yeni oyun","new-game")}`;
  }
  else if(tab==="help") {
    content.innerHTML=tabMarkup+`<p><b>Hareket:</b> WASD/yön tuşları veya dokunmatik joystick. Tıklayarak hedef kareye yürü. Ağaçların, yapıların ve hayvanların içinden geçemezsin.</p>
      <p><b>Ekin:</b> Önce toprağı işle, çantadan tohumu seç, ek ve hasat olgunlaşınca İşlem'e bas. Mevsime uygun ekinleri seç; sera tüm mevsimlerde yetiştirir.</p>
      <p><b>Hayvan:</b> Hayvanın olduğu yere dokunup İşlem'e basınca yanına yaklaşıp etkileşirsin. Hayvan menüsünden de besle/topla seçebilirsin; uzaktaysan karakter yanına yürür. Ertesi gün hayvan ürün verir.</p>
      <p><b>Gün ve gece:</b> Çiftlik açıkken gün yaklaşık 90 saniyede akşam olur. Ay simgeleri göründüğünde “Uykuya geç” ile şafağı başlatabilirsin; güneş doğarken uyanırsın. Uyuyana kadar gece, ardından gün doğumu ve yeni gün kendiliğinden gelir. Menü açıkken zaman durur.</p>
      <p><b>Para:</b> Ürünleri Çanta'dan sat, pazardan tohum/yem/alana al, siparişleri tamamla. Görevler ve başarımlar ödül verir.</p>
      <p><b>Kayıt:</b> Çiftlik otomatik olarak bu tarayıcıya kaydolur. Menüden duraklatabilir ve ayarları değiştirebilirsin.</p>`;
  }
  else {
    content.innerHTML=tabMarkup+`<p>Hoş geldin! Çiftliğin kaydediliyor; istediğin zaman aynı tarayıcıdan devam edebilirsin.</p>
      ${card("📖 Oyunu tanı","Hareket, ekim, hayvan bakımı ve çiftliği büyütmeyi kısa rehberle öğren.","Rehberi başlat","tutorial")}
      ${card("🌱 Tarlaya başla","Toprağı işle, tohum seç, ek ve ürünü hasat et.","Çanta","inventory")}
      ${card("🛒 Tohum ve yem al","Pazar, arazi ve ambar geliştirmelerini aç.","Pazar","shop")}
      ${card("📦 Siparişleri gör","Kasaba siparişleri ürünlerini daha yüksek fiyata alır.","Sipariş","market")}
      ${card("🐔 Hayvanlarla ilgilen","Yem ver, mutlu tut ve ürünlerini topla.","Hayvanlar","animals")}
      ${card("🎯 Görevlerini izle","Günlük görevler ve kalıcı başarımlar.","Görevler","quests")}`;
  }
  actions.innerHTML=`<button data-action="resume">Oyuna dön</button><button data-action="save">💾 Kaydet</button><button data-action="settings">Ayarlar</button><button data-action="help">Yardım</button>`;
}

function sellProduce(id) {
  const count=stock.produce[id]||0;
  if(!count) return;
  const price=CROPS[id]?.sellPrice||({egg:85,milk:160,wool:210})[id];
  stock.produce[id]=0;
  const earned=count*price;
  money+=earned;
  lifetime.sold+=count;
  addQuestProgress("sell",count);
  checkAchievements();
  toast(`${productName(id)} satıldı: +${earned.toLocaleString("tr-TR")} TL.`);
  updateUI();
  saveGame();
  renderMenu("inventory");
}

function purchaseSeed(id) {
  const crop=CROPS[id];
  if(!crop||money<crop.seedPrice) {
    toast("Bu tohumu almak için yeterli paran yok.");
    return;
  }
  if(!hasStorageSpace()) {
    toast(`Çanta dolu (${inventoryUsed()}/${inventoryCapacity()}). Önce ürün sat veya ambarı yükselt.`);
    return;
  }
  money-=crop.seedPrice;
  stock.seeds[id]=(stock.seeds[id]||0)+1;
  toast(`${crop.name} tohumu alındı.`);
  updateUI();
  saveGame();
  renderMenu("shop");
}

function handleMenuAction(actionName,id) {
  if(actionName==="character") {
    tutorialStep=0;
    renderTutorial();
    return;
  }
  if(actionName==="tutorial") {
    tutorialStep=0;
    renderTutorial();
    return;
  }
  if(actionName==="tutorial-prev") {
    tutorialStep=Math.max(0,tutorialStep-1);
    renderTutorial();
    return;
  }
  if(actionName==="tutorial-next") {
    tutorialStep=Math.min(tutorialPages.length-1,tutorialStep+1);
    renderTutorial();
    return;
  }
  if(actionName==="tutorial-finish"||actionName==="tutorial-skip") {
    closeMenu();
    return;
  }
  if(["overview","inventory","shop","market","animals","quests","settings","help"].includes(actionName)) {
    renderMenu(actionName);
    return;
  }
  if(actionName==="resume") { closeMenu(); return; }
  if(actionName==="save") {
    if(saveGame()) toast("Çiftlik kaydedildi.");
    else if(saveReadOnly) toast("Daha yeni sürüme ait kayıt üzerine yazılmadı.");
    renderMenu("settings");
    return;
  }
  if(actionName==="set-crop"&&CROPS[id]) {
    selectedCrop=id;
    selectedHotbarItem=`seed:${id}`;
    toast(`${CROPS[id].name} ekilecek tohum olarak seçildi.`);
    updateUI();
    saveGame();
    renderMenu("inventory");
    return;
  }
  if(actionName==="sell") { sellProduce(id); return; }
  if(actionName==="buy-seed") { purchaseSeed(id); return; }
  if(actionName==="buy-feed") {
    if(money<120) toast("Yem almak için 120 TL gerekli.");
    else if(!hasStorageSpace(5)) toast("Yem almak için çantada 5 boş yer olmalı.");
    else {money-=120;stock.feed+=5;toast("5 yem alındı.");}
    updateUI();saveGame();renderMenu("shop");return;
  }
  if(actionName==="buy-plot") {
    const plotId=Number(id);
    const cost=3000+expandedPlots.filter(item=>[0,2,6].includes(item)).length*3500;
    if(money<cost) toast(`Yeni parsel için ${cost.toLocaleString("tr-TR")} TL gerekli.`);
    else {money-=cost;expandedPlots.push(plotId);toast("Yeni arazi parseli açıldı!");}
    updateUI();saveGame();renderMenu("shop");return;
  }
  if(actionName==="upgrade") {
    const cost=2500*buildingLevel;
    if(money<cost) toast(`Ambar yükseltmesi için ${cost.toLocaleString("tr-TR")} TL gerekli.`);
    else {money-=cost;buildingLevel++;toast(`Ambar ${buildingLevel}. seviyeye yükseltildi.`);}
    updateUI();saveGame();renderMenu("shop");return;
  }
  if(actionName==="fulfill-order"&&activeOrder) {
    const count=stock.produce[activeOrder.crop]||0;
    if(count<activeOrder.quantity) toast("Sipariş için yeterli ürün yok.");
    else {
      stock.produce[activeOrder.crop]-=activeOrder.quantity;
      money+=activeOrder.reward||Math.round(CROPS[activeOrder.crop].sellPrice*activeOrder.quantity*1.35);
      lifetime.sold+=activeOrder.quantity;
      addQuestProgress("sell",activeOrder.quantity);
          activeOrder=null;
          orderCompletedToday=true;
      checkAchievements();
      toast("Kasaba siparişi teslim edildi!");
      updateUI();saveGame();renderMenu("market");
    }
    return;
  }
  if(actionName==="animal-feed"||actionName==="animal-collect") {
    const animal=animals.find(item=>item.id===id);
    if(!animal) return;
    selected={x:Math.round(animal.x),y:Math.round(animal.y)};
    interactAnimal(animal);
    renderMenu("animals");
    return;
  }
  if(actionName==="buy-animal") {
    const cost=({chicken:900,cow:1800,sheep:1500})[id];
    const details=({
      chicken:{name:`Tavuk ${animals.filter(animal=>animal.kind==="chicken").length+1}`,color:"#fff",product:"egg",x:10.4,y:8.1},
      cow:{name:`İnek ${animals.filter(animal=>animal.kind==="cow").length+1}`,color:"#a77954",product:"milk",x:11.4,y:8.9},
      sheep:{name:`Koyun ${animals.filter(animal=>animal.kind==="sheep").length+1}`,color:"#f0dfb8",product:"wool",x:10.8,y:9.1}
    })[id];
    if(!cost||!details) toast("Geçersiz hayvan seçimi.");
    else if(!hasAnimalCapacity(animals.length)) toast(`Hayvan kapasitesi dolu (${MAX_ANIMALS}).`);
    else if(money<cost) toast(`Bu hayvan için ${cost.toLocaleString("tr-TR")} TL gerekli.`);
    else {
      const spawn=findAnimalSpawn(details);
      if(!spawn) toast("Hayvanlar için uygun bir yer kalmadı.");
      else {
        money-=cost;
        animals.push({id:`${id}-${Date.now()}`,kind:id,...details,x:spawn.x,y:spawn.y,targetX:spawn.x,targetY:spawn.y,phase:Math.random()*5,speed:.23,pause:1,happiness:65,fedDay:0,ready:false});
        toast(`${details.name} çiftliğe katıldı.`);
      }
    }
    updateUI();saveGame();renderMenu("animals");return;
  }
  if(actionName==="toggle-audio") {
    audioEnabled=!audioEnabled;
    if(audioEnabled) ensureAudio();
    updateUI();saveGame();renderMenu("settings");return;
  }
  if(actionName==="toggle-motion") {
    reducedMotion=!reducedMotion;
    updateUI();saveGame();renderMenu("settings");return;
  }
  if(actionName==="new-game") {
    if(!confirm("Kayıtlı çiftlik silinsin ve yeni oyun başlatılsın mı?")) return;
    try {
      localStorage.removeItem(STORAGE_KEY);
      location.reload();
    }
    catch(error) {
      console.error("Kayıt silinemedi:",error);
      toast("Kayıt silinemedi. Tarayıcı depolama iznini kontrol et.");
    }
  }
}

document.getElementById("menuButton").addEventListener("click",()=>openMenu());
const statusWidget=document.getElementById("statusWidget");
const statusToggle=document.getElementById("statusToggle");
statusToggle.addEventListener("click",()=>{
  const open=statusWidget.classList.toggle("open");
  statusToggle.setAttribute("aria-expanded",open?"true":"false");
});
document.addEventListener("pointerdown",event=>{
  if(statusWidget.classList.contains("open")&&!statusWidget.contains(event.target)){
    statusWidget.classList.remove("open");
    statusToggle.setAttribute("aria-expanded","false");
  }
});
document.addEventListener("keydown",event=>{
  if(event.key==="Escape"&&statusWidget.classList.contains("open")){
    statusWidget.classList.remove("open");
    statusToggle.setAttribute("aria-expanded","false");
    statusToggle.focus();
  }
});
document.getElementById("hotbar").addEventListener("click",event=>{
  const button=event.target.closest("button[data-hotbar-index]");
  if(button) selectHotbarSlot(Number(button.dataset.hotbarIndex));
});
document.getElementById("menuActions").addEventListener("click",event=>{
  const button=event.target.closest("button[data-action]");
  if(button) handleMenuAction(button.dataset.action,button.dataset.id);
});
document.getElementById("menuContent").addEventListener("click",event=>{
  const button=event.target.closest("button");
  if(!button) return;
  if(button.dataset.characterGender) {
    player.gender=button.dataset.characterGender==="male"?"male":"female";
    saveGame();
    renderTutorial();
    return;
  }
  if(button.dataset.character) {
    player.style=button.dataset.character;
    saveGame();
    renderTutorial();
    return;
  }
  if(button.dataset.tab) renderMenu(button.dataset.tab);
  else if(button.dataset.action) handleMenuAction(button.dataset.action,button.dataset.id);
});
document.getElementById("menuOverlay").addEventListener("click",event=>{
  if(event.target.id==="menuOverlay") closeMenu();
});

document.getElementById("soundToggle").onclick=()=>{
  audioEnabled=!audioEnabled;
  document.getElementById("soundToggle").textContent=audioEnabled?"🔊 Ses":"🔇 Ses";
  if(audioEnabled) ensureAudio();
  saveGame();
};

function screenToTile(px,py) {
  return screenToTileFromPointer(px,py,{
    width:W,
    height:H,
    cameraX:camera.x,
    cameraY:camera.y,
    zoom:mapZoom,
    tileWidth:tileW,
    tileHeight:tileH
  });
}

function selectMapTile(px,py,movePlayer=false) {
  const tile=screenToTile(px,py);
  if(tile.x<0||tile.x>=mapSize||tile.y<0||tile.y>=mapSize) return false;
  if(!pointInPolygon(tile.x,tile.y,islandVertices)) {
    toast("Denizin üzerinde işlem yapılamaz.");
    return false;
  }
  selected=tile;
  ensureAudio();
  if(!plotIsUnlocked(tile.x,tile.y)) {
    const id=parcelFor(tile.x,tile.y);
    toast(`🔒 Kilitli arazi · ${parcelCost(id).toLocaleString("tr-TR")} TL`);
  }
  if(movePlayer) player.target={x:tile.x+.5,y:tile.y+.5};
  return true;
}

const mapPointers=new Map();
let pinchGesture=null;
let mousePanGesture=null;

function pointerDistance() {
  const points=[...mapPointers.values()];
  if(points.length<2) return 0;
  return Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y);
}

function pointerCentroid() {
  const points=[...mapPointers.values()];
  if(!points.length) return null;
  return {
    x:points.reduce((sum,point)=>sum+point.x,0)/points.length,
    y:points.reduce((sum,point)=>sum+point.y,0)/points.length
  };
}

function clampCamera() {
  camera.x=Math.max(-W*1.5,Math.min(W*1.5,camera.x));
  camera.y=Math.max(-H*1.5,Math.min(H*1.5,camera.y));
}

canvas.addEventListener("pointerdown",e=>{
  if(e.pointerType==="mouse"&&(e.button===1||e.button===2||e.shiftKey)) {
    mousePanGesture={x:e.clientX,y:e.clientY,cameraX:camera.x,cameraY:camera.y};
    try { canvas.setPointerCapture(e.pointerId); } catch(error) {}
    e.preventDefault();
    return;
  }

  if(e.pointerType==="touch") {
    mapPointers.set(e.pointerId,{
      x:e.clientX,
      y:e.clientY,
      startX:e.clientX,
      startY:e.clientY,
      tapEligible:true
    });

    if(mapPointers.size===2) {
      for(const pointer of mapPointers.values()) pointer.tapEligible=false;
      const centroid=pointerCentroid();
      pinchGesture={
        distance:pointerDistance(),
        zoom:mapZoom,
        cameraX:camera.x,
        cameraY:camera.y,
        centroidX:centroid.x,
        centroidY:centroid.y,
        worldX:(centroid.x-W/2-camera.x)/mapZoom,
        worldY:(centroid.y-H*.42-camera.y)/mapZoom
      };
    }
  }

  if(e.pointerType==="touch"&&mapPointers.size>1) return;

  selectMapTile(e.clientX,e.clientY,e.pointerType==="mouse");
});

canvas.addEventListener("pointermove",e=>{
  if(e.pointerType==="mouse"&&mousePanGesture) {
    camera.x=mousePanGesture.cameraX+(e.clientX-mousePanGesture.x);
    camera.y=mousePanGesture.cameraY+(e.clientY-mousePanGesture.y);
    clampCamera();
    e.preventDefault();
  }

  if(e.pointerType==="touch"&&mapPointers.has(e.pointerId)) {
    const pointer=mapPointers.get(e.pointerId);
    pointer.x=e.clientX;
    pointer.y=e.clientY;
    if(Math.hypot(e.clientX-pointer.startX,e.clientY-pointer.startY)>12) pointer.tapEligible=false;

    if(mapPointers.size===2&&pinchGesture) {
      e.preventDefault();
      const distance=pointerDistance();
      if(pinchGesture.distance>0) {
        mapZoom=Math.max(.65,Math.min(2.5,pinchGesture.zoom*(distance/pinchGesture.distance)));
        const centroid=pointerCentroid();
        camera.x=centroid.x-W/2-mapZoom*pinchGesture.worldX;
        camera.y=centroid.y-H*.42-mapZoom*pinchGesture.worldY;
        clampCamera();
      }
    }
  }
});

function endMapPointer(e) {
  if(e.pointerType==="mouse") mousePanGesture=null;
  const pointer=mapPointers.get(e.pointerId);
  if(e.type==="pointerup"&&pointer?.tapEligible&&mapPointers.size===1) {
    selectMapTile(e.clientX,e.clientY,true);
  }
  mapPointers.delete(e.pointerId);
  if(mapPointers.size<2) pinchGesture=null;
}

canvas.addEventListener("pointerup",endMapPointer);
canvas.addEventListener("pointercancel",endMapPointer);
canvas.addEventListener("contextmenu",e=>e.preventDefault());

canvas.addEventListener("wheel",e=>{
  e.preventDefault();
  const factor=e.deltaY<0?1.08:.92;
  const nextZoom=Math.max(.65,Math.min(2.5,mapZoom*factor));
  const worldX=(e.clientX-W/2-camera.x)/mapZoom;
  const worldY=(e.clientY-H*.42-camera.y)/mapZoom;
  mapZoom=nextZoom;
  camera.x=e.clientX-W/2-mapZoom*worldX;
  camera.y=e.clientY-H*.42-mapZoom*worldY;
  clampCamera();
},{passive:false});

addEventListener("keydown",e=>{
  if(e.key==="Tab"&&document.getElementById("menuOverlay").classList.contains("open")) {
    const focusable=[...document.querySelectorAll("#menuOverlay button:not(:disabled)")];
    if(focusable.length) {
      const first=focusable[0],last=focusable[focusable.length-1];
      if(e.shiftKey&&document.activeElement===first) {last.focus();e.preventDefault();}
      else if(!e.shiftKey&&document.activeElement===last) {first.focus();e.preventDefault();}
    }
    return;
  }
  if(e.key==="Escape") {
    if(document.getElementById("menuOverlay").classList.contains("open")) closeMenu();
    else openMenu();
    e.preventDefault();
    return;
  }
  if(e.target instanceof HTMLElement&&["INPUT","SELECT","TEXTAREA"].includes(e.target.tagName)) return;
  if(!document.getElementById("menuOverlay").classList.contains("open")&&!e.repeat&&/^[1-9]$/.test(e.key)) {
    selectHotbarSlot(Number(e.key)-1);
    e.preventDefault();
    return;
  }
  if(e.target instanceof HTMLElement&&["BUTTON","INPUT","SELECT","TEXTAREA"].includes(e.target.tagName)) return;
  keys[e.key.toLowerCase()]=true;
  ensureAudio();

  if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(e.key))
    e.preventDefault();

  if((e.key===" " || e.key==="Enter")&&!e.repeat) action();
});

addEventListener("keyup",e=>{
  keys[e.key.toLowerCase()]=false;
});

function setPlayerFacing(dx,dy) {
  const screenX=dx-dy;
  const screenY=(dx+dy)*.5;
  const degrees=(Math.atan2(screenY,screenX)*180/Math.PI+360)%360;
  const directions=[
    ["east",0],
    ["southeast",45],
    ["south",90],
    ["southwest",135],
    ["west",180],
    ["northwest",225],
    ["north",270],
    ["northeast",315]
  ];
  let nearest=directions[0];
  for(const direction of directions) {
    const distance=Math.abs(((degrees-direction[1]+540)%360)-180);
    const nearestDistance=Math.abs(((degrees-nearest[1]+540)%360)-180);
    if(distance<nearestDistance) nearest=direction;
  }
  player.facing=nearest[0];
}

let lastMove=performance.now();
let lastAutosave=performance.now();

function move(now=performance.now()) {
  const dt=Math.min(.05,(now-lastMove)/1000);
  lastMove=now;
  if(paused) {
    player.moving=false;
    requestAnimationFrame(move);
    return;
  }
  let dx=0,dy=0;

  if(keys.a||keys.arrowleft) dx--;
  if(keys.d||keys.arrowright) dx++;
  if(keys.w||keys.arrowup) dy--;
  if(keys.s||keys.arrowdown) dy++;

  if(dx||dy) {
    player.target=null;
    pendingAnimalInteraction=null;
  }

  if(!dx&&!dy&&(joystick.x||joystick.y)) {
    dx=joystick.x+joystick.y;
    dy=joystick.y-joystick.x;
    player.target=null;
    pendingAnimalInteraction=null;
  }

  if(!dx&&!dy&&player.target) {
    dx=player.target.x-player.x;
    dy=player.target.y-player.y;
  }

  const length=Math.hypot(dx,dy);

  if(length) {
    setPlayerFacing(dx,dy);
    const speed=player.target&&length>.01?2.1:2.35;
    const step=length<.8?Math.min(length,speed*dt):speed*dt;
    const desiredX=Math.max(.15,Math.min(mapSize-.15,player.x+(dx/length)*step));
    const desiredY=Math.max(.15,Math.min(mapSize-.15,player.y+(dy/length)*step));
    let nextX=player.x;
    let nextY=player.y;

    if(canOccupy(desiredX,player.y)) nextX=desiredX;
    if(canOccupy(nextX,desiredY)) nextY=desiredY;
    const moved=Math.hypot(nextX-player.x,nextY-player.y)>.0001;

    if(moved) {
      player.x=nextX;
      player.y=nextY;
      player.moving=true;
      player.stepPhase+=speed*dt*7;

      if(now-lastStepTime>330) {
        playFootstep(.8);
        lastStepTime=now;
      }

      const tile=worldPositionToTile(player.x,player.y);
      if(tile.x>=0&&tile.x<mapSize&&tile.y>=0&&tile.y<mapSize) selected=tile;

      if(player.target&&Math.hypot(player.target.x-player.x,player.target.y-player.y)<.12) player.target=null;

      if(pendingAnimalInteraction) {
        const animal=animals.find(item=>item.id===pendingAnimalInteraction);
        if(!animal) pendingAnimalInteraction=null;
        else if(Math.hypot(player.x-animal.x,player.y-animal.y)<=1.15) {
          pendingAnimalInteraction=null;
          player.target=null;
          interactAnimal(animal);
        }
      }
    }
    else {
      player.moving=false;
      if(player.target) {
        player.target=null;
        if(pendingAnimalInteraction) {
          pendingAnimalInteraction=null;
          toast("Yol kapalı. Hayvana başka yönden yaklaş.");
        }
      }
    }
  }
  else {
    player.moving=false;
  }

  if(now-lastAutosave>5000) {
    saveGame();
    lastAutosave=now;
  }
  requestAnimationFrame(move);
}

// Dokunmatik joystick
const stick=document.getElementById("stick");
const knob=document.getElementById("knob");
let active=false;

stick.addEventListener("pointerdown",e=>{
  active=true;
  stick.setPointerCapture(e.pointerId);
  joy(e);
});

stick.addEventListener("pointermove",e=>{
  if(active) joy(e);
});

stick.addEventListener("pointerup",resetJoy);
stick.addEventListener("pointercancel",resetJoy);

function joy(e) {
  const r=stick.getBoundingClientRect();
  let dx=e.clientX-(r.left+r.width/2);
  let dy=e.clientY-(r.top+r.height/2);
  const length=Math.hypot(dx,dy);
  const max=34;

  if(length>max) {
    dx=dx/length*max;
    dy=dy/length*max;
  }

  joystick={x:dx/max,y:dy/max};
  knob.style.transform=`translate(${dx}px,${dy}px)`;
}

function resetJoy() {
  active=false;
  joystick={x:0,y:0};
  knob.style.transform="translate(0,0)";
}

const hadSavedGame=loadGame();
if(!hadSavedGame) {
  makeDailyQuests();
  activeOrder=newMarketOrder();
}
else if(!quests.length) {
  makeDailyQuests();
}
window.addEventListener("beforeunload",saveGame);
updateUI();
saveGame();
if(!tutorialSeen) openMenu("tutorial");
draw();
move();
