// Lecture seule. Aucun envoi vers la médiathèque publique.
import {archived,readArchive} from "../app/lib/appearance/archive.ts";
import {compress} from "../app/lib/appearance/media.ts";
import assert from "node:assert/strict";
assert.equal(archived.length,49);
let size=0;
for(let n=0;n<archived.length;n+=3)await Promise.all(archived.slice(n,n+3).map(async row=>{
 const f=await readArchive(row.id);
 const out=await compress(f);
 assert.ok(out.data.length&&out.width&&out.height);
 size+=f.size;
 console.log(row.label,f.size,out.width,out.height);
}));
console.log("OK • 49 empreintes et réencodages WebP",size,"octets");
