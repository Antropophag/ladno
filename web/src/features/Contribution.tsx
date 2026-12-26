import { useEffect, useState } from 'react';
import { ActionIcon, Button, Loader, Select, TextInput } from '@mantine/core';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { ChevronLeft, ChevronRight, HelpCircle, Search } from 'lucide-react';
import brand from '../../../config/brand.json';
import { api, getError, money, today, type Category, type EventItem, type List, type Me, type Report } from '../lib/api';
import { periodBounds, shiftDay, type PeriodKind } from './periods';
import styles from './Contribution.module.css';
import { Performer, Reactions } from './Activity';
import { ReportCoverage, pointsLabel } from './ReportCoverage';

type DetailedEvent = EventItem & {category_name_snapshot?: string; kind_snapshot?: string; ratings_snapshot?: Record<string, number|null>};
type FullReport = Omit<Report, 'excluded'|'finance'> & {excluded?: (number|{id:number;reason:string})[]; finance?: {amount_minor:number; count?:number; with_amount?:number; total?:number}};
type Extras = {count:number; unrated:number; score_units:Record<string,number>; amount_minor:number; items:DetailedEvent[]; finance?: {amount_minor:number; with_amount:number; total:number}};
const percent = (n:number|null) => n == null ? '—' : `${n.toFixed(1).replace('.',',')}%`;
const shortDate = (d:string) => new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(`${d}T12:00:00Z`));

