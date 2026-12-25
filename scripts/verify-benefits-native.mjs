// Exécute les composants du dépôt Expo avec React Native Web et des services de démonstration.
import { build } from "esbuild";
export async function nativeBundle() {
  const root = process.env.IBX_MOBILE || "C:/IBXpressMobile";
  const adapters = {
    "../api/config": "export const getApiBaseUrl=()=>location.origin",
    "../api/client": `async function api(path,x){const res=await fetch(path,x?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(x)}:{});return (await res.json()).data}
 export const apiGet=p=>api(p),apiPost=(p,x)=>api(p,x)`,
    "./auth/AuthProvider": "export const useAuth=()=>({profile:{id:'demo'}})",
    "./auth/accessToken": "export const getAccessToken=async()=>'demo'",
    "./live/promoBridge":
      "export const rememberLivePromo=async c=>window.chosen=c",
    "expo-image": "export {Image} from 'react-native'",
    "react-native-safe-area-context":
      "export {View as SafeAreaView} from 'react-native'",
    "react-native-svg": "export const Path='path';export default 'svg'",
    "react-native-reanimated":
      "import {View} from 'react-native';export default {View};export const useReducedMotion=()=>true",
    "expo-router": `import {useEffect} from "react";export const useFocusEffect=f=>useEffect(f,[f]),useIsFocused=()=>true,useLocalSearchParams=()=>({}),router={push:v=>window.pushed=v}`,
  };
  return build({
    absWorkingDir: root,
    stdin: {
      resolveDir: root,
      loader: "tsx",
      contents: `
 import {createRoot} from "react-dom/client"
 import {ProfileBenefits,BenefitPage,Suggestions} from "./src/features/Benefits"
 import {SellerBenefits} from "./src/features/SellerBenefits"
 const slot=location.search.slice(1)
 createRoot(document.getElementById("root")).render(slot==="profile"?<ProfileBenefits/>:slot==="seller"?<SellerBenefits/>:slot==="cart"?<Suggestions items={[{productId:"p",quantity:1}]} choose={c=>window.chosen=c}/>:<BenefitPage coins={slot==="coins"}/>)`,
    },
    define: { "process.env.NODE_ENV": '"production"', __DEV__: "false" },
    jsx: "automatic",
    alias: { "react-native": "react-native-web" },
    bundle: true,
    write: false,
    outfile: "dist/native-check.js",
    plugins: [
      {
        name: "isolated",
        setup(b) {
          b.onResolve({ filter: /.*/ }, (a) =>
            Object.hasOwn(adapters, a.path)
              ? { namespace: "test", path: a.path }
              : null,
          );
          b.onLoad({ namespace: "test", filter: /.*/ }, (a) => ({
            resolveDir: root,
            contents: adapters[a.path],
            loader: "tsx",
          }));
        },
      },
    ],
  });
}
export async function verifyNative({ page, go, shot, errors }) {
  await page.getByText("3 disponibles").click();
  assert.equal(await page.evaluate(() => window.pushed), "/coupons");
  await shot("mobile-profil");
  await go("coins");
  await page.getByText("Casque audio").waitFor();
  await shot("mobile-coins", true);
  await page.getByText("Récolter mes pièces").click();
  await page.getByText("Récolté aujourd’hui").waitFor();
  await go("coupons");
  await page.getByText("AUDIO10").waitFor();
  await page.getByText("Récolter", { exact: true }).first().click();
  await page.getByText("Mes coupons", { exact: true }).click();
  await page.getByText("AUDIO10").waitFor();
  await page.getByText("Utiliser", { exact: true }).first().click();
  assert.deepEqual(await page.evaluate(() => [window.chosen, window.pushed]), [
    "AUDIO10",
    "/cart",
  ]);
  await go("seller");
  await page.getByText("Créer un coupon").click();
  await page.getByText("Brouillon", { exact: true }).waitFor();
  await go("cart");
  await page.getByText(/AUDIO10/).click();
  assert.equal(await page.evaluate(() => window.chosen), "AUDIO10");
  assert.deepEqual(errors, []);
  console.log(
    "OK React Native Web · profil, récolte, coupons, sélection du panier, vendeur",
  );
}
import assert from "node:assert/strict";
