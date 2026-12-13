const linkAllowed = href => /^https?:\/\//i.test(href) || /^\/(?![\/\\])/.test(href);
function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|\x60[^\x60]+\x60|\[[^\]]+\]\([^\s)]+\))/g).map((chunk,i)=>{
    if(chunk.startsWith("**")&&chunk.endsWith("**")) return <strong key={i}>{chunk.slice(2,-2)}</strong>;
    if(chunk.charCodeAt(0)===96&&chunk.charCodeAt(chunk.length-1)===96) return <code key={i} className="rounded bg-slate-200 px-1">{chunk.slice(1,-1)}</code>;
    const match=/^\[([^\]]+)\]\(([^)]+)\)$/.exec(chunk);
    return match&&linkAllowed(match[2])?<a key={i} href={match[2]} rel="noopener noreferrer" className="text-indigo-700 underline">{match[1]}</a>:chunk;
  });
}
export default function LiaRichText({text}) {
  return <div className="grid gap-2 text-sm leading-relaxed">{String(text??"").split(/\r?\n\s*\r?\n/).map((block,i)=>{
    const lines=block.split("\n");
    if(/^\x60{3}/.test(block))return <pre key={i} className="overflow-x-auto rounded bg-slate-900 p-2 text-xs text-white">{lines.slice(1,/^\x60{3}/.test(lines.at(-1)??"")?-1:undefined).join("\n")}</pre>;
    if(lines.length>=2&&lines.every(line=>line.trim().startsWith("|"))){
      const rows=lines.filter(line=>!/^[|\s:-]+$/.test(line)).map(line=>line.trim().split("|").slice(1,-1));
      return <div key={i} className="overflow-auto"><table className="w-full text-xs"><tbody>{rows.map((cells,j)=><tr key={j}>{cells.map((cell,k)=>j===0?<th key={k} className="border p-1.5">{inline(cell)}</th>:<td key={k} className="border p-1.5">{inline(cell)}</td>)}</tr>)}</tbody></table></div>;
    }
    return <div key={i}>{lines.map((line,index)=>{
      const heading=/^#{1,6}\s+(.+)$/.exec(line);
      return heading?<h3 key={index} className="font-bold">{inline(heading[1])}</h3>:line.startsWith("> ")?<blockquote key={index} className="border-l-2 border-indigo-300 pl-2">{inline(line.slice(2))}</blockquote>:<p key={index}>{inline(line.replace(/^[-*]\s/,"• "))}</p>;
    })}</div>;
  })}</div>;
}