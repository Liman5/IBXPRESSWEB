// Parcours isolé en React Native Web. Les dépendances natives et les services sont simulés.
const { chromium } = await import(
  process.env.IBX_PLAYWRIGHT ||
    "../dist/livraison-tools/node_modules/playwright-core/index.mjs"
);
import { build } from "esbuild";

import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { templates } from "../app/lib/appearance/model.ts";
const root = process.env.IBX_MOBILE || "C:/IBXpressMobile";
const adapters = {
  "expo-image": "export {Image} from 'react-native'",
  "expo-linear-gradient": "export {View as LinearGradient} from 'react-native'",
  "react-native-safe-area-context":
    "export const useSafeAreaInsets=()=>({top:20,bottom:16})",
  "expo-router":
    "export const useRouter=()=>({push:p=>window.navigationLog.push(p)})",
  "react-native-gesture-handler":
    "export {View as GestureHandlerRootView,View as GestureDetector} from 'react-native';export const Gesture={Pan(){return {runOnJS(){return this},onUpdate(){return this}}}}",
  "react-native-reanimated":
    "import {View} from 'react-native';export default {View};export const useSharedValue=v=>({value:v}),useAnimatedStyle=()=>({}),withTiming=v=>v,withRepeat=v=>v,withDelay=(d,v)=>v,cancelAnimation=()=>{},interpolate=()=>0,Easing={out:()=>{},linear:null,cubic:null},FadeIn={},SlideInDown={},ZoomIn={},FadeInUp={},FadeInLeft={}",
  "react-native-svg":
    "export const Path='path',Rect='rect',Circle='circle',Ellipse='ellipse';export default 'svg';export const SvgXml=({xml})=><img style={{width:'100%'}} src={'data:image/svg+xml;utf8,'+encodeURIComponent(xml)}/>",
  "../currency/DisplayCurrencyProvider":
    "export const useDisplayCurrency=()=>({format:n=>n+' FCFA'})",
  "../cart/CartProvider":
    "export const useCart=()=>({ready:true,items:[{productId:'p1',qty:2}],addCampaign:rows=>window.added.push(...rows)})",
  "../../api/client":
    "export const apiPost=async(url,data)=>{window.lines=data.lines;if(window.fail)throw Error();return {lines:data.lines}}",
};
const app = await build({
  absWorkingDir: root,
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `
import React from "react"
import {createRoot} from "react-dom/client"
import Popup from "./src/features/campaigns/popup"
import {preset} from "./src/features/campaigns/model"
const target=createRoot(document.body.appendChild(document.createElement("div")))
window.demo=t=>{
 window.navigationLog=[];window.lines=[];window.added=[];window.fail=false
 const c={...preset("popup",t),id:"c",revision:1,ends:new Date(Date.now()+90000).toISOString(),products:[1,2].map((i)=>({id:"p"+i,name:"Produit "+i,price:i*1000,original:i*2000,image:"/campaigns/tech.webp"}))}
 target.render(<Popup key={t} c={c} page="home" offset={0} level="eco" close={()=>window.closedPopup=true}/>)
}`,
  },
  define: { "process.env.NODE_ENV": '"production"', __DEV__: "false" },
  write: false,
  bundle: true,
  jsx: "automatic",
  alias: { "react-native": "react-native-web" },
  plugins: [
    {
      name: "adapters",
      setup(b) {
        b.onResolve({ filter: /.*/ }, (args) =>
          Object.hasOwn(adapters, args.path)
            ? { path: args.path, namespace: "a" }
            : null,
        );
        b.onLoad({ filter: /.*/, namespace: "a" }, (args) => ({
          resolveDir: root,
          contents: adapters[args.path],
          loader: "tsx",
        }));
      },
    },
  ],
});
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => console.log(e.message));
  await page.route("**/*", (r) =>
    r.request().url().includes("campaigns")
      ? r.fulfill({
          contentType: "image/webp",
          body: readFileSync("public/campaigns/tech.webp"),
        })
      : r.fulfill({
          contentType: "text/html",
          body: "<!DOCTYPE html><body></body>",
        }),
  );
  await page.goto("http://localhost/");
  await page.addScriptTag({ content: app.outputFiles[0].text });
  for (const k of Object.keys(templates.popup)) {
    await page.evaluate((key) => window.demo(key), k);
    if (["gift", "wheel", "scratch", "confetti"].includes(k))
      await page
        .getByText(
          k === "wheel"
            ? "Faire tourner"
            : k === "scratch"
              ? "Révéler sans gratter"
              : "Ouvrir le coffret",
        )
        .first()
        .click();
    await page.getByText("Produit 1", { exact: false }).first().waitFor();
    await page.getByText("Produit 2", { exact: false }).first().click();
    await page.getByText(/Ajouter au panier · 1/).waitFor();
    if (k === "bundle") {
      await page.evaluate(() => (window.fail = true));
      await page.getByText(/Ajouter au panier · 1/).click();
      await page.getByText(/Aucun article ajouté/).waitFor();
      assert.equal(await page.evaluate(() => window.added.length), 0);
      await page.evaluate(() => (window.fail = false));
    }
    await page.getByText(/Ajouter au panier · 1/).click();
    await page.waitForFunction(() => window.navigationLog[0] === "/cart");
    assert.deepEqual(await page.evaluate(() => window.added), [
      { id: "p1", price: 1000, original: 2000, quantity: 3 },
    ]);
    console.log("OK", k);
  }
} finally {
  await browser.close();
}
