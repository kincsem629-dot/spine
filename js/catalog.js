// View-only joins: never store these copies or garden-only records in books.json.
import { relation } from "./garden.js";
const rights = new Set(["purchase","prime","subscription"]);
export function catalog(books, index) {
  const all = books.map(b => ({...b, ownership:b.medium==="kindle"?(rights.has(b.ownership)?b.ownership:"unknown"):"paper"}));
  for (const r of index?.records??[]) {
    const matches=all.filter(b=>!b.record&&b.medium==="kindle"&&b.asin===r.asin&&r.asin);
    if(matches.length===1) Object.assign(matches[0],{notePath:r.notePath,gardenRecord:r});
    else all.push({id:"record-"+r.id,title:r.title,author:r.authors.join("・"),authors:r.authors,asin:r.asin,medium:r.kind==="kindle"?"kindle":"unknown",ownership:"record",tags:[],addedAt:"",notePath:r.notePath,record:true,gardenRecord:r});
  }
  for(const b of all) b.relatedIds=all.filter(c=>c!==b&&((b.gardenRecord&&relation(c,b.gardenRecord)==="同じ作品の候補")||(c.gardenRecord&&relation(b,c.gardenRecord)==="同じ作品の候補"))).map(c=>c.id);
  return all;
}
