import {packaging} from "./packaging";
import {adminSettings,singleUnits} from "@/db/schema";
import {inArray} from "drizzle-orm";
import type {Db} from "@/db/client";
import type {Tx} from "@/db/lock";
import {groupedUnits,type Suggestion} from "./dispatch-basis";

// Medidas exteriores publicadas (mm). Los pesos fiscales son referencias internas
// de reparto, no sustituyen los importes de la declaración de cada despacho.
type Box={via?:string;dims:[number,number,number];declared:number|null;url?:string};
export const boxes:Record<string,Box>={
  "inferno-x-caja":{"dims":[140,137,36],"declared":2300,"url":"https://invictatcg.co.uk/product/m2-box-inferno-x-japanese-no-shrink-shipped-1st-2nd/"},
  "heat-wave-arena-caja":{"dims":[140,137,36],"declared":2300,"url":"https://samuraiswordtokyojp.com/products/sv9abox"},
  "battle-partners-caja":{"dims":[140,137,36],"declared":2300,"url":"https://samuraiswordtokyo.com/products/sv9box"},
  "mega-symphonia-caja":{"dims":[140,137,36],"declared":2300,"url":"https://ichiba-japan.com/en-eu/products/booster-box-mega-symphonia-m1s-mega-pokemon-card-game"},
  "vstar-universe-caja":{"dims":[140,74,43],"declared":1200,"url":"https://invictatcg.co.uk/product/japanese-pokemon-vstar-universe-s12a-booster-box/"},
  "zh-30-zhounian-caja":{"dims":[140,140,30],"declared":2300,"url":"https://tcgcave.com/?a=2288&lang=eng"},
  "zh-taijing-shengju-caja":{"dims":[150,150,50],"declared":1200,"url":"https://grovetcg.pl/produkt/pokemon-tcg-terastal-gathering-booster-box-csv95c/"},
  "zh-baoshibao-vol5-caja":{"dims":[140,70,41],"declared":1200,"url":"https://www.thetrainercourt.com/products/gem-pack-vol-5-booster-boxsimplified-chinese"},
  "zh-151-ju-slim-caja":{"dims":[140,70,41],"declared":1200,"url":"https://www.thetrainercourt.com/collections/chinese-cards/products/collect-151-gathering-151c-slim"},
  "mega-dream-ex-caja":{"dims":[139,74,43],"declared":1200,"url":"https://www.sora-cardshop.com/product/TK-0001"},
  "terastal-festival-ex-caja":{"dims":[139,74,43],"declared":1200,"url":"https://www.sora-cardshop.com/fr/product/TK-0005"},
  "ninja-spinner-caja":{"dims":[140,137,36],"declared":2300,"url":"https://www.pokemoncenter-online.com/9900000007898.html"},
  "shiny-treasure-ex-caja":{"dims":[138,74,43],"declared":1200,"url":"https://invictatcg.co.uk/product/pokemon-shiny-treasure-ex-high-class-sv4a-japanese-booster-box/"},
  "30th-celebration-caja":{"dims":[139,137,36],"declared":2300,"url":"https://www.sora-cardshop.com/product/TK-0164"},
  "mega-brave-caja":{"dims":[140,137,36],"declared":2300,"url":"https://ichiba-japan.com/en-us/products/booster-box-mega-brave-m1l-mega-pokemon-card-game"},
  "ruler-of-the-black-flame-caja":{"dims":[140,137,36],"declared":2300,"url":"https://samuraiswordtokyo.com/products/sv3box"},
  "abyss-eye-caja":{"dims":[140,137,36],"declared":2300,"url":"https://ichiba-japan.com/en-global/products/booster-box-abyss-eye-m5-mega-pokemon-card-game"},
  "zh-151-jing-slim-caja":{"dims":[140,70,41],"declared":1200,"url":"https://www.thetrainercourt.com/products/collect-151-vol-3-surprise-slim-booster-box-simplified-chinese"},
  "zh-baoshibao-vol7-caja":{"dims":[140,70,41],"declared":1200,"url":"https://www.thetrainercourt.com/collections/pokemon-booster-boxes/products/gem-pack-vol-7-booster-box"},
  "zh-30th-espeon-umbreon-ex-coleccionista":{"dims":[340,290,50],"declared":4000,"url":"https://www.sumocardshop.com/product/pokemon-30th-celebration-umbreon-espeon-display-gift-box-simplified-chinese/"},
  "zh-baoshibao-vol6-caja":{"dims":[140,70,41],"declared":1200,"url":"https://www.thetrainercourt.com/collections/pokemon-booster-boxes/products/gem-pack-vol-6-booster-box"},
  "zh-xingcai-jingli-slim-caja":{"dims":[140,70,40],"declared":1200,"url":"https://lootcave.de/shop/pokemon-stellar-crystal-csv9c-slim-booster-box/"},
  "zh-gongzhu-rongguang-slim-caja":{"dims":[140,70,41],"declared":1200,"url":"https://www.thetrainercourt.com/products/chasing-glory-booster-box"},
  "zh-final-flame-dance-box":{"dims":[200,120,70],"declared":2300,"url":"https://invictatcg.co.uk/product/chinese-final-flame-dance-cs4-5-booster-box/"},
};

for (const [ids,dims,url,via] of packaging) {
  for (const id of ids) boxes[id]={dims,url,via,declared:null};
}

// El artículo interno del lote y la ficha pública de un single tienen IDs distintos.
// Las graduadas sin medidas propias toman un formato de referencia, nunca como medición real.
function slab():Box {
  return {dims:[135,80,7],declared:null,via:"Cápsula estándar de referencia. Revisá el espesor según gradeadora.",url:"https://folio.fyi/blog/pokemon-card-dimensions"};
}
export function boxForId(id:string):Box|undefined {
  if (boxes[id]) return boxes[id];
  if (id.startsWith("interno-brightness-of-hope-japanese-dragon-ball-")) return boxes["dragon-ball-fb11-ja"];
  if (id.startsWith("interno-") && /-(pcg|otra|rpa|psa|bgs|cgc|tag)-[0-9]/.test(id)) {
    return slab();
  }
}
export const libraryKey=(id:string)=>"box_dimensions:"+id;

export async function loadBoxes(db:Db|Tx,ids:string[]){
  const map=new Map<string,Box>();
  for(const id of ids){const box=boxForId(id);if(box) map.set(id,box);}
  const singles=ids.filter(id=>id.startsWith("single-"));
  if(singles.length){
    const cards=await db.select({id:singleUnits.productId,grade:singleUnits.grade}).from(singleUnits).where(inArray(singleUnits.productId,singles));
    for(const card of cards) if(card.grade) map.set(card.id,slab());
  }
  const rows=ids.length?await db.select().from(adminSettings).where(inArray(adminSettings.key,ids.map(libraryKey))):[];
  for(const r of rows){
    const id=r.key.slice(libraryKey("").length);
    map.set(id,{dims:JSON.parse(r.value),declared:map.get(id)?.declared??null});
  }
  return map;
}
export function suggestedBasis(rows:{productId:string;quantity:number}[],library:Map<string,Box>,taxes:boolean):Suggestion {
  const items=Array.from(groupedUnits(rows),([productId,units])=>{
    const entry=library.get(productId);
    return {productId,units,dims:entry?.dims??null,via:entry?.via,url:entry?.url,declared:taxes?entry?.declared??null:null};
  });
  const total=items.every(i=>i.declared)?items.reduce((n,i)=>n+i.units*i.declared!,0):null;
  return {items,total};
}
