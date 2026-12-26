import {Loader} from '@mantine/core';
import {useQuery} from '@tanstack/react-query';
import {Navigate,useParams} from 'react-router-dom';
import {api,getError} from '../lib/api';
export default function ProposalRoute(){
 const {id}=useParams();
 const q=useQuery({queryKey:['proposal',id],queryFn:()=>api<{preset_id:number}>(`/weight-proposals/${id}`)});
 if(q.isLoading)return <Loader aria-label="Загрузка предложения"/>;
 if(q.isError)return <div role="alert" className="error">{getError(q.error)}</div>;
 return q.data?<Navigate replace to={`/presets/${q.data.preset_id}?proposal=${id}`}/>:null;
}
