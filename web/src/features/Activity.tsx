import { useState } from 'react';
import { Button, Loader } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, NavLink } from 'react-router-dom';
import { ArrowUpRight, Check, ChevronRight, Flame, Heart, PackageCheck, Sparkles, Trophy } from 'lucide-react';
import { api, getError, json, money, type EventItem, type Me } from '../lib/api';

export const reactionKinds = [
  ['pleasant', Heart, 'Было приятно'],
  ['helped', PackageCheck, 'Очень выручил'],
  ['special', Sparkles, 'Особенный момент'],
] as const;

export function performerNames(event: EventItem, me: Me) {
  const shares = Array.isArray(event.allocations) ? event.allocations : Object.entries(event.allocations ?? {}).map(([id, share]) => ({ user_id: Number(id), share_bps: share }));
  const people = [me.user, ...(me.partner ? [me.partner] : [])];
  return shares.filter(s => s.share_bps > 0).map(s => people.find(p => p.id === s.user_id)?.name ?? 'Участник');
}

export function Performer({ event, me }: { event: EventItem; me: Me }) {
  const names = performerNames(event, me);
  return <div className="performer"><span className="personAvatar" aria-hidden="true">{names.map(n => n[0]).join('')}</span><span><span className="meta">{event.kind_snapshot === 'finance' ? 'Оплата' : 'Выполнено'}{names.length > 1 ? ' вместе' : ''}</span><strong>{names.join(' и ') || 'Исполнитель не указан'}</strong></span></div>;
}

export function Reactions({ event, me }: { event: EventItem; me: Me }) {
  const qc = useQueryClient();
  const mine = event.reactions?.find(r => r.user_id === me.user.id)?.kind;
  const mutation = useMutation({
    mutationFn: (kind: string) => api(`/events/${event.id}/reaction/me`, { method: mine === kind ? 'DELETE' : 'PUT', ...(mine === kind ? {} : { body: json({ kind }) }) }),
    onSuccess: () => { for (const key of ['events', 'event', 'extras', 'activity', 'tasks', 'agenda']) void qc.invalidateQueries({ queryKey: [key] }); },
  });
  return <>
    <div className="reacts" role="group" aria-label="Благодарности за действие">
      {reactionKinds.map(([kind, Icon, label]) => {
        const reactions = event.reactions?.filter(r => r.kind === kind) ?? [];
        const names = reactions.map(r => [me.user, me.partner].find(p => p?.id === r.user_id)?.name).filter(Boolean).join(', ');
        return <button key={kind} type="button" title={names ? `${label} · ${names}` : label} aria-pressed={mine === kind} className={mine === kind ? 'on' : ''} disabled={mutation.isPending || !!event.deleted_at} onClick={() => mutation.mutate(kind)}><Icon size={17}/><span>{kind === 'pleasant' ? 'Спасибо' : kind === 'helped' ? 'Выручил' : 'Супер'}</span>{reactions.length > 0 && <b>{reactions.length}</b>}</button>;
      })}
    </div>
    {event.reactions?.length ? <p className="meta reactionNames">{event.reactions.map(r => `${[me.user, me.partner].find(p => p?.id === r.user_id)?.name ?? 'Участник'}: ${reactionKinds.find(([kind]) => kind === r.kind)?.[2]}`).join(' · ')}</p> : null}
    {mutation.isError && <p className="error" role="alert">{getError(mutation.error)}</p>}
  </>;
}

