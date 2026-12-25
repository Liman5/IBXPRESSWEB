import type { Draft } from "./model";

export type CatalogCandidate = {
  id: string;
  name: string;
  image: string | null;
  price: number;
  category: string;
  seller_id: string;
  public_stock: number;
  discount: number;
  deadline: string | null;
  begins: string | null;
  sold: number | null;
};
export type PickerResult = {
  items: CatalogCandidate[];
  selected: CatalogCandidate[];
  productNames: Record<string,string>;
  sellerNames: Record<string,string>;
};
const xof = (n:number) => n.toLocaleString("fr-FR")+" FCFA";
export function incompatibilities(d:Draft, p:CatalogCandidate, now=Date.now(), selecting=false) {
  const reasons:string[]=[];
  const mode=selecting?"manual":d.mode;
  if (!selecting && mode==="manual" && !d.ids.includes(p.id)) reasons.push("Article non sélectionné");
  if (d.category && d.category!==p.category) reasons.push("Catégorie différente de "+d.category);
  if (d.sellers.length && !d.sellers.includes(p.seller_id)) reasons.push("Vendeur hors sélection");
  if (Number(p.public_stock)<d.stock) reasons.push("Stock "+p.public_stock+" (minimum "+d.stock+")");
  if (Number(p.price)<d.min) reasons.push("Prix inférieur à "+xof(d.min));
  if (d.max && Number(p.price)>d.max) reasons.push("Prix supérieur à "+xof(d.max));
  if (Number(p.discount)<d.discount) reasons.push("Remise réelle "+Number(p.discount).toFixed(0)+" % (minimum "+d.discount+" %)");
  if (["promo","discount","flash","ending"].includes(mode) && !(Number(p.discount)>0)) reasons.push("Aucune réduction réelle");
  const deadline=p.deadline ? Date.parse(p.deadline) : NaN;
  const begins=p.begins ? Date.parse(p.begins) : NaN;
  if (d.from && !(deadline>=Date.parse(d.from))) reasons.push("Aucune vente flash valable après la date choisie");
  if (d.until && !(begins<=Date.parse(d.until))) reasons.push("Aucune vente flash commencée avant la date choisie");
  if (["flash","ending"].includes(mode) && !(deadline>now)) reasons.push("Aucune vente flash active");
  if (mode==="popular" && !(Number(p.sold)>0)) reasons.push("Aucune vente enregistrée");
  return reasons;
}
export function filterSummary(d:Draft){
  const out:string[]=[];
  if(d.category)out.push("catégorie "+d.category);
  if(d.sellers.length)out.push(d.sellers.length+" vendeur(s)");
  if(d.min)out.push("prix minimum "+xof(d.min));
  if(d.max)out.push("prix maximum "+xof(d.max));
  if(d.discount)out.push("remise minimum "+d.discount+" %");
  if(d.stock>1)out.push("stock minimum "+d.stock);
  if(d.from||d.until)out.push("période de vente flash");
  return out;
}
// Only applied by an explicit editor action; base availability, real prices and
// mandatory minimum stock stay enforced by selectOffers and the checkout.
export function manualSelectionReset(d:Draft):Partial<Draft>{
  return {mode:"manual",ids:d.ids,category:"",sellers:[],min:0,max:0,discount:0,stock:1,from:"",until:""};
}
