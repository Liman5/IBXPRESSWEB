
export const chatThemes = {
 orange:{label:"Orange IBXpress",accent:"#B94A09",sent:"#C54C08",background:"#FBF7F0",surface:"#FFFFFF",ink:"#28251F",border:"#E9DCCB",pattern:"#896547"},
 blue:{label:"Bleu",accent:"#205CAB",sent:"#2763AF",background:"#EEF5FF",surface:"#FFFFFF",ink:"#172F50",border:"#CFDDF0",pattern:"#527AA9"},
 green:{label:"Vert",accent:"#14644C",sent:"#197357",background:"#EDF7F0",surface:"#FFFFFF",ink:"#1C3B31",border:"#D1E7D8",pattern:"#447B65"},
 violet:{label:"Violet",accent:"#6941AF",sent:"#7046B4",background:"#F4EFFC",surface:"#FFFFFF",ink:"#382855",border:"#E0D7F3",pattern:"#7959A6"},
 pink:{label:"Rose",accent:"#9D345C",sent:"#A43F65",background:"#FBEFF4",surface:"#FFFFFF",ink:"#4E2637",border:"#EDD4DE",pattern:"#AB6380"},
 dark:{label:"Sombre",accent:"#ED9148",sent:"#A54817",background:"#18222E",surface:"#253343",ink:"#F1F5F9",border:"#465567",pattern:"#A1B9CE"},
} as const;
export type ChatThemeKey=keyof typeof chatThemes;
export type ChatTheme=(typeof chatThemes)[ChatThemeKey];
export function asChatTheme(value:unknown):ChatThemeKey|null{
 return typeof value==="string"&&Object.hasOwn(chatThemes,value)?value as ChatThemeKey:null;
}
export function themeFor(value:unknown,fallback:unknown="orange"):ChatThemeKey{
 return asChatTheme(value)??asChatTheme(fallback)??"orange";
}
export const chatThemeStorage=(userId:string,conversationId?:string|null)=>"ibx-chat-theme:"+userId+":"+(conversationId||"global");