type FeedItem = { id: number; kind: string; sender: { id: number; name: string }; event: EventItem; created_at: string; incoming: boolean; unread: boolean };
type Feed = { items: FeedItem[]; unread: number; total: number; through: string };
export function useThanks() {
  return useQuery({ queryKey: ['activity', 'reactions', 0], queryFn: () => api<Feed>('/activity/reactions?limit=20') });
}
export function ThanksPreview() {
  const q = useThanks();
  if (!q.data?.unread) return null;
  const first = q.data.items.find(i => i.unread);
  return <Link to="/activity" className="thanksPreview"><Heart size={23}/><span><strong>Вашу заботу заметили</strong><span>{first ? `${first.sender.name} · «${first.event.title_snapshot}»` : 'Для вас есть новые благодарности'}</span></span><span className="countBadge">{q.data.unread}</span><ArrowUpRight size={18}/></Link>;
}
export function ThanksFeed({ me, compact = false }: { me: Me; compact?: boolean }) {
  const [page, setPage] = useState(0);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['activity', 'reactions', page], queryFn: () => api<Feed>(`/activity/reactions?limit=20&offset=${page * 20}`) });
  const seen = useMutation({ mutationFn: () => api('/activity/reactions/seen', { method: 'POST', body: json({ through: q.data!.through }) }), onSuccess: () => void qc.invalidateQueries({ queryKey: ['activity', 'reactions'] }) });
  return <section className="thanksSection">
    <div className="sectionHead"><h2>Спасибо друг другу</h2>{compact && <Link to="/activity">Вся лента <ArrowUpRight size={15}/></Link>}</div>
    <div className="paper thanksFeed">
      {q.isLoading && <Loader size="sm" aria-label="Загрузка благодарностей"/>}
      {q.isError && <p role="alert" className="error">{getError(q.error)}</p>}
      {q.data?.items.length === 0 && <div className="thanksEmpty"><Heart size={28}/><h3>Дела становятся заботой</h3><p>Поблагодарите друг друга за выполненное дело. Здесь останутся ваши «спасибо».</p><Link to="/contribution">Выбрать дело в журнале <ArrowUpRight size={16}/></Link></div>}
      {(compact ? q.data?.items.slice(0, 3) : q.data?.items)?.map(item => {
        const [, Icon, label] = reactionKinds.find(([kind]) => kind === item.kind) ?? reactionKinds[0];
        const recipients = performerNames(item.event, me);
        return <article className={`thanksItem ${item.unread ? 'unread' : ''}`} key={item.id}>
          <div className="thanksIcon"><Icon size={21}/></div><div className="rowBody">
            <div className="thanksSender"><strong>{item.sender.name}</strong>{item.unread && <span className="newBadge">Новое</span>}</div>
            <p>{item.incoming ? 'Вам: ' : `Кому: ${recipients.join(' и ')}. `}<strong>{label}</strong></p>
            <Link to={`/events/${item.event.id}`}>За «{item.event.title_snapshot || item.event.title}» <ArrowUpRight size={14}/></Link>
            <time className="meta" dateTime={item.created_at}>{new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }).format(new Date(item.created_at))}</time>
          </div>
        </article>;
      })}
      {!compact && !!q.data?.unread && <Button variant="light" fullWidth mt="md" onClick={() => seen.mutate()} loading={seen.isPending} leftSection={<Check size={17}/>}>Прочитано · {q.data.unread}</Button>}
      {seen.isError && <p role="alert" className="error">{getError(seen.error)}</p>}
      {!compact && q.data && q.data.total > 20 && <div className="feedPagination"><Button variant="subtle" disabled={!page} onClick={() => setPage(p => p - 1)}>Назад</Button><span>{page + 1} / {Math.ceil(q.data.total / 20)}</span><Button variant="subtle" disabled={(page + 1) * 20 >= q.data.total} onClick={() => setPage(p => p + 1)}>Далее</Button></div>}
    </div>
  </section>;
}

type Progress = { streak: number; best_streak: number; total: number; today_done: boolean; week: { date: string; done: boolean }[]; achievements: { id: string; title: string; description: string; value: number; target: number; unlocked: boolean }[] };
export function ProgressPanel({ expanded = false }: { expanded?: boolean }) {
  const q = useQuery({ queryKey: ['activity', 'progress'], queryFn: () => api<Progress>('/activity/progress') });
  if (q.isError) return <p role="alert" className="error">{getError(q.error)}</p>;
  if (!q.data) return null;
  const p = q.data;
  const dayWord = p.streak % 10 === 1 && p.streak % 100 !== 11 ? 'день' : [2, 3, 4].includes(p.streak % 10) && ![12, 13, 14].includes(p.streak % 100) ? 'дня' : 'дней';
  return <section className="progressSection" aria-label="Мой ритм">
    <div className="rhythm"><div className="rhythmTitle"><Flame size={23}/><div><strong>{p.streak ? `${p.streak} ${dayWord} подряд` : 'В своём ритме'}</strong><span>{p.today_done ? 'Сегодня уже есть повод гордиться собой' : 'Одно дело сегодня — шаг к привычке'}</span></div></div>
      <div className="weekDays" aria-label="Выполненные дела за последние семь дней">{p.week.map(d => <div key={d.date} className={d.done ? 'done' : ''} title={d.date} aria-label={`${d.date}: ${d.done ? 'выполнено' : 'нет отметок'}`}><span>{new Intl.DateTimeFormat('ru-RU', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d.date}T12:00:00Z`))}</span><span className="dayMark">{d.done ? <Check size={15}/> : new Date(`${d.date}T12:00:00Z`).getUTCDate()}</span></div>)}</div>
      {!expanded && <Link to="/activity" className="achievementLink"><Trophy size={17}/>{p.achievements.filter(a => a.unlocked).length} / {p.achievements.length}<span className="srOnly"> достижений</span><ArrowUpRight size={16}/></Link>}
    </div>
    {expanded && <><div className="sectionHead"><h2>Ваши достижения</h2><span className="meta">Лучшая серия: {p.best_streak}</span></div><div className="achievements">{p.achievements.map(a => <article className={`achievement ${a.unlocked ? 'unlocked' : ''}`} key={a.id}><Trophy size={23}/><div><h3>{a.title}</h3><p>{a.description}</p><progress max={a.target} value={a.value} aria-label={a.title}/><span>{a.unlocked ? 'Получено' : `${a.value} из ${a.target}`}</span></div>{a.unlocked && <Check size={18}/>}</article>)}</div><p className="meta">Серия учитывает дни с вашим вкладом по московскому времени. Достижения считаются по действующим записям; отменённые дела и удалённые реакции не учитываются.</p></>}
  </section>;
}

export function EventRow({ event, me }: { event: EventItem; me: Me }) {
  return <article className="row eventRow"><div className="rowBody">
    <Performer event={event} me={me}/>
    <NavLink className="eventLink" to={`/events/${event.id}`}><span className="rowTitle">{event.title_snapshot || event.title}</span><ChevronRight size={18}/></NavLink>
    <div className="meta">{event.occurred_on}{event.amount_minor != null && <> · {money(event.amount_minor)}</>}</div>
    <Reactions event={event} me={me}/>
  </div></article>;
}
