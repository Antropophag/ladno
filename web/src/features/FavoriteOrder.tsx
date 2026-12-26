import {ActionIcon,Loader} from '@mantine/core';
import {ArrowDown,ArrowUp} from 'lucide-react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {allPages} from '../lib/paginate';
import {api,getError,json,type Preset,type List} from '../lib/api';
type OrderedPreset=Preset&{favorite_position?:number};
export default function FavoriteOrder(){
 const qc=useQueryClient();
 const query=useQuery({queryKey:['presets','favorite-order'],queryFn:()=>allPages<OrderedPreset>('/presets')});
 const items=(query.data?.items??[]).filter(p=>p.favorite).sort((a,b)=>(a.favorite_position??0)-(b.favorite_position??0)||a.id-b.id);
 const move=useMutation({mutationFn:async({index,step}:{index:number;step:number})=>{
   const reordered=[...items];[reordered[index],reordered[index+step]]=[reordered[index+step],reordered[index]];
   for(let i=0;i<reordered.length;i++)await api(`/presets/${reordered[i].id}/favorite`,{method:'PUT',body:json({favorite:true,position:i})});
 },onSuccess:()=>{void qc.invalidateQueries({queryKey:['presets']});},onError:()=>{void qc.invalidateQueries({queryKey:['presets']});}});
 return <div className="paper"><h2 style={{marginTop:0}}>Порядок быстрых отметок</h2><p className="meta">Этот порядок виден только вам. Первые четыре действия — на главной.</p>{query.isLoading?<Loader/>:items.length?items.map((p,i)=><div className="row" key={p.id}><div className="rowBody">{p.title}</div><ActionIcon size={44} variant="subtle" disabled={i===0||move.isPending} aria-label={`Поднять: ${p.title}`} onClick={()=>move.mutate({index:i,step:-1})}><ArrowUp size={18}/></ActionIcon><ActionIcon size={44} variant="subtle" disabled={i===items.length-1||move.isPending} aria-label={`Опустить: ${p.title}`} onClick={()=>move.mutate({index:i,step:1})}><ArrowDown size={18}/></ActionIcon></div>):<p>Добавьте действия в избранное в их настройках.</p>}{move.isError&&<div role="alert" className="error">{getError(move.error)}</div>}</div>;
}
