"use client";
import {benefits} from "../../lib/products/commercialCard";
import {useCardLanguage} from "../../lib/products/cardLanguage";
import {CommercialLine} from "./ProductCard";

export default function DynamicBadges({product,size}){
 const lang=useCardLanguage();
 const items=benefits(product,lang);
 return items.length?<CommercialLine items={items} compact={size!=="lg"}/>:null;
}
