import {api,type List} from './api';
/** Small household catalogues can be filtered locally without silently dropping page two. */
export async function allPages<T>(path:string):Promise<List<T>> {
 const [route,query='']=path.split('?');const params=new URLSearchParams(query);const items:T[]=[];
 for(let offset=0;;offset+=200){
  params.set('limit','200');params.set('offset',String(offset));
  const page=await api<List<T>>(`${route}?${params}`);items.push(...page.items);
  if(page.items.length<200||items.length>=page.total)return {...page,items,offset:0,limit:items.length,total:page.total??items.length};
 }
}
