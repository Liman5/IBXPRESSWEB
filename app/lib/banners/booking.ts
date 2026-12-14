export type Interval={starts_at:string;ends_at:string}
export function availability(items:Interval[],capacity:number,start:number,days:number,months:number,limit:number){
 const intervals=items.map(r=>[Date.parse(r.starts_at),Date.parse(r.ends_at)])
 const end=(t:number)=>{if(!months)return t+days*86400000
 const date=new Date(t),d=date.getUTCDate();date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+months);const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();date.setUTCDate(Math.min(last,d));return +date}
 const dates=[...new Set([start,...intervals.map(r=>r[1]).filter(t=>t>=start&&t<=limit),...Array.from({length:31},(_,i)=>start+i*86400000).filter(t=>t<=limit)])].sort((a,b)=>a-b)
 // Demi-intervalles [début, fin). Tester le pic, pas la somme des réservations successives.
 const changes=new Map<number,number>()
 for(const [a,b] of intervals){changes.set(a,(changes.get(a)||0)+1);changes.set(b,(changes.get(b)||0)-1)}
 let used=0
 const timeline=[...changes].sort(([a],[b])=>a-b).map(([t,d])=>({t,n:used+=d}))
 return dates.map(t=>{const until=end(t);let peak=0
 for(const event of timeline){if(event.t>=until)break;if(event.t<=t)peak=event.n;else peak=Math.max(peak,event.n)}
 return {start:new Date(t).toISOString(),end:new Date(until).toISOString(),days:Math.round((until-t)/86400000),free:Math.max(0,capacity-peak)}})
}