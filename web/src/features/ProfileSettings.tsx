import {useState} from 'react';
import {Button,TextInput} from '@mantine/core';
import {useMutation,useQueryClient} from '@tanstack/react-query';
import {api,getError,json,type Me} from '../lib/api';
export default function ProfileSettings({me}:{me:Me}) {
 const [name,setName]=useState(me.user.name);
 const qc=useQueryClient();
 const save=useMutation({mutationFn:()=>api('/users/me',{method:'PATCH',body:json({name,expected_version:(me.user as Me['user']&{version:number}).version})}),onSuccess:()=>{void qc.invalidateQueries({queryKey:['me']});void qc.invalidateQueries({queryKey:['report']});}});
 return <form className="paper form" onSubmit={e=>{e.preventDefault();save.mutate();}}><h2 style={{margin:0}}>Как вас называть</h2><TextInput label="Моё имя" value={name} required maxLength={120} onChange={e=>setName(e.currentTarget.value)}/>{save.isError&&<div role="alert" className="error">{getError(save.error)}{(save.error as {code?:string}).code==='version_conflict'&&<Button variant="subtle" onClick={()=>{void qc.invalidateQueries({queryKey:['me']});}}>Обновить данные для повторного сохранения</Button>}</div>}{save.isSuccess&&<div role="status" className="meta">Имя сохранено</div>}<Button type="submit" loading={save.isPending}>Сохранить имя</Button></form>;
}
