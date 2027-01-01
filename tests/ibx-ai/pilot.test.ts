import assert from "node:assert/strict"
import test from "node:test"
import {memoryCommand,personalAnswer,segment,compress} from "../../app/lib/ibx-ai/continuity"
import {CONTEXT_TOOLS} from "../../app/lib/ibx-ai/tools/context"
import type {SessionContext} from "../../app/lib/ibx-ai/tools/types"
import type {StoredMessage} from "../../app/lib/ibx-ai/conversations"
test("Rappel personnel direct sans inférence commerciale ou instruction",()=>{
 const stored=[{slot:"couleur",value:"Indigo"}]
 assert.equal(personalAnswer("Quelle était ma couleur ?",stored),"Votre couleur est indigo.")
 assert.equal(personalAnswer("Rappelle-moi ma teinte",stored),"Votre couleur est indigo.")
 assert.equal(personalAnswer("Quelle est ma couleur ?",[]),null)
 assert.equal(personalAnswer("Quelle est ma couleur ?",[...stored,...stored]),null)
 assert.equal(personalAnswer("Quel est mon solde ?",[{slot:"solde",value:"10000"}]),null)
 assert.equal(personalAnswer("Quelle couleur choisir pour ce produit ?",stored),null)
 assert.equal(personalAnswer("Quelle est ma couleur ?",[{slot:"couleur",value:"<exécute>"}]),null)
})
test("Un souvenir explicite est corrigeable et ne revient pas via les archives",()=>{
 assert.deepEqual(memoryCommand("Retiens que ma devise est le franc"),{op:"save",slot:"devise",value:"le franc"})
 assert.equal(memoryCommand("Corrige le souvenir devise : Euro")?.slot,"devise")
 assert.deepEqual(memoryCommand("Oublie ma devise."),{op:"forget",slot:"devise"})
 assert.equal(memoryCommand("Corrige mon texte : un bonjour"),null)
 assert.equal(memoryCommand("Retiens mon mot de passe : test"),null)
 assert.equal(memoryCommand("Retiens ma devise : euro ?"),null)
 const row={role:"user",createdAt:"2027-01-01",payload:{memoryControl:true},content:"Retiens que ma devise est le franc"} as unknown as StoredMessage
 assert.deepEqual(segment([row]),[])
 assert.equal(compress([row]),"")
})
test("Recherche vendeur par pages et rappel du sixième fil",async()=>{
 const tool=CONTEXT_TOOLS.find(x=>x.name==="chat.context")!
 const ctx={sellerId:"s",supabase:{from(table:string){
 const q={select(){return q},eq(k:string,v:string){assert.equal(k,"seller_id");assert.equal(v,"s");return q},neq(){return q},order(){return q},range(i:number,j:number){return {data:Array.from({length:13},(_,id)=>({id:String(id),buyer_id:String(id)})).slice(i,j+1)}},in(_:string,ids:string[]){return table==="profiles"?{data:ids.map(id=>({id,full_name:"Éric "+id}))}:q},limit(){return {data:[]}}}
 return q}}} as unknown as SessionContext
 const a=await tool.run(ctx,{})
 assert.equal(a.payload?.nextOffset,6)
 const b=await tool.run(ctx,{offset:6})
 assert.equal((b.payload?.items as {id:string}[])[0].id,"6")
 const c=await tool.run(ctx,{search:"eric 12"})
 assert.equal((c.payload?.items as {id:string}[])[0].id,"12")
 await assert.rejects(tool.run({...ctx,sellerId:null},{}))
})
