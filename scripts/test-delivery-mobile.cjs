const esbuild = require("esbuild"),
  fs = require("fs"),
  path = require("path");
const { chromium } = require("../dist/livraison-tools/node_modules/playwright-core");
const root = process.argv[2] ?? "C:/IBXpressMobile";
const entry = `
import React from 'react';
import {createRoot} from "react-dom/client";
import {DriverProvider,useDriverSpace} from "./src/features/driver/useDriverSpace";
import Driver from "./src/components/DriverSpace";
window.calls=[];window.channels=0;window.gps=[];window.now=1000000;Date.now=()=>window.now;
const real=window.setInterval;window.setInterval=(fn,ms)=>{if(ms===180000){window.timer=fn;return 111}return real(fn,ms)};
function Hub(){
 const api=useDriverSpace();window.api=api;
 const [tabs,show]=React.useState(["Accueil"]);window.switchTab=x=>show(old=>[...old.filter(v=>v!==x),x]);
 return tabs.map((name,i)=><div key={name} style={{height:"100vh",display:i===tabs.length-1?"flex":"none",flexDirection:"column"}}><Driver section={name}/></div>)
}
createRoot(document.getElementById("root")).render(<DriverProvider owner="u"><Hub/></DriverProvider>);
`;
const mock = `
export let declareDriverLocation,releaseMission,postDeliveryCode,postDriverProgress,postPickupCode,respondToMission,uploadDriverProof; export const useAuth=()=>({profile:{id:"u"}});
export const getSupabaseClient=()=>({channel(){window.channels++;return{on(a,b,cb){window.emit=(kind,revision)=>cb({new:{mission_id:"b",user_id:"u",kind,revision}});return this},subscribe(fn){window.statusEvent=fn;fn("SUBSCRIBED");return this}}},removeChannel(){window.channels--}});
export const useAppActive=()=>true,useIsFocused=()=>true,useSafeAreaInsets=()=>({}),useLocalSearchParams=()=>({}),useRouter=()=>({push:x=>window.destination=x,navigate:x=>window.destination=x}),getAccessToken=async()=>"123";
export const track=async (a,ids)=>window.gps.push(ids),finishTracking=async()=>{},readyPosition=()=>{throw Error("GPS refusé")},hasServicesEnabledAsync=async()=>false;
export const fetchDriverProfile=async()=>{window.calls.push("profile");return {driver:{userId:"u",fullName:"Ama Koffi",status:"approved",level:4,isAvailable:true,city:"Lomé"},avatar:"data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=",vehicles:[],missingDocuments:[],activity:{success:100,total:12,earnings:[]}}};
export const fetchDriverEarnings=async()=>{window.calls.push("earn");return {wallet:{available:14400,currency:"XOF"},summary:{pending:0,currency:"XOF"},payouts:[]}};
const view=id=>({mission:{id,status:id==="a"?"driver_accepted":"waiting_for_driver",pickup:{city:"Lomé"},dropoff:{city:"Aného"},pricing:{currency:"XOF"}},risk:{level:"low"},payoutAmount:2700});
export const patchDriverProfile=async v=>window.calls.push("patch"),fetchDriverMissions=async id=>{window.calls.push(id||"list");return {active:id?[]:[view("a")],available:id?[view(id)]:[],history:[],isAvailable:true}};
export const apiGet=async()=>{window.calls.push("runs");return {runs:[]}},apiPost=async()=>({});export const MissionMap=()=>null,useMissionMap=()=>({});export const describeApiError=String,ui={row:{flexDirection:"row",gap:6},panel:{padding:10},title:{fontWeight:"bold"}},SvgXml=({xml,width,height})=><div style={{width,height}} dangerouslySetInnerHTML={{__html:xml}}/>;
export const Card=()=>null,Button=()=>null,Notice=()=>null,Loading=()=>null,Alert=()=>null,PrimaryButton=()=>null,Body=()=>null,Row=()=>null,Network=()=>null,Zones=()=>null,CardTitle=()=>null;
export default ()=>null;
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
                /(^expo-|^react-native-(svg|safe)|\/api\/|\/auth\/|\/tracking$|\/useAppActive$|\/Icon$|\/ui$|\/Network$|\/MissionAcceptModal$|\/delivery\/MissionMap$|\/delivery\/useMissionMap$)/,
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
    const stats = () => p.evaluate(() => [window.calls, window.channels, window.gps]);
    console.log("open", await stats());
    await p.screenshot({ path: "dist/home.png" });
    for(const [label,path] of [["Mes zones","/driver/zones"],["Partenaires","/driver/partenaires"],["Performances","/driver/performances"]]){
 await p.getByText(label,{exact:true}).first().click({timeout:3000});
 assert.equal(await p.evaluate(()=>window.destination),path)
 }
 await p.getByText(/Continuer la mission/i).first().click({timeout:3000});
 assert.equal(await p.evaluate(()=>window.destination.params.missionId),"a");
 console.log("OK 4 destinations GPS désactivé");
 const change = async (name) =>
      p.evaluate(async (name) => {
        const start = performance.now();
        window.switchTab(name);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return Math.round(performance.now() - start);
      }, name);
    for (const name of ["Missions", "Gains", "Profil", "Accueil", "Missions"]) {
      console.log(name, await change(name));
      await p.screenshot({ path: "dist/" + name + ".png" });
    }
    await p.evaluate(() => {
      for (let i = 1; i <= 600; i++) {
        window.now += 1000;
        if (i % 180 === 0) window.timer();
      }
    });
    assert.deepEqual(await stats(), [["profile", "list", "earn"], 1, [["a"]]]);
    console.log("after nav and 600s", await stats());
    await p.evaluate(() => {
      emit("offer", 1);
      emit("offer", 1);
    });
    await p.waitForTimeout(100);
    assert.equal(await p.evaluate(() => api.state.missions.available.length), 1);
    console.log("offer", await stats(), await p.evaluate(() => api.state.missions.available.length));
    await p.evaluate(() => {
      emit("remove", 2);
      emit("offer", 1);
    });
    await p.waitForTimeout(80);
    assert.equal(await p.evaluate(() => api.state.missions.available.length), 0);
    assert.deepEqual((await stats())[0], ["profile", "list", "earn", "b"]);
    console.log("removed", await stats(), await p.evaluate(() => api.state.missions.available.length));
    await p.evaluate(async () => {
      await api.setAvailability(false);
      await api.setAvailability(true);
      statusEvent("CHANNEL_ERROR");
      statusEvent("SUBSCRIBED");
    });
    await p.waitForTimeout(100);
    console.log("pause + resume + reconnect", await stats());
    await change("Accueil");
    await p.getByText("Wallet IBX", { exact: true }).last().click({ timeout: 1500 });
    assert.deepEqual(await p.evaluate(() => destination), {
      pathname: "/wallet",
      params: { wallet: "courier" },
    });
    console.log("wallet ok");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
