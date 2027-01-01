import {test} from "node:test"
import assert from "node:assert/strict"
import {MARKETPLACE_TOOLS} from "../../app/lib/ibx-ai/tools/marketplace"
import {contactChoice, safeText, segment, compress, expand} from "../../app/lib/ibx-ai/continuity"
import type {StoredMessage} from "../../app/lib/ibx-ai/conversations"
import type {SessionContext} from "../../app/lib/ibx-ai/tools/types"

test("La comparaison écarte les produits hors catalogue avant de lire les notes",async()=>{
 const accessed:string[]=[]
 const ctx={supabase:{from(table:string){
   const b={select(){return b},eq(){return b},in(_:string,ids:string[]){
    if(table==="products")accessed.push(...ids)
    return Object.assign(b,{data:table==="public_products"?ids.filter(x=>x!=="private").map(id=>({id,name:id,price:200,stock:3})):[]})
   }}
   return b
 }}} as unknown as SessionContext
 const tool=MARKETPLACE_TOOLS.find(t=>t.name==="products.compare")!
 const result=await tool.run(ctx,{product_ids:["a","private","b"]})
 assert.deepEqual(accessed,["a","b"])
 assert.equal((result.payload?.items as unknown[]).length,2)
 assert(!result.text.includes("private"))
})
test("Les tours temporaires restent en dehors du résumé et des archives",()=>{
 const m={role:"user",content:"Important pour mon projet",createdAt:new Date().toISOString(),payload:{temporary:true}} as unknown as StoredMessage
 assert.equal(compress([m]),"")
 assert.deepEqual(segment([m]),[])
 assert(!safeText("code de paiement 76543").includes("76543"))
 assert(expand("mes colis asiatiques").includes("chine"))
})
test("Une carte de contact périmée ne sélectionne jamais le mauvais fil",()=>{
 const last={role:"assistant",payload:{kind:"conversations",items:[{id:"a"},{id:"b"}]}} as unknown as StoredMessage
 assert.equal(contactChoice([last],"Le deuxième",undefined)?.id,"b")
 assert.throws(()=>contactChoice([last],"",{kind:"contact",id:"c"}))
 assert.throws(()=>contactChoice([last,{...last,payload:null}],"",{kind:"contact",id:"a"}))
})
