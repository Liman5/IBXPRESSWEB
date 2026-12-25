import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import sharp from 'sharp'
import {createClient} from '@supabase/supabase-js'
import {assetPath,defaults,signature,fromZone,zoneInput,inWindow,overlaps,mediaIds,duration,pointInTime,layer,sounds,soundFile} from '../../app/lib/appearance/score'
import {parse,pack,unpack} from '../../app/lib/appearance/validation'
import {faults,scoreError} from '../../app/lib/appearance/checks'
import {preset,templates,type Kind} from '../../app/lib/appearance/model'
import {campaignsTool} from '../../app/lib/ibx-ai/tools/campaigns'
import {audioUpload} from '../../app/lib/appearance/audio'
test("IBXpress · deux couleurs et un support unique",async()=>{
 assert.match(signature,/fill="#F97316">IBX<\/tspan><tspan fill="#000000">press/)
 assert.match(signature,/rect .*fill="#ffffff"/)
 assert.equal((await sharp(Buffer.from(signature)).metadata()).width,248)
})
for(const kind of Object.keys(templates) as Kind[])for(const t of Object.keys(templates[kind]))test("Composition complète • "+kind+"/"+t,async()=>{
 const d=preset(kind,t),studio=defaults(d)
 const input={...d,studio}
 const row=unpack({...pack(parse(input),randomUUID()),id:randomUUID(),revision:1})
 assert.deepEqual(row.studio,studio)
 const metadata=await sharp("public"+assetPath(kind,t)).metadata()
 if(kind==="festive")assert.ok(metadata.hasAlpha)
 else assert.ok(studio.layers.some(l=>l.kind==="logo"))
 if(kind==="popup")assert.deepEqual(studio.scenes.map(f=>f.role),["intro","gate","product","deal","select","done"])
 assert.equal(scoreError(studio),"")
})
test("décompte sur dix secondes, apparition et validation stricte",()=>{
 const d={...preset("launch"),duration:10000},studio=defaults(d)
 assert.equal(duration(studio),10000)
 assert.equal(pointInTime(9900,studio).percent,99)
 assert.equal(parse({...d,studio}).duration,10000)
 const id=randomUUID();studio.layers.push(layer("image","portrait",{src:id}))
 assert.deepEqual(mediaIds(studio),[id])
 for(const l of [{x:-1},{angle:400},{src:"javascript:alert(1)"},{kind:"script"},{style:{face:'url(data:)'}},{start:99,end:3},{onClick:"hack"}]){
 const corrupt=structuredClone(studio);Object.assign(corrupt.layers[0],l);assert.throws(()=>parse({...d,studio:corrupt}))}
 assert.throws(()=>parse({...d,studio:{...studio,scenes:[]}}))
})
test("les paramètres invalides ont chacun une cible",()=>{
 const d={...preset("popup"),title:"",max:22,min:33,discount:101,mode:"manual" as const}
 const fields=faults(d,[],true).map(x=>x.field)
 for(const key of ["title","max","discount","ids","ends"])assert.ok(fields.includes(key))
})
test("horloge commerciale, changement d'heure et priorités",()=>{
 const a=preset("widget")
 const s=defaults(a);s.zone="Europe/Paris";s.repeat="weekly";s.window=45
 const starts=fromZone("2027-03-21T18:00",s.zone),b={...a,starts,studio:s,published:true,enabled:true}
 assert.equal(zoneInput(starts,s.zone),"2027-03-21T18:00")
 assert.ok(inWindow(b,Date.parse("2027-03-28T16:05Z")))
 assert.equal(inWindow(b,Date.parse("2027-03-28T16:45Z")),false)
 assert.equal(inWindow({...b,starts:"!"},0),false)
 assert.ok(overlaps(b,{...b,studio:{...s,repeat:"daily"}}))
 assert.equal(overlaps(b,{...b,priority:77}),false)
 assert.equal(overlaps(b,{...b,slot:"after"}),false)
})
test("les effets MP3 et WAV sont décodables et les faux MP3 refusés",async()=>{
 for(const k of Object.keys(sounds)){
 const path=soundFile(k), format=path.endsWith(".wav")?"audio/wav":"audio/mpeg";
 const file=new File([readFileSync("public"+path)],path.split("/").at(-1)!,{type:format})
 const checked=await audioUpload(file);assert.equal(checked.mime,format);assert.ok(checked.data.length>200)}
 await assert.rejects(audioUpload(new File(["<script>".repeat(200)],"bot.mp3",{type:"audio/mpeg"})))
})
test("IBX AI · brouillons multi-dates autorisés, offres du catalogue uniquement, aucune écriture",async()=>{
 const id=randomUUID();let enabled=false,seen=0
 const supabase=createClient("https://example.invalid","mock",{global:{fetch:async(url,opts)=>{
 assert.equal(opts?.method,"GET")
 const table=new URL(String(url)).pathname.split("/").at(-1)
 seen++
 return Response.json(table==="admins"?{level:enabled?"owner":"support",permissions:[]}:table==="ibx_campaigns"?[]:[{id,name:"Chargeur",category:"Électronique",price:12500,original:15000,public_stock:5,image:"https://example.invalid/image"}])
 }}})
 const ctx={supabase,userId:randomUUID(),canManageCampaigns:true} as any
 const input={kind:"popup",template:"gift",category:"électronique",max:15000,limit:10,dates:["2027-04-10T18:00","2027-04-17T18:00"],scene_count:7,music:true,fixed:true}
 await assert.rejects(campaignsTool.run(ctx,input));assert.equal(seen,1);enabled=true
 const r=await campaignsTool.run(ctx,input);const proposals=r.payload?.campaignProposals as any[]
 assert.equal(proposals.length,2);assert.match(r.text,/12500 FCFA/)
 for(const d of proposals){assert.equal(d.studio.scenes.length,7);assert.equal(d.enabled,false);assert.equal(d.published,false);assert.deepEqual(d.ids,[id]);assert.equal(d.studio.music.src,"velours")}
})

