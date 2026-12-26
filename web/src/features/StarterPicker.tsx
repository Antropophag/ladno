import { useRef, useState } from 'react';
import { Button, Checkbox, Drawer } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, getError, json, type Category, type List } from '../lib/api';

const examples = [
  ['Вынести мусор','один вынос','chore','base'],
  ['Помыть посуду','один цикл','chore','base'],
  ['Разобрать посудомойку','один цикл','chore','base'],
  ['Постирать и развесить','одна загрузка','chore','base'],
  ['Убрать ванную','одна уборка','chore','base'],
  ['Приготовить ужин','один ужин','chore','base'],
  ['Спланировать продукты','одна недельная закупка','organization','base'],
  ['Оформить заказ продуктов','один заказ','organization','base'],
  ['Организовать визит мастера','один визит','organization','base'],
  ['Обеспечить продукты','одна неделя','finance','base'],
  ['Оплатить коммунальные услуги','один месяц','finance','base'],
  ['Оплатить терапию','один сеанс','finance','base'],
  ['Организовать свидание','один вечер','organization','extra'],
  ['Сделать сюрприз','один поступок','organization','extra'],
] as const;

export default function StarterPicker() {
  const [opened,setOpened]=useState(false);
  const [skipped,setSkipped]=useState(false);
  const [selected,setSelected]=useState<string[]>([]);
  const completed=useRef(new Set<string>());
  const qc=useQueryClient();
  const categories=useQuery({queryKey:['categories'],queryFn:()=>api<List<Category>>('/categories'),enabled:opened});
  const add=useMutation({mutationFn:async()=>{
    // A retry resumes a partially saved selection without repeating confirmed creations.
    for(const title of selected) {
      if(completed.current.has(title))continue;
      const example=examples.find(x=>x[0]===title)!;
      const category=categories.data?.items.find(c=>c.kind===example[2]&&!c.archived_at);
      if(!category)throw {message:'Для этого действия нет активной категории. Добавьте её в разделе «Мы».'};
      await api('/presets',{method:'POST',body:json({title:example[0],unit:example[1],category_id:category.id,mode:example[3],default_allocations:'recorder'})});
      completed.current.add(title);
    }
  },onSuccess:()=>{void qc.invalidateQueries({queryKey:['presets']});setOpened(false);}});
  if(skipped)return null;
  return <>
    <div className="paper" style={{marginTop:16}}><p style={{marginTop:0}}>Можно начать с привычных дел. Выберите только то, что подходит вашей семье; оценки вы зададите сами.</p><Button fullWidth variant="light" onClick={()=>setOpened(true)}>Выбрать стартовые действия</Button><Button fullWidth variant="subtle" mt="xs" onClick={()=>setSkipped(true)}>Пока пропустить</Button></div>
    <Drawer opened={opened} onClose={()=>setOpened(false)} position="bottom" size="85dvh" title="С чего начнём?">
      <p>Здесь нет готовых оценок, сумм и выполнений. Каждое действие потом можно изменить или архивировать.</p>
      <Checkbox.Group value={selected} onChange={setSelected} label="Выберите подходящие действия">
        <div style={{display:'grid',gap:16,margin:'20px 0'}}>{examples.map(([title,unit,,mode])=><Checkbox key={title} value={title} label={title} description={`${unit}${mode==='extra'?' · Экстра':''}`} disabled={completed.current.has(title)||add.isPending}/>)}</div>
      </Checkbox.Group>
      {add.isError&&<p role="alert" className="error">{getError(add.error)}</p>}
      <Button fullWidth size="lg" disabled={!selected.length||categories.isLoading} loading={add.isPending} onClick={()=>add.mutate()}>Добавить выбранные · {selected.length}</Button>
    </Drawer>
  </>;
}
