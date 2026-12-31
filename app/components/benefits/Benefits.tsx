"use client";
import {signal} from "./Smart";
import React, { useState } from "react";
import {
  useDark,
  useUser,
  Box,
  Tap,
  Label,
  Art,
  Rail,
  Page,
  openPage,
  request,
  usePage,
  redeem,
  useScope,
} from "./marketKit";
export const fmt = (n: number) => Number(n).toLocaleString("fr-FR") + " F CFA";
export const card = {
  borderRadius: 20,
  padding: 15,
  gap: 9,
  backgroundColor: "white",
  borderWidth: 1,
  borderStyle: "solid",
  borderColor: "#f1e5cc",
};
export const row = {
  flexDirection: "row",
  alignItems: "center",
  gap: 8,
  flexWrap: "wrap",
};
export const heavy = { fontWeight: "900", fontSize: 18 };
export function Btn({
  children,
  onPress,
  disabled = false,
  tone = "#2a1b0c",
}: any) {
  return (
    <Tap
      disabled={disabled}
      onPress={onPress}
      style={{
        paddingHorizontal: 12,
        paddingVertical: 11,
        backgroundColor: tone,
        opacity: disabled ? 0.55 : 1,
        borderRadius: 13,
      }}
    >
      <Label style={{ color: "white", fontSize: 13, fontWeight: "800" }}>
        {children}
      </Label>
    </Tap>
  );
}
export const defaults = [
  ["coins", "IBX Coins", "#ffed9e", "#743d02", "spin"],
  ["affiliation", "Affiliation", "#ccf5db", "#124a32", "float"],
  ["coupons", "Coupons", "#ffdcc7", "#962e09", "reveal"],
].map(([kind, title, color, ink, motion], i) => ({
  kind,
  title,
  color,
  ink,
  motion,
  rank: i,
  enabled: true,
  destination: kind,
  src: "",
  image: "",
  starts: "",
  ends: "",
}));
export function MiniRow({
  cards = defaults,
  info,
  active = true,
  preview = false,
}: any) {
  return (
    <Rail>
      {cards.map((c: any) => {
        const sub =
          c.kind === "coins"
            ? info?.claimed
              ? "Récolté"
              : info?.canClaim
                ? "Récolter"
                : "Mes pièces"
            : c.kind === "affiliation"
              ? info?.member == null
                ? "Découvrir"
                : info.member
                  ? "Mon affiliation"
                  : "Rejoindre"
              : info?.count == null
                ? "Voir les offres"
                : info.count + " disponible" + (info.count === 1 ? "" : "s");
        return (
          <Tap
            key={c.kind}
            disabled={preview}
            title={c.title + " · " + sub}
            onPress={() => openPage("/" + c.destination)}
            style={{
              width: 94,
              height: 88,
              borderRadius: 17,
              overflow: "hidden",
              gap: 1,
              backgroundColor: c.color,
            }}
          >
            <Art
              name={c.kind}
              src={c.src}
              size={46}
              active={active}
              motion={c.motion}
            />
            <Label
              lines={1}
              style={{ color: c.ink, fontSize: 12, fontWeight: "900" }}
            >
              {c.title}
            </Label>
            <Label
              lines={1}
              style={{ color: c.ink, fontSize: 11, fontWeight: "600" }}
            >
              {sub}
            </Label>
          </Tap>
        );
      })}
    </Rail>
  );
}
function useRemote(path: string) {
  const uid = useUser(),
    [state, set] = useState<any>(),
    [epoch, reload] = useState(0),
    [busy, wait] = useState(false),
    [message, say] = useState("");
  usePage(() => {
    let live = true;
    set(undefined);
    say("");
    if (uid)
      request(path)
        .then((data) => {
          if (live) set({ uid, path, data });
        })
        .catch((e) => {
          if (live) say(e.message);
        });
    return () => {
      live = false;
    };
  }, [uid, path, epoch]);
  async function run(body: any) {
    if (busy) return;
    wait(true);
    try {
      const result = await request("benefits", body);
      reload((x) => x + 1);
      return result;
    } catch (e: any) {
      say(e.message);
    } finally {
      wait(false);
    }
  }
  return {
    data: state && state.uid === uid && state.path === path ? state.data : null,
    busy,
    run,
    message: uid ? message : "Connectez-vous pour consulter vos avantages.",
    reload: () => reload((x) => x + 1),
  };
}
export function ProfileBenefits({ active = true }: any) {
  const { data, message } = useRemote("benefits?view=profile");
  if (!data) return message ? null : <Box style={{ height: 88 }} />;
  return data.cards?.length ? (
    <MiniRow info={data} active={active} cards={data.cards} />
  ) : null;
}
function Chips({ items, value, change }: any) {
  return (
    <Rail>
      {items.map((t: string) => (
        <Btn
          key={t}
          tone={t === value ? "#b74609" : "#584635"}
          onPress={() => change(t)}
        >
          {t}
        </Btn>
      ))}
    </Rail>
  );
}
export function Ticket({ c, action, busy }: any) {
  const tint =
    c.issuer === "event"
      ? "#7229a3"
      : c.issuer === "platform"
        ? "#175e65"
        : "#aa3c07";
  return (
    <Box
      style={{
        ...card,
        backgroundColor: "#fffbf4",
        borderColor: "#edceb1",
        overflow: "hidden",
      }}
    >
      <Box style={{ ...row, justifyContent: "space-between" }}>
        <Label style={{ ...heavy, fontSize: 25, color: tint }}>
          −{c.fixed ? fmt(c.fixed) : c.discount + " %"}{!c.fixed&&c.cap?" · max "+fmt(c.cap):""}
        </Label>
        <Label style={{ color: tint, fontWeight: "800" }}>{c.status}</Label>
      </Box>
      <Label style={{ ...heavy, fontSize: 16 }}>
        {c.label} · {c.shop}
      </Label>
      <Label>
        {c.min_order ? "Dès " + fmt(c.min_order) : "Sans minimum"}
        {c.cap ? " · Plafond " + fmt(c.cap) : ""} ·{" "}
        {c.scope || "Toute la boutique"}
      </Label>
      {!!c.description && <Label>{c.description}</Label>}
      {action && c.available && Array.isArray(c.products) && c.products.length>0 && (
        <Box style={{gap:6,backgroundColor:"#fff5e4",borderRadius:12,padding:10}}>
          <Label style={{fontWeight:"800"}}>Produits concernés</Label>
          {c.products.map((p:any)=>(
            <Tap key={p.id} title={"Voir "+p.name} onPress={()=>openPage("/product/"+p.id)} style={{...row,justifyContent:"space-between",paddingVertical:6}}>
              <Label style={{flex:1,fontWeight:"600"}}>{p.name}</Label>
              <Label style={{fontWeight:"800",color:"#a23903"}}>{fmt(p.price)} ›</Label>
            </Tap>
          ))}
          <Label style={{fontSize:12}}>La réduction exacte est calculée dans le panier selon les conditions.</Label>
        </Box>
      )}
      <Label style={{ fontSize: 12 }}>
        {c.end_date ? "Jusqu’au " + c.end_date : "Sans date de fin"} ·{" "}
        {c.max_uses_per_buyer || 1} par compte ·{" "}
        {c.stack ? "Promotions compatibles" : "Hors promotions"}
      </Label>
      <Box
        style={{
          borderTopWidth: 1,
          borderColor: "#d9ae88",
          borderStyle: "dashed",
          marginVertical: 5,
        }}
      >
        {[0, 1].map((i) => (
          <Box
            key={i}
            style={{
              position: "absolute",
              ...(i ? { right: -24 } : { left: -24 }),
              top: -10,
              width: 20,
              height: 20,
              borderRadius: 12,
              backgroundColor: "#eddcc3",
            }}
          />
        ))}
      </Box>
      <Box style={{ ...row, justifyContent: "space-between" }}>
        <Label style={{ fontWeight: "900", letterSpacing: 1 }}>{c.code}</Label>
        {action && c.available && (
          <Btn tone={tint} disabled={busy} onPress={action}>
            {c.saved || c.visibility === "private" ? "Utiliser" : "Récolter"}
          </Btn>
        )}
      </Box>
    </Box>
  );
}
export function BenefitPage({ coins = false }: any) {
  const scope = useScope();
  const [all, reset] = useState(false);
  const scoped = !coins && !all && (scope.product || scope.shop);
  const {
      data: d,
      busy,
      message,
      run,
      reload,
    } = useRemote(
      "benefits?view=" +
        (coins ? "coins&test=1" : "coupons") +
        (scoped
          ? "&" +
            (scope.product ? "product=" : "shop=") +
            encodeURIComponent(scoped)
          : ""),
    ),
    dark = useDark();
  const [filter, select] = useState(coins ? "Pour vous" : "Disponibles"),
    [category, pick] = useState("Tout"),
    [burst, animate] = useState(false),
    [more, limit] = useState(12);
  const tickets = (d?.tickets || []).filter((c: any) =>
    filter === "Mes coupons"
      ? c.saved
      : filter === "Disponibles"
        ? c.available
        : filter === "Utilisés"
          ? c.used
          : filter === "Expirés"
            ? c.expired
            : c.available &&
              (
                {
                  Boutiques: c.issuer === "seller",
                  IBXpress: c.issuer === "platform",
                  Événements: c.issuer === "event",
                  Réservés: c.reserved,
                } as any
              )[filter],
  );
  const goods = (d?.goods || [])
    .filter((p: any) => category === "Tout" || p.category === category)
    .sort((a: any, b: any) =>
      filter === "Petits prix"
        ? a.price - b.price
        : filter === "Meilleures remises"
          ? b.max - a.max
          : 0,
    );
  const title = (v: string) => (
    <Label style={{ ...heavy, color: dark ? "#ffe699" : "#36230e" }}>{v}</Label>
  );
  return (
    <Page>
      <Box
        style={{
          ...card,
          backgroundColor: coins ? "#ffe596" : "#ffdab3",
          borderWidth: 0,
          padding: 20,
        }}
      >
        <Box style={{ ...row, flexWrap: "nowrap" }}>
          <Box style={{ flex: 1, gap: 5 }}>
            <Box
              style={{
                alignSelf: "flex-start",
                paddingHorizontal: 8,
                paddingVertical: 3,
                backgroundColor: "white",
                borderRadius: 8,
              }}
            >
              <Label
                style={{ fontWeight: "900", color: "#000000", fontSize: 16 }}
              >
                <Label
                  style={{ fontWeight: "900", color: "#F97316", fontSize: 16 }}
                >
                  IBX
                </Label>
                {coins ? " Coins" : "press"}
              </Label>
            </Box>
            <Label style={{ ...heavy, fontSize: 27 }}>
              {coins
                ? d
                  ? d.balance.toLocaleString("fr-FR") + (d.testMode ? " pièces de test" : " pièces")
                  : "Mes pièces"
                : "Centre de coupons"}
            </Label>
            <Label>
              {coins
                ? d?.active
                  ? d.testMode ? "Mode test · aucun argent réel" : "Votre rendez-vous quotidien"
                  : "Récolte en attente d’ouverture"
                : d
                  ? d.count +
                    (d.count === 1
                      ? " coupon disponible"
                      : " coupons disponibles")
                  : "Les offres des boutiques"}
            </Label>
          </Box>
          <Art
            name={coins ? "coins" : "coupons"}
            size={96}
            motion={coins ? "spin" : "reveal"}
            burst={burst}
          />
        </Box>
        {coins && (
          <>
            <Box style={{ ...row, flexWrap: "nowrap", gap: 3 }}>
              {Array.from({ length: 7 }, (_, i) => (
                <Box
                  key={i}
                  style={{
                    flex: 1,
                    alignItems: "center",
                    paddingVertical: 10,
                    borderRadius: 10,
                    gap: 5,
                    backgroundColor: i < d?.streak ? "#daffe5" : d?.day === i ? "#ffeedf" : "#f3f4f6",
                  }}
                >
                  <Label style={{ fontSize: 11 }}>
                    {i < d?.streak ? "✓ " : ""}J{i+1}
                  </Label>
                  <Label lines={1} style={{ fontSize: 11, fontWeight: "900" }}>
                    {d?.week?.[i] != null ? "+" + d.week[i] : "—"}
                  </Label>
                </Box>
              ))}
            </Box>
            {d?.active && <Label style={{fontWeight:"700"}}>Série · {d.streak ?? 0}/7 {d.claimed ? " · Prochaine collecte le "+d.nextDate : d.canClaim ? " · Jour "+(d.day+1)+" · +"+d.available+" pièces" : ""} {d.zone}</Label>}
            <Btn
              tone="#a23903"
              disabled={busy || !d?.canClaim}
              onPress={async () => {
                animate(false);
                if (await run({ op: d?.testMode ? "test_daily" : "daily" })) {
                  animate(true);
                  setTimeout(() => animate(false), 1200);
                }
              }}
            >
              {d?.claimed
                ? "Récolté aujourd’hui"
                : d?.canClaim
                  ? d?.testMode ? "Récolter mes pièces de test" : "Récolter mes pièces"
                  : "Récolte indisponible"}
            </Btn>
          </>
        )}
      </Box>
      {!!message && (
        <Box style={card}>
          <Label>{message}</Label>
          <Btn onPress={reload}>Actualiser</Btn>
        </Box>
      )}
      {coins ? (
        <>
          {title("Missions & avantages")}
          <Box style={card}>
            <Label style={heavy}>Récolte quotidienne</Label>{d?.testMode&&<Label>Solde fictif et historique de test. Les pièces ne sont pas utilisables dans les commandes réelles.</Label>}
            <Label>
              Une récolte par jour UTC. Les pièces ne sont ni transférables ni
              retirables.
            </Label>
            {(d?.missions || []).map((m: string) => (
              <Label key={m}>{m}</Label>
            ))}
            <Label>
              {d?.expiry
                ? "Expiration après " + d.expiry + " jours."
                : "Les conditions seront précisées à l’ouverture."}
            </Label>
          </Box>
          {title("Boutiques participantes")}
          <Chips
            items={["Pour vous", "Meilleures remises", "Petits prix"]}
            value={filter}
            change={select}
          />
          {d?.goods?.length > 0 && (
            <Chips
              items={[
                "Tout",
                ...new Set(d.goods.map((p: any) => p.category).filter(Boolean)),
              ]}
              value={category}
              change={pick}
            />
          )}
          <Box style={row}>
            {goods.slice(0, more).map((p: any) => (
              <Box key={p.id} style={{ ...card, width: "48%", padding: 10 }}><Tap
                onPress={() => {signal("coins",p.id,"coins");openPage("/product/" + p.id)}}
              >
                <Art src={p.image} size={109} />
                <Label lines={2} style={{ fontWeight: "800" }}>
                  {p.name}
                </Label>
                <Label>{fmt(p.price)}</Label>
                <Label style={{ color: "#843807", fontSize: 12 }}>
                  Jusqu’à −{fmt(p.max)} avec {p.needed} pièces
                </Label>
                <Label style={heavy}>{fmt(p.final)}</Label>
                <Label style={{ fontSize: 12 }}>
                  Estimation avec {p.spent} pièces
                </Label>
                </Tap>{p.exchange && <Btn disabled={busy} tone="#126747" onPress={async()=>{
                  const x=await run({op:"voucher",id:p.id,expected:p.price-p.final,units:p.spent});
                  if(x?.code)await redeem(x.code);
                }}>Appliquer au panier · 1 unité</Btn>}
              </Box>
            ))}
          </Box>
          {d && !goods.length && (
            <Box style={card}>
              <Label>Aucune offre de pièces disponible pour le moment.</Label>
            </Box>
          )}
          {title("Historique & expirations")}
          <Box style={card}>
            {d && !d.history.length && (
              <Label>Aucun mouvement enregistré.</Label>
            )}
            {d?.history.map((x: any) => (
              <Label key={x.id}>
                {x.created_at.slice(0, 10)} · {x.amount > 0 ? "+" : ""}
                {x.amount} pièces{" "}
                {x.expires ? "· fin " + x.expires.slice(0, 10) : ""}
              </Label>
            ))}
          </Box>
        </>
      ) : (
        <>
          {scoped && (
            <Btn onPress={() => reset(true)}>
              Tous les coupons de la marketplace
            </Btn>
          )}
          <Chips
            items={[
              "Disponibles",
              "Mes coupons",
              "Boutiques",
              "IBXpress",
              "Événements",
              "Réservés",
              "Utilisés",
              "Expirés",
            ]}
            value={filter}
            change={select}
          />
          {tickets.slice(0, more).map((c: any) => (
            <Ticket
              key={c.id}
              c={c}
              busy={busy}
              action={() => {if(c.product_ids?.[0])signal("coupon",c.product_ids[0],"coupon");return c.saved || c.visibility === "private"
                  ? redeem(c.code)
                  : run({ op: "collect", id: c.id })}
              }
            />
          ))}
          <Box style={{...card,backgroundColor:"#fff9ef"}}>
            <Label style={heavy}>Comment ça marche ?</Label>
            <Label>Récoltez les coupons disponibles puis retrouvez-les dans Mes coupons. Choisissez un produit concerné, ajoutez-le au panier et utilisez le coupon. La création se fait uniquement dans l’espace vendeur.</Label>
          </Box>
          {d && !tickets.length && (
            <Box style={card}>
              <Label>Aucun coupon dans cette rubrique.</Label>
            </Box>
          )}
        </>
      )}
      {(coins ? goods : tickets).length > more && (
        <Btn onPress={() => limit(more + 12)}>Afficher plus</Btn>
      )}
    </Page>
  );
}
export function Suggestions({ items, choose }: any) {
  const uid = useUser(),
    [offers, set] = useState<any[]>([]),
    key = JSON.stringify(items);
  usePage(() => {
    let live = true;
    set([]);
    if (uid && items.length) {
      const t = setTimeout(
        () =>
          request("benefits", { op: "suggest", items })
            .then((x) => {
              if (live) set(x);
            })
            .catch(() => {}),
        350,
      );
      return () => {
        live = false;
        clearTimeout(t);
      };
    }
  }, [uid, key]);
  return (
    <Box style={{ gap: 6 }}>
      {offers.length > 0 && (
        <Rail>
          {offers.map((c) => (
            <Btn key={c.code} tone="#98440b" onPress={() => choose(c.code)}>
              {c.code} · −{fmt(c.amount)}
            </Btn>
          ))}
        </Rail>
      )}
      <Label style={{ fontSize: 12, color: "#9a682b" }}>
        IBX Coins · aucune pièce appliquée
      </Label>
      <Tap onPress={() => openPage("/coupons")}>
        <Label style={{ fontWeight: "800", color: "#b34c0d" }}>
          Centre de coupons →
        </Label>
      </Tap>
    </Box>
  );
}