import {logoSvg,sceneLogo,officialLogo} from "../../app/lib/appearance/score"
test("Logo restaurable, texte échappé, fond et suppression propres à chaque campagne",()=>{
 for (const kind of Object.keys(templates) as Kind[]) {
  const d=preset(kind), studio=defaults(d)
  const mark=layer("logo","m",{text:"IBX<&Été",logo:{...officialLogo.logo,mode:"text",alpha:0}})
  studio.layers=[mark]
  const stored=unpack({...pack(parse({...d,studio}),randomUUID()),id:randomUUID(),revision:1})
  assert.match(logoSvg(stored.studio!.layers[0]), /&lt;&amp;Été/)
  assert.doesNotMatch(logoSvg(mark),/<rect/)
  assert.equal(logoSvg({...mark,logo:undefined}),signature)
  mark.hidden=true
  assert.equal(sceneLogo(studio,studio.scenes[0]),undefined)
  mark.logo!.outline='url(test)'
  assert.throws(()=>parse({...d,studio}))
  studio.layers=[]
  assert.deepEqual(parse({...d,studio}).studio?.layers,[])
 }
})


test("lecture popup : révélation progressive, sons distincts et conservation exacte du brouillon", async()=>{
 const {playbackScore,score,soundFile}=await import("../../app/lib/appearance/score");
 const d=preset("popup","gift");
 const saved=score(d);
 const runtime=playbackScore(d,5);
 const products=runtime.scenes.filter(x=>x.role==="product");
 assert.deepEqual(products.map(x=>x.rank),[0,1,2,3]);
 assert.ok(products.every(x=>x.ms>=1800&&x.cue.src==="gift-product"));
 assert.equal(runtime.scenes.find(x=>x.role==="gate")?.cue.src,"gift-open");
 assert.equal(runtime.scenes.find(x=>x.role==="select")?.cue.src,"gift-all");
 assert.deepEqual(score(d),saved);
 for(const [template,sound] of [["wheel","wheel"],["scratch","scratch"],["carousel","carousel"]]){
   const plan=playbackScore(preset("popup",template),2);
   assert.equal(plan.scenes.find(x=>x.role==="gate")?.cue.src,sound);
   assert.match(soundFile(sound),/\.wav$/);
 }
 const custom={...d,studio:{...saved,scenes:saved.scenes.map(f=>f.role==="product"?{...f,cue:{...f.cue,src:""}}:f)}};
 assert.equal(playbackScore(custom,3).scenes.filter(x=>x.role==="product").length,1);
 assert.equal(playbackScore(custom,3).scenes.find(x=>x.role==="product")?.cue.src,"");
 const launch=preset("launch");
 assert.deepEqual(playbackScore(launch,5),score(launch));
});