function ErrorNotice({error}:{error:unknown}) { return <p role="alert" className="error">{getError(error)}</p>; }
function Shares({report,expanded,onToggle}:{report:FullReport; expanded:boolean; onToggle:()=>void}) {
  const [a,b] = report.members;
  return <div className="paper">
    {a && b && a.pct !== null ? <>
      <div className={styles.names}>{[a,b].map(m=><div key={m.user_id}><strong>{m.name}</strong><span className={styles.percent}>{percent(m.pct)}</span><span className="meta">{pointsLabel(m.points)}</span></div>)}</div>
      <div className={styles.bar} role="img" aria-label={`${a.name}: ${percent(a.pct)}; ${b.name}: ${percent(b.pct)}`}><span style={{width:`${a.pct}%`}}/><span style={{width:`${b.pct}%`}}/></div>
    </> : <p className={styles.empty}>Пока нет оценённых действий</p>}
    <ReportCoverage report={report} expanded={expanded} onToggle={onToggle}/>
    {report.finance && (report.finance.total ?? report.finance.count ?? 0) > 0 && <p className="meta">Указанные суммы: {money(report.finance.amount_minor)} · сумма есть у {report.finance.with_amount ?? report.finance.count ?? 0} из {report.finance.total ?? report.finance.count ?? 0} финансовых действий. Это справочная сумма записей, не все расходы семьи.</p>}
  </div>;
}
function JournalRow({event,me}:{event:DetailedEvent;me:Me}) {
  return <article className={styles.entry}>
    <Performer event={event} me={me}/>
    <Link className={styles.entryLink} to={`/events/${event.id}`}><strong>{event.title_snapshot||event.title}</strong><ChevronRight size={18}/></Link>
    <div className="meta">{shortDate(event.occurred_on)} · {event.unit_snapshot} {event.mode_snapshot==='extra'?'· Экстра':''}</div>
    <p className={styles.allocation}>{event.agreed_weight==null?'Вес ещё не согласован':`${pointsLabel(event.agreed_weight)} за действие`}{event.amount_minor!=null?` · ${money(event.amount_minor)}`:''}</p>
    <Reactions event={event} me={me}/>
  </article>;
}
export default function Contribution({me}:{me:Me}) {
  const anchor=today();
  const [kind,setKind]=useState<PeriodKind>('month');
  const [offset,setOffset]=useState(0);
  const [from,setFrom]=useState(anchor.slice(0,8)+'01');
  const [through,setThrough]=useState(anchor);
  const [view,setView]=useState('agreed');
  const [category,setCategory]=useState<string|null>(null);
  const [who,setWho]=useState<string|null>(null);
  const [mode,setMode]=useState<string|null>(null);
  const [search,setSearch]=useState('');
  const [page,setPage]=useState(0);
  const {hash}=useLocation();
  const [details,setDetails]=useState<'closed'|'excluded'|'help'>(hash==='#excluded'?'excluded':'closed');
  const showExcluded=details!=='closed';
  const explanation=details==='help';
  const [breakdown,setBreakdown]=useState(false);
  const [excludedLimit,setExcludedLimit]=useState(20);
  const bounds=periodBounds(kind,anchor,offset,from,through);
  const valid=!!bounds.from && !!bounds.to && bounds.from<bounds.to;
  const viewer=view==='mine'?me.user.id:me.partner?.id;
  const params=new URLSearchParams({from:bounds.from,to:bounds.to,view:view==='agreed'?'agreed':'personal'});
  if(view!=='agreed'&&viewer)params.set('viewer_id',String(viewer));
  if(category)params.set('category_id',category);
  const reportQuery=params.toString();
  const report=useQuery({queryKey:['report',reportQuery],queryFn:()=>api<FullReport>(`/reports/contribution?${reportQuery}`),enabled:valid});
  const categories=useQuery({queryKey:['categories','all'],queryFn:()=>api<List<Category>>('/categories?include_archived=true')});
  const journalParams=new URLSearchParams({from:bounds.from,to:bounds.to,limit:'50',offset:String(page*50)});
  if(category)journalParams.set('category_id',category);
  if(who)journalParams.set('user_id',who);
  if(mode)journalParams.set('mode',mode);
  if(search)journalParams.set('search',search);
  const journal=journalParams.toString();
  const events=useQuery({queryKey:['events','journal',journal],queryFn:()=>api<List<DetailedEvent>>(`/events?${journal}`),enabled:valid});
  const extras=useQuery({queryKey:['extras',bounds.from,bounds.to],queryFn:()=>api<Extras>(`/reports/extras?from=${bounds.from}&to=${bounds.to}`),enabled:valid});
  const perCategory=useQueries({queries:(categories.data?.items??[]).filter(c=>!category||String(c.id)===category).map(c=>({queryKey:['report','category',c.id,reportQuery],queryFn:()=>{const p=new URLSearchParams(params);p.set('category_id',String(c.id));return api<FullReport>(`/reports/contribution?${p}`);},enabled:valid&&breakdown}))});
  const excludedIds=(report.data?.excluded??[]).slice(0,excludedLimit).map(e=>typeof e==='number'?e:e.id);
  const excluded=useQueries({queries:excludedIds.map(id=>({queryKey:['event',String(id)],queryFn:()=>api<DetailedEvent>(`/events/${id}`),enabled:showExcluded}))});
  useEffect(()=>{
    if (hash==='#journal' || hash==='#excluded') {
      const target = document.getElementById(hash.slice(1));
      target?.focus();
      target?.scrollIntoView();
    }
  },[hash]);
  useEffect(()=>setPage(0),[bounds.from,bounds.to,category,who,mode,search]);
  const label=valid?kind==='month'?new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${bounds.from}T12:00:00Z`)):`${shortDate(bounds.from)} — ${shortDate(shiftDay(bounds.to,-1))}`:'Выберите период';
  const shownCategories=(categories.data?.items??[]).filter(c=>!category||String(c.id)===category);
  const extraFinanceTotal=extras.data?.finance?.total ?? extras.data?.items.filter(e=>e.kind_snapshot==='finance').length ?? 0;
  const members=[me.user,...(me.partner?[me.partner]:[])];
  return <>
    <div className="topbar"><div className="brand">{brand.displayName}</div></div><h1 className="screenTitle">Вклад</h1><p className="subtitle">Доля среди записанных и оценённых действий</p>
    <div className={`paper ${styles.controls}`}>
      <Select label="Период" value={kind} onChange={value=>{setKind(value as PeriodKind);setOffset(0);}} data={[{value:'week',label:'Неделя'},{value:'month',label:'Месяц'},{value:'custom',label:'Свои даты'}]}/>
      {kind==='custom'?<div className={styles.dateFields}><TextInput type="date" label="С даты" value={from} onChange={e=>setFrom(e.currentTarget.value)}/><TextInput type="date" label="По дату включительно" value={through} onChange={e=>setThrough(e.currentTarget.value)}/></div>:<div className={styles.periodNav}><ActionIcon size={44} variant="subtle" aria-label="Предыдущий период" onClick={()=>setOffset(x=>x-1)}><ChevronLeft/></ActionIcon><strong>{label}</strong><ActionIcon size={44} variant="subtle" aria-label="Следующий период" onClick={()=>setOffset(x=>x+1)}><ChevronRight/></ActionIcon></div>}
      {!valid&&<p role="alert" className="error">Конец периода должен быть не раньше начала.</p>}
      <Select label="Как считаем" value={view} onChange={v=>setView(v??'agreed')} data={[{value:'agreed',label:'По договорённости'},{value:'mine',label:'По моей шкале'},...(me.partner?[{value:'partner',label:`По шкале ${me.partner.name}`}]:[])]}/>
      <Select label="Категории отчёта" placeholder="Все категории" clearable value={category} onChange={setCategory} data={(categories.data?.items??[]).map(c=>({value:String(c.id),label:c.name}))}/>
    </div>
    <section><h2 className={styles.heading}>Доля учтённого вклада</h2>
      {report.isLoading?<Loader aria-label="Загрузка отчёта"/>:report.isError?<ErrorNotice error={report.error}/>:report.data?<Shares report={report.data} expanded={showExcluded} onToggle={()=>setDetails(showExcluded?'closed':'excluded')}/>:null}
      <p className={styles.explanation}>{view==='agreed'?'В каждом действии используем вес, который вы приняли вместе.':`Ко всем действиям обоих применяем ${view==='mine'?'вашу личную оценку':`личную оценку ${me.partner?.name}`}. В обоих личных представлениях участвуют только записи с двумя личными оценками.`}</p>
      <Button variant="subtle" leftSection={<HelpCircle size={18}/>} onClick={()=>setDetails(explanation?'closed':'help')} aria-expanded={explanation}>Почему так?</Button>
      {explanation&&<div className={styles.help}><p>Баллы — вес действия × доля исполнителя. Для финансов это доля источника средств. Совместное действие даёт общий вес один раз: при весе 5 и долях 60/40 начисляется 3 и 2 балла.</p><p>Одно месячное действие с весом 5 даёт 5 баллов; тридцать выполнений с весом 1 — 30. Деньги не умножают баллы. Экстра и благодарности не меняют основной процент.</p><p>Покрытие считается по числу записей, не по времени или расходам. Процент не измеряет справедливость и качество отношений. Исторические оценки сохранены в записях.</p></div>}
      {showExcluded && (report.isLoading || excludedIds.length>0) && <div className={styles.help}>
        <h3 id="excluded" tabIndex={-1}>Не вошли в расчёт</h3>
        {me.partner && view==='agreed' && excludedIds.length>0 && <Link to="/us">Проверить предложения общего веса</Link>}
        {excluded.map((q,i)=>{
          const event=q.data;
          if (!event) return <p key={excludedIds[i]}>{q.isError?<span role="alert">Не удалось загрузить запись</span>:'Загружаем запись…'}</p>;
          const missing=members.filter(m=>event.ratings_snapshot?.[String(m.id)]==null);
          return <p key={event.id}>
            <Link to={`/events/${event.id}`}>{event.title_snapshot}</Link> · {shortDate(event.occurred_on)}<br/>
            {view==='agreed' ? <>
              <span className="meta">Вес ещё не согласован</span>
              {me.partner && event.preset_id && <Link to={`/presets/${event.preset_id}?backfill=${event.id}`}>Предложить общий вес</Link>}
            </> : <>
              {!me.partner && <span className="meta">Нужна оценка второго участника. </span>}
              {missing.length>0 && <span className="meta">Не хватает личной оценки: {missing.map(m=>m.name).join(', ')}</span>}
              {missing.includes(me.user) && <Link to={`/events/${event.id}`}>Поставить мою оценку</Link>}
            </>}
          </p>;
        })}
        {(report.data?.excluded?.length??0)>excludedLimit&&<Button variant="light" onClick={()=>setExcludedLimit(n=>n+20)}>Показать ещё</Button>}
      </div>}
    </section>
    <section><Button variant="subtle" className={styles.breakdownButton} onClick={()=>setBreakdown(x=>!x)} aria-expanded={breakdown}>{breakdown?'Скрыть':'Показать'} разбивку по категориям</Button>{breakdown&&<div className="paper">{perCategory.map((q,i)=><div key={shownCategories[i].id} className={styles.category}><strong>{shownCategories[i].name}</strong>{q.data?<><div>{q.data.members.map(m=>`${m.name}: ${pointsLabel(m.points)}`).join(' · ')}</div><span className="meta">Учтено {q.data.coverage.included} из {q.data.coverage.total}</span></>:q.isError?<ErrorNotice error={q.error}/>:<Loader size="sm"/>}</div>)}</div>}</section>
    <section><h2 className={styles.heading} id="journal" tabIndex={-1}>Журнал за период</h2><p className="meta">Фильтры журнала ниже не меняют общую долю.</p><div className={styles.journalFilters}><TextInput label="Поиск в журнале" placeholder="Название или комментарий" leftSection={<Search size={18}/>} value={search} onChange={e=>setSearch(e.currentTarget.value)}/><Select label="Кому засчитано · журнал" placeholder="Обоим участникам" clearable value={who} onChange={setWho} data={members.map(m=>({value:String(m.id),label:m.name}))}/><Select label="Тип действий · журнал" placeholder="Основные и экстра" clearable value={mode} onChange={setMode} data={[{value:'base',label:'Основные'},{value:'extra',label:'Экстра'}]}/></div>
      {events.isLoading?<Loader/>:events.isError?<ErrorNotice error={events.error}/>:events.data?.items.length?<div className="paper">{events.data.items.map(e=><JournalRow key={e.id} event={e} me={me}/>)}</div>:<div className="paper"><p>В этом периоде нет подходящих действий.</p><Link to="/today">Перейти к быстрым отметкам</Link></div>}
      {!!events.data?.total&&<div className={styles.pagination}><Button variant="light" disabled={page===0} onClick={()=>setPage(x=>x-1)}>Назад</Button><span className="meta">{page*50+1}–{Math.min((page+1)*50,events.data.total)} из {events.data.total}</span><Button variant="light" disabled={(page+1)*50>=events.data.total} onClick={()=>setPage(x=>x+1)}>Дальше</Button></div>}
    </section>
    <section><h2 className={styles.heading}>Отдельно — экстра</h2><p className="meta">Дополнительная забота не входит в основной процент.</p>{extras.isError?<ErrorNotice error={extras.error}/>:extras.data?<div className="paper"><p>{extras.data.count} дополнительных действий · {extras.data.unrated} без согласованного веса</p><p>{members.map(m=>`${m.name}: ${pointsLabel((extras.data?.score_units[String(m.id)]??0)/10000)}`).join(' · ')}</p>{extraFinanceTotal>0 && <p className="meta">Указанные суммы экстра: {money(extras.data.amount_minor)} · сумма есть у {extras.data.finance?.with_amount ?? extras.data.items.filter(e=>e.kind_snapshot==='finance'&&e.amount_minor!=null).length} из {extraFinanceTotal} финансовых действий.</p>}</div>:<Loader/>}</section>
  </>;
}
