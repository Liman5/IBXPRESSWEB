
export const conversationLanguages = [
  ["auto","Automatique"],["fr","Français"],["en","English"],["ar","العربية"],["pt","Português"],["es","Español"],
] as const;
export function languageInstruction(value:unknown) {
  const preferred=conversationLanguages.find(([code])=>code!=="auto"&&code===value)?.[1];
  return "Réponds dans la langue du dernier message de l’utilisateur. Si la personne demande explicitement une autre langue, utilise celle-ci. " +
    (preferred?"Si le message ne permet pas de déterminer la langue, utilise "+preferred+". ":"")+
    "Conserve les noms de produits, les références et les montants.";
}
export function productOrdinal(message:string, length:number) {
  const normalized=message.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  const words=["premi(?:er|ere)|first","deuxieme|second(?:e)?","troisieme|third","quatrieme|fourth","cinquieme|fifth"];
  const index=words.findIndex(word=>new RegExp("\\b(?:"+word+")\\b").test(normalized));
  return index>=0&&index<length?index:-1;
}

export function readProductReferences(value:unknown):{id:string;name:string}[] {
  if(!Array.isArray(value))return [];
  return value.slice(0,10).flatMap(entry=>{
    if(!entry||typeof entry!=="object"||typeof entry.id!=="string"||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entry.id))||typeof entry.name!=="string")return [];
    const name=entry.name.trim().slice(0,90);
    return name?[{id:entry.id,name}]:[];
  }).slice(0,5);
}

export function activityLabel(step:string|undefined, tool?:string) {
  if(step==="vision")return "Analyse de votre image…";
  if(step==="writing")return "Rédaction de la réponse…";
  if(step==="tool"){
    if(tool==="sales.stats")return "Lecture de vos ventes…";
    if(tool?.includes("draft")||tool?.endsWith("Draft"))return "Préparation du brouillon…";
    if(tool?.includes("product")||tool?.includes("inventory"))return "Recherche de produits…";
    return "Consultation des données IBXpress…";
  }
  return "Compréhension de votre demande…";
}
