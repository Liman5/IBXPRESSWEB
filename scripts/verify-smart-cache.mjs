import { build } from "esbuild";
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.IBX_PLAYWRIGHT ||
    "../dist/livraison-tools/node_modules/playwright-core/index.mjs"
);
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "jsx",
    contents: `
  import React from "react";
  import {createRoot} from "react-dom/client";
  import {useSmart,useDiscovery,arrange} from "./app/components/benefits/Smart";
  const base = [ids[0],ids[28]].map(id=>({id}));
  function Demo(){
    const order=useSmart(base,true);
    const d=useDiscovery(base,order,async ids=>ids.map(id=>({id})));
    window.next=d.next;
    return <main>{arrange(d.visible,order).map(x=>x.id).join(",")}</main>
  }
  createRoot(document.querySelector("#root")).render(<Demo/>)
  `,
  },
  bundle: true,
  write: false,
  plugins: [
    {
      name: "mock",
      setup(b) {
        b.onResolve({ filter: /marketKit$/ }, () => ({
          path: "kit",
          namespace: "test",
        }));
        b.onLoad({ filter: /.*/, namespace: "test" }, () => ({
          contents: `
    export {useEffect as usePage} from "react";
    export const useUser=()=>localStorage.uid, Box="div",Label="span",Tap="button";
    export async function request(path,b){if(localStorage.fail) throw Error("offline");return b?{ids}:{enabled:true,personal:true}}
    `,
          resolveDir: process.cwd(),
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
  const page = await browser.newPage();
  const ids = Array.from(
    { length: 48 },
    (_, i) => "00000000-0000-4000-8000-" + String(i).padStart(12, "0"),
  );
  await page.route("**/*", (r) =>
    r.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
  );
  async function load(uid, offline) {
    await page.goto("https://test.invalid/");
    await page.evaluate(
      ([uid, fail, ids]) => {
        localStorage.uid = uid;
        localStorage.fail = fail ? "1" : "";
        window.ids = ids;
      },
      [uid, offline, ids],
    );
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
  }
  async function check(expected) {
    await page.waitForFunction(
      (s) => document.querySelector("main")?.textContent === s,
      expected.join(","),
      { timeout: 4500 },
    );
  }
  await load("a", false);
  await check(ids.slice(0, 24));
  await page.evaluate(() => window.next());
  await check(ids);
  await load("a", true);
  await check(ids.slice(0, 24));
  await load("b", true);
  await check([ids[0], ids[28]]);
  await page.waitForTimeout(180);
  assert.equal(
    await page.locator("main").innerText(),
    [ids[0], ids[28]].join(","),
  );
  console.log(
    "OK pages 24 + 24, ordre stable, cache hors ligne, séparation des comptes (catalogue simulé)",
  );
} finally {
  await browser.close();
}
