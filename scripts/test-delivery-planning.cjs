const esbuild = require("esbuild"),
  fs = require("fs"),
  path = require("path");
const { chromium } = require("../dist/livraison-tools/node_modules/playwright-core");
const root = process.argv[2] ?? "C:/IBXpressMobile";
const entry = `
import React from 'react';
import {createRoot} from "react-dom/client";
import MissionCodeField from "./src/components/driver/MissionCodeField";
function Code(){const [value,set]=React.useState("");return <MissionCodeField value={value} onChange={set}/> }
import Hours from "./src/app/driver/disponibilites";
import {Network} from "./src/components/driver/Network";
import {Runs} from "./src/components/driver/Runs";
const root=createRoot(document.getElementById("root"));
window.display=(i)=>root.render(<div style={{height:"100vh",display:"flex",flexDirection:"column"}}>{i===0?<Hours/>:i===1?<Network seller/>:i===2?<Runs/>:<Code/>}</div>);
display(0);
`;
const mock = `
export const MissionMap=()=>null,useMissionMap=()=>({}),setStringAsync=async()=>{},useDriverSpace=()=>({refreshCoverage:async()=>{},setAvailability:async v=>{window.available=v;return {ok:true}}}),getAccessToken=async()=>"test",useRouter=()=>({}),useDeliveryCatalog=()=>({}),describeApiError=String,Art=()=>null;
export const apiGet=async path=>path.includes("hours")?{enabled:true,hours:null}:path.includes("runs")?{runs:[{id:"d",stops:[{city:"Lomé"},{city:"Aného"}],minutes:40,km:15,from:"Lomé",amount:3000,currency:"XOF",kg:2,expires:"2030-01-01"}]}:{people:[{name:"Profil de test",label:"Disponible",available:true,cities:["Lomé"],vehicles:["Moto"],level:3,total:12,success:92,room:2}]};
export const apiPost=async(path,body)=>{window.saved=body};
`;
(async () => {
  const built = await esbuild.build({
    absWorkingDir: root,
    stdin: { contents: entry, loader: "tsx", resolveDir: root },
    alias: { "react-native": "react-native-web" },
    jsx: "automatic",
    bundle: true,
    write: false,
    define: { "process.env.NODE_ENV": '"production"', __DEV__: "false" },
    loader: { ".webp": "dataurl" },
    plugins: [
      {
        name: "mocks",
        setup(b) {
          b.onResolve(
            {
              filter:
                /(^expo-|^react-native-(svg|safe)|\/api\/|\/auth\/|\/tracking$|\/useAppActive$|\/Icon$|\/ui$|\/useDriverSpace$|\/useDeliveryCatalog$|\/deliveryArt$|\/delivery\/MissionMap$|\/delivery\/useMissionMap$|\/MissionAcceptModal$)/,
            },
            (a) => ({ path: "mock", namespace: "mock" }),
          );
          b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
            contents: mock,
            loader: "tsx",
            resolveDir: root,
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const p = await browser.newPage({ viewport: { width: 370, height: 745 } });
    p.on("pageerror", (e) => console.log(e.stack));
    await p.setContent('<body style="margin:0"><div id="root"></div></body>');
    await p.addScriptTag({ content: built.outputFiles[0].text });
    await p.waitForTimeout(550);
    const assert = require("node:assert/strict");

    await p.getByRole("switch", { name: "Disponible" }).click({ timeout: 2500 });
    assert.equal(await p.evaluate(() => window.available), false);
    await p.getByText("Préférences de livraison", { exact: true }).click({ timeout: 2500 });
    await p.getByText("8 h", { exact: true }).click({ timeout: 2500 });
    await p.getByText("Enregistrer mes disponibilités").click({ timeout: 2500 });
    assert.equal(await p.evaluate(() => window.saved.duration), 8);
    await p.getByText("Mes horaires de travail", { exact: true }).click({ timeout: 2500 });
    await p.getByRole("switch").nth(1).click({ timeout: 2500 });
    for (let i = 0; i < 3; i++) {
      if (i) await p.evaluate((i) => window.display(i), i);
      await p.waitForTimeout(500);
      assert.ok(
        (await p.locator("body").innerText()).includes(["Lun", "Profil de test", "Nouvelle tournée"][i]),
      );
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 370));
      await p.screenshot({ path: "dist/plan" + i + ".png" });
    }
    await p.evaluate(() => window.display(3));
    const input = p.getByLabel("Code à six chiffres");
    await input.fill("12 34-56");
    assert.equal(await input.inputValue(), "123456");
    assert.equal(await p.locator("input").count(), 1);
    await p.screenshot({ path: "dist/mission-code.png" });
    console.log("OK saisie et collage d'un code à six chiffres");
    console.log("OK affichage mobile simulé, planning 8 h, annuaire et proposition");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
