import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { finishes, lettering, typography, type Finish } from "../../app/lib/appearance/art";
import { preset, templates, type Kind } from "../../app/lib/appearance/model";
import { parse, pack, unpack } from "../../app/lib/appearance/validation";

test("les dix styles sont validés, persistés, relus et rendus par les quatre familles", async () => {
  assert.equal(Object.keys(finishes).length,10);
  const id=randomUUID(), actor=randomUUID(), renders=new Set<string>();
  for(const finish of Object.keys(finishes) as Finish[]){
    for(const kind of Object.keys(templates) as Kind[]){
      const d={...preset(kind),finish,title:"Le grand rendez-vous",typeSize:115};
      assert.equal(parse(d).finish,finish);
      assert.equal(unpack({...pack(d,actor),id,revision:1}).finish,finish);
    }
    const svg=lettering({title:"LE GRAND RENDEZ-VOUS",finish,typeSize:115});
    const image=await sharp(Buffer.from(svg.xml)).png().toBuffer();
    renders.add(createHash("sha256").update(image).digest("hex"));
    assert.ok(svg.height>0 && svg.ratio>0);
  }
  assert.equal(renders.size,10);
  assert.equal(new Set((["editorial","impact","outline","digital"] as const).map(f=>{
    const {family,weight,italic,spacing,layers}=typography[f];
    return JSON.stringify({family,weight,italic,spacing,layers});
  })).size,4);
});
test("polices génériques, contours & textes longs : sans contenu actif ni mesure non numérique",()=>{
  for(const finish of Object.keys(finishes) as Finish[]){
    const svg=lettering({title:"ÉDITION PRESTIGE & ÉLÉGANCE — LA GRANDE OFFRE À DÉCOUVRIR",finish,typeSize:115}).xml;
    assert.doesNotMatch(svg,/NaN|Infinity|<script>/);
    assert.match(svg,/font-family="(?:serif|sans-serif|monospace)"/);
    assert.doesNotMatch(lettering({title:"<script>&",finish,typeSize:100}).xml,/<script>/i);
  }
  assert.throws(()=>parse({...preset("launch"),finish:"constructor"}));
  assert.match(lettering({title:"Texte",finish:"invalid" as Finish,typeSize:Infinity}).xml,/font-size="[0-9.]+"/);
});
