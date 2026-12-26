import {useEffect,useRef,useState} from 'react';
import {NumberInput, Select} from '@mantine/core';
import type {Allocation,Me} from '../lib/api';
export type AllocationValue='recorder'|Allocation[];
export function normalizeAllocation(value:unknown):AllocationValue {
  if(value==null||value==='recorder')return 'recorder';
  if(Array.isArray(value))return value as Allocation[];
  return Object.entries(value as Record<string,number>).map(([user_id,share_bps])=>({user_id:Number(user_id),share_bps}));
}
function infer(value:AllocationValue,me:Me) {
 if(value==='recorder')return 'recorder';
 const my=value.find(x=>x.user_id===me.user.id)?.share_bps??0;
 if(my===10000)return 'me';if(my===0&&me.partner)return 'partner';if(my===5000)return 'together';return 'custom';
}
export default function AllocationPicker({me,value,onChange,kind,allowRecorder=false}:{me:Me;value:AllocationValue;onChange:(value:AllocationValue)=>void;kind?:string;allowRecorder?:boolean}) {
 const [mode,setMode]=useState(()=>infer(value,me));
 const emitted=useRef(JSON.stringify(value));
 useEffect(()=>{const key=JSON.stringify(value);if(key!==emitted.current){setMode(infer(value,me));emitted.current=key;}},[value,me]);
 const emit=(next:AllocationValue)=>{emitted.current=JSON.stringify(next);onChange(next);};
 const mine=value==='recorder'?100:(value.find(x=>x.user_id===me.user.id)?.share_bps??0)/100;
 const split=(pct:number)=>emit([{user_id:me.user.id,share_bps:pct*100},...(me.partner?[{user_id:me.partner.id,share_bps:(100-pct)*100}]:[])]);
 const choose=(choice:string)=>{setMode(choice);if(choice==='recorder')emit('recorder');else if(choice==='me')split(100);else if(choice==='partner')split(0);else split(50);};
 return <div style={{display:'grid',gap:12}}><Select label={kind==='finance'?'Кто финансирует':'Кто выполняет'} value={mode} allowDeselect={false} onChange={v=>{if(v)choose(v);}} data={[...(allowRecorder?[{value:'recorder',label:'Тот, кто отмечает'}]:[]),{value:'me',label:me.user.name},...(me.partner?[{value:'partner',label:me.partner.name},{value:'together',label:'Вместе 50/50'},{value:'custom',label:'Другое распределение'}]:[])]}/>{mode==='custom'&&me.partner&&<><NumberInput label={`Доля ${me.user.name}, %`} min={0} max={100} step={1} allowDecimal={false} clampBehavior="strict" value={mine} onChange={v=>{if(typeof v==='number')split(v);}}/><p className="meta" style={{margin:0}}>{me.user.name} — {mine}%, {me.partner.name} — {100-mine}%. Общий вес действия начисляется один раз.</p></>}</div>;
}
export function BeneficiaryPicker({me,value,onChange}:{me:Me;value:number|'both'|null;onChange:(value:number|'both'|null)=>void}){
 return <Select label="Для кого" placeholder="Не указано" clearable value={value==null?null:String(value)} onChange={v=>onChange(v==null?null:v==='both'?'both':Number(v))} data={[{value:String(me.user.id),label:me.user.name},...(me.partner?[{value:String(me.partner.id),label:me.partner.name},{value:'both',label:'Для обоих'}]:[])]}/>;
}
