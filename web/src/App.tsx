import { Component, lazy, Suspense, useEffect, useRef, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import {
  ActionIcon,
  Avatar,
  Button,
  Group,
  NativeSelect,
  PasswordInput,
  Switch,
  Tabs,
  TextInput,
  Textarea,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { QueryClient, useMutation, useQuery } from "@tanstack/react-query";
import {
  Check,
  CirclePlus,
  ClipboardList,
  Heart,
  Home,
  MoreHorizontal,
  Pencil,
  Plus,
  ReceiptRussianRuble,
  RotateCcw,
  Search,
  ShoppingBasket,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import brand from "../../config/brand.json";
import {
  api,
  getError,
  json,
  money,
  setCsrf,
  today,
  uuid,
  type ApiError,
  type Category,
  type EventItem,
  type List,
  type Me,
  type Preset,
  type Report,
  type Task,
} from "./lib/api";
import {
  EventRow,
  Performer,
  Reactions,
  ThanksFeed,
  ThanksPreview,
  ProgressPanel,
} from "./features/Activity";
import { ReportCoverage, pointsLabel } from "./features/ReportCoverage";
import { periodBounds, shiftDay } from "./features/periods";
import { openTodayTasks, todayTaskWindow, type AgendaItem } from "./features/todayTasks";
import DeferredDrawer, { DrawerSelect } from "./features/DeferredDrawer";
import taskStyles from "./features/Tasks.module.css";
import StarterPicker from "./features/StarterPicker";
import {
  allocationLabel,
  PresetActions,
  usePresetActions,
  useQuickMark,
} from "./features/PresetActions";
import { useRegisterSW } from "virtual:pwa-register/react";
import { allPages } from "./lib/paginate";
import { safeReturnPath } from "./lib/returnPath";
import {
  SessionDraftContext,
  useActiveDraft,
  useRestoredDraft,
  useSessionDraft,
} from "./lib/sessionDraft";
import { qk, useInvalidate } from "./lib/queries";
import { Empty, ErrorBox, Loading, PageHead, Section } from "./features/Screen";

const OneOff = lazy(() => import("./features/OneOff"));
const PresetEditor = lazy(() => import("./features/PresetEditor"));
const Shopping = lazy(() => import("./features/Shopping"));
const EventDetail = lazy(() => import("./features/EventDetail"));
const Us = lazy(() => import("./features/Us"));
const Contribution = lazy(() => import("./features/Contribution"));
const ProposalRoute = lazy(() => import("./features/ProposalRoute"));

const nav = [
  ["/today", "Сегодня", Home],
  ["/tasks", "Дела", ClipboardList],
  ["/shopping", "Покупки", ShoppingBasket],
  ["/contribution", "Вклад", ReceiptRussianRuble],
  ["/us", "Мы", Users],
] as const;
let unauthorizedTransition = false;
const dateLong = () =>
  new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Europe/Moscow",
  }).format(new Date());

export default function App({ queryClient }: { queryClient: QueryClient }) {
  const [online, setOnline] = useState(navigator.onLine);
  const [authExpired, setAuthExpired] = useState(false);
  const navigate = useNavigate();
  const unauthorizedHandled = useRef(false);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({ immediate: true });
  const updatePrompt = needRefresh ? (
    <div
      className="offline"
      style={{
        top: "auto",
        bottom: "calc(82px + env(safe-area-inset-bottom))",
        borderRadius: 12,
        width: "min(92vw,430px)",
      }}
      role="status"
    >
      Доступна новая версия{" "}
      <Button
        size="compact-xs"
        ml="xs"
        onClick={() => void updateServiceWorker(true)}
      >
        Обновить
      </Button>
      <Button
        size="compact-xs"
        variant="subtle"
        color="gray"
        onClick={() => setNeedRefresh(false)}
      >
        Позже
      </Button>
    </div>
  ) : null;
  const withUpdate = (node: React.ReactNode) => (
    <>
      {updatePrompt}
      {node}
    </>
  );
  const routeLocation = useLocation();
  const setup = useQuery({
    queryKey: ["setup"],
    queryFn: () => api<{ setup_required: boolean }>("/setup/status"),
    retry: 1,
  });
  const me = useQuery({
    queryKey: qk.me,
    queryFn: async () => {
      const x = await api<Me>("/auth/me");
      unauthorizedTransition = false;
      setCsrf(x.csrf_token);
      return x;
    },
    enabled:
      setup.data?.setup_required === false &&
      routeLocation.pathname !== "/login" &&
      !routeLocation.pathname.startsWith("/join") &&
      !authExpired,
    retry: false,
  });
  const returnTo = `${routeLocation.pathname}${routeLocation.search}`;
  const drafts = useSessionDraft(authExpired ? undefined : me.data, returnTo);
  useEffect(() => {
    const on = () => setOnline(true),
      off = () => setOnline(false),
      unauth = () => {
        if (
          routeLocation.pathname === "/login" ||
          routeLocation.pathname.startsWith("/join")
        )
          return;
        if (unauthorizedHandled.current || unauthorizedTransition) return;
        unauthorizedHandled.current = true;
        unauthorizedTransition = true;
        drafts.interrupt();
        setAuthExpired(true);
        setCsrf();
        void queryClient.cancelQueries();
        queryClient.removeQueries({
          predicate: (q) => q.queryKey[0] !== "setup",
        });
        navigate(`/login?returnTo=${encodeURIComponent(returnTo)}`, {
          replace: true,
        });
      };
    addEventListener("online", on);
    addEventListener("offline", off);
    addEventListener("ladno:unauthorized", unauth);
    return () => {
      removeEventListener("online", on);
      removeEventListener("offline", off);
      removeEventListener("ladno:unauthorized", unauth);
    };
  }, [navigate, queryClient, routeLocation.pathname, returnTo, drafts.interrupt]);
  useEffect(() => {
    document.title = `${brand.displayName} — ${brand.description}`;
  }, []);
  if (setup.isLoading) return withUpdate(<Loading />);
  if (setup.isError && !setup.data)
    return withUpdate(
      <div className="auth">
        <div className="authBox">
          <ErrorBox error={setup.error} />
          <Button mt="md" onClick={() => setup.refetch()}>
            Повторить
          </Button>
        </div>
      </div>,
    );
  if (setup.data?.setup_required)
    return withUpdate(
      <Routes>
        <Route path="*" element={<Setup />} />
      </Routes>,
    );
  if (routeLocation.pathname === "/login") {
    if (!authExpired && me.data) return withUpdate(<Navigate to="/today" replace />);
    function resume(path: string) {
      // Require fresh /auth/me before rendering any interrupted form.
      queryClient.clear();
      unauthorizedHandled.current = false;
      setAuthExpired(false);
      navigate(path, { replace: true });
    }
    return withUpdate(<Login resume={drafts.pending ? resume : undefined} />);
  }
  if (routeLocation.pathname.startsWith("/join")) return withUpdate(<Join key={routeLocation.hash} />);
  if (me.isLoading) return withUpdate(<Loading />);
  if (!me.data) return withUpdate(<Login />);
  return (
    <>
      {updatePrompt}
      {!online && (
        <div className="offline">
          <WifiOff size={14} /> Нет связи с сервером
        </div>
      )}
      <SessionDraftContext.Provider value={drafts}>
        <Shell key={`${me.data.household.id}:${me.data.user.id}`} me={me.data} />
      </SessionDraftContext.Provider>
    </>
  );
}
function Setup() {
  const [form, setForm] = useState({
    bootstrap_token: "",
    household_name: "",
    name: "",
    login: "",
    password: "",
  });
  const m = useMutation({
    mutationFn: () => api("/setup", { method: "POST", body: json(form) }),
    onSuccess: () => location.assign("/today"),
  });
  return (
    <AuthFrame note="Начнём с вашего общего пространства">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <TextInput
          required
          label="Токен первого запуска"
          value={form.bootstrap_token}
          onChange={(e) =>
            setForm({ ...form, bootstrap_token: e.currentTarget.value })
          }
        />
        <TextInput
          required
          label="Название пространства"
          placeholder="Наш дом"
          value={form.household_name}
          onChange={(e) =>
            setForm({ ...form, household_name: e.currentTarget.value })
          }
        />
        <TextInput
          required
          label="Ваше имя"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.currentTarget.value })}
        />
        <TextInput
          required
          label="Логин"
          autoComplete="username"
          value={form.login}
          onChange={(e) => setForm({ ...form, login: e.currentTarget.value })}
        />
        <PasswordInput
          required
          minLength={12}
          label="Пароль"
          description="Не меньше 12 символов"
          autoComplete="new-password"
          value={form.password}
          onChange={(e) =>
            setForm({ ...form, password: e.currentTarget.value })
          }
        />
        {m.isError && <ErrorBox error={m.error} />}
        <Button type="submit" size="lg" loading={m.isPending}>
          Создать пространство
        </Button>
      </form>
    </AuthFrame>
  );
}
function Login({ resume }: { resume?: (path: string) => void }) {
  const [form, setForm] = useState({ login: "", password: "" });
  const route = useLocation();
  const requested = new URLSearchParams(route.search).get("returnTo");
  const returnTo = safeReturnPath(requested, window.location.origin);
  const m = useMutation({
    mutationFn: () => api("/auth/login", { method: "POST", body: json(form) }),
    onSuccess: () => {
      unauthorizedTransition = false;
      if (resume) resume(returnTo);
      else location.assign(returnTo);
    },
  });
  return (
    <AuthFrame note="Вход">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        {requested && (
          <div className="notice" role="status">
            {resume
              ? "Войдите в тот же аккаунт, чтобы вернуться к черновику. Не обновляйте страницу."
              : "Войдите снова, чтобы продолжить работу."}
          </div>
        )}
        <TextInput
          required
          label="Логин"
          autoComplete="username"
          value={form.login}
          onChange={(e) => setForm({ ...form, login: e.currentTarget.value })}
        />
        <PasswordInput
          required
          label="Пароль"
          autoComplete="current-password"
          value={form.password}
          onChange={(e) =>
            setForm({ ...form, password: e.currentTarget.value })
          }
        />
        {m.isError && <ErrorBox error={m.error} />}
        <Button type="submit" size="lg" loading={m.isPending}>
          Войти
        </Button>
      </form>
    </AuthFrame>
  );
}
function Join() {
  const token = new URLSearchParams(location.hash.slice(1)).get("token")?.trim();
  const [form, setForm] = useState({
    token,
    name: "",
    login: "",
    password: "",
  });
  const m = useMutation<unknown, ApiError>({
    mutationFn: () =>
      api("/invitations/accept", { method: "POST", body: json(form) }),
    onSuccess: () => location.assign("/today"),
  });
  const code = m.error?.code;
  if (!token || code === "invite_invalid" || code === "household_full") {
    return (
      <AuthFrame note={!token ? "Ссылка неполная" : getError(m.error)}>
        {code !== "household_full" && <p>Попросите партнёра создать новую ссылку в разделе «Мы».</p>}
        <p>Уже есть аккаунт?</p>
        <Button component={NavLink} to="/login" fullWidth>Войти</Button>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame note="Присоединиться к пространству">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <TextInput
          required
          label="Ваше имя"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.currentTarget.value })}
        />
        <TextInput
          required
          label="Логин"
          value={form.login}
          onChange={(e) => setForm({ ...form, login: e.currentTarget.value })}
        />
        <PasswordInput
          required
          minLength={12}
          maxLength={256}
          label="Пароль"
          description="Не меньше 12 символов"
          autoComplete="new-password"
          value={form.password}
          onChange={(e) =>
            setForm({ ...form, password: e.currentTarget.value })
          }
        />
        {m.isError && <ErrorBox error={m.error} />}
        <Button type="submit" size="lg" loading={m.isPending}>
          Присоединиться
        </Button>
      </form>
    </AuthFrame>
  );
}
function AuthFrame({
  note,
  children,
}: {
  note: string;
  children: React.ReactNode;
}) {
  return (
    <main className="auth">
      <div className="authBox">
        <div className="authLogo">{brand.displayName}</div>
        <h1 className="authNote">{note}</h1>
        <div className="paper">{children}</div>
      </div>
    </main>
  );
}
// Keep navigation and the session draft provider mounted if a split bundle fails.
class ScreenBoundary extends Component<{ children: React.ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="paper" role="alert">
        <p>Не удалось открыть раздел. Проверьте соединение и перезагрузите страницу или выберите другой раздел.</p>
        <Button onClick={() => window.location.reload()}>Перезагрузить страницу</Button>
      </div>
    );
  }
}

function Shell({ me }: { me: Me }) {
  const { pathname } = useLocation();
  return (
    <div className="shell">
      {me.demo && <div className="demoBadge">Демо · данные вымышлены</div>}
      <aside className="side">
        <div className="brand">{brand.displayName}</div>
        <div className="hand">{brand.description}</div>
        <nav className="sideNav">
          {nav.map(([to, label, I]) => (
            <NavItem key={to} to={to} label={label} I={I} />
          ))}
        </nav>
      </aside>
      <main className="main">
        <ScreenBoundary key={pathname}>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/today" element={<Today me={me} />} />
            <Route path="/activity" element={<><PageHead title="Спасибо" subtitle="Ваши дела замечают. Ваша забота важна." action={<NavLink to="/today">На сегодня</NavLink>} /><ThanksFeed me={me} /><ProgressPanel expanded /></>} />
            <Route path="/tasks" element={<Tasks me={me} />} />
            <Route path="/presets/new" element={<PresetEditor me={me} />} />
            <Route path="/presets/:id" element={<PresetEditor me={me} />} />
            <Route path="/shopping" element={<Shopping me={me} />} />
            <Route path="/contribution" element={<Contribution me={me} />} />
            <Route path="/events/:id" element={<EventDetail me={me} />} />
            <Route path="/events/new" element={<OneOff me={me} />} />
            <Route path="/proposals/:id" element={<ProposalRoute />} />
            <Route path="/us" element={<Us me={me} />} />
            <Route path="*" element={<Navigate to="/today" replace />} />
          </Routes>
        </Suspense>
        </ScreenBoundary>
      </main>
      <nav className="bottomNav" aria-label="Основные разделы">
        {nav.map(([to, label, I]) => (
          <NavItem key={to} to={to} label={label} I={I} />
        ))}
      </nav>
    </div>
  );
}
function NavItem({
  to,
  label,
  I,
}: {
  to: string;
  label: string;
  I: typeof Home;
}) {
  return (
    <NavLink
      className={({ isActive }) => `navItem ${isActive ? "active" : ""}`}
      to={to}
    >
      <I size={21} />
      <span>{label}</span>
    </NavLink>
  );
}

function nextDate(value: string) {
  const d = new Date(`${value}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
function Today({ me }: { me: Me }) {
  const nav = useNavigate();
  const { quick, lastQuick, undoQuick } = useQuickMark();
  const presets = useQuery({
    queryKey: ["presets", "favorites"],
    queryFn: () => allPages<Preset>("/presets"),
  });
  const events = useQuery({
    queryKey: qk.events,
    queryFn: () => api<List<EventItem>>("/events?limit=6"),
  });
  const range = todayTaskWindow();
  const agenda = useQuery({
    queryKey: ["agenda", range.from, range.to],
    queryFn: () => api<List<AgendaItem>>(`/agenda?from=${range.from}&to=${range.to}`),
  });
  const planned = useQuery({ queryKey: ["tasks", "today"], queryFn: () => allPages<Task>("/tasks") });
  const fav = (presets.data?.items || [])
    .filter((p) => p.favorite)
    .sort(
      (a, b) =>
        ((a as Preset & { favorite_position?: number }).favorite_position ??
          0) -
        ((b as Preset & { favorite_position?: number }).favorite_position ?? 0),
    )
    .slice(0, 4);
  const tasks = openTodayTasks(planned.data?.items ?? [], agenda.data?.items ?? [], range);
  return (
    <>
      <PageHead
        title="Сегодня"
        subtitle={dateLong()}
        action={
          <Group gap="sm"><NavLink to="/activity" className="thanksNav"><Heart size={18} />Спасибо</NavLink><button
            className="avatarPair"
            onClick={() => nav("/us")}
            style={{ border: 0, background: "none" }}
          >
            <Avatar color="forest">{me.user.name[0]}</Avatar>
            {me.partner && <Avatar color="pink">{me.partner.name[0]}</Avatar>}
            <span className="srOnly">Открыть раздел Мы</span>
          </button></Group>
        }
      />
      <ThanksPreview />
      <ProgressPanel />
      {lastQuick && (
        <div role="status" className="notice completionToast" key={lastQuick.event.id}>
          <Group justify="space-between">
            <span><Check size={20} /> «{lastQuick.preset.title}» отмечено. Ещё одно дело позади!</span>
            <Group gap="xs">
              <Button
                size="compact-xs"
                variant="subtle"
                disabled={quick.isPending}
                onClick={() => quick.mutate({ preset: lastQuick.preset, intent: "standalone" })}
              >
                Отметить ещё раз
              </Button>
              <Button
                size="compact-xs"
                variant="subtle"
                color="red"
                loading={undoQuick.isPending}
                onClick={() => undoQuick.mutate()}
              >
                Отменить
              </Button>
            </Group>
          </Group>
        </div>
      )}
      <div className="desktopGrid">
        <div>
          <Section
            title="Быстрые отметки"
            link={<NavLink to="/tasks?tab=presets">Все действия</NavLink>}
          >
            {presets.isLoading ? (
              <Loading />
            ) : presets.isError ? (
              <ErrorBox error={presets.error} />
            ) : fav.length ? (
              <div className="quickGrid">
                {fav.map((p) => (
                  <div className="paper quick" key={p.id}>
                    <button
                      className="quickMain"
                      disabled={quick.isPending}
                      onClick={() => quick.mutate({ preset: p, intent: "quick" })}
                    >
                      <div className="quickTitle">
                        <span className="srOnly">Отметить: </span>{p.title}
                      </div>
                      <div className="quickMeta">
                        {p.unit}
                        {p.amount_minor != null && (
                          <> · {money(p.amount_minor)}</>
                        )}
                      </div>
                      <div className="quickMeta">{allocationLabel(p, me)}</div>
                    </button>
                    <button
                      className="detailBtn"
                      aria-label={`Подробнее: ${p.title}`}
                      onClick={() => nav(`/presets/${p.id}`)}
                    >
                      <MoreHorizontal size={19} />
                    </button>
                    <Check className="checkMark" size={23} />
                  </div>
                ))}
              </div>
            ) : presets.data?.items.length ? (
              <div className="paper">
                <p>Выберите до четырёх дел для быстрой отметки. Ваш выбор виден только вам.</p>
                <Button component={NavLink} to="/tasks?tab=presets" fullWidth>
                  Выбрать из общих действий
                </Button>
              </div>
            ) : null}
            {presets.data && <StarterPicker presets={presets.data.items} me={me} />}
            {quick.isError && (
              <div className="form">
                <ErrorBox error={quick.error} />
                {quick.variables && (
                  <Button
                    variant="light"
                    onClick={() => quick.mutate(quick.variables)}
                  >
                    Повторить отправку
                  </Button>
                )}
              </div>
            )}
            <Button
              component={NavLink}
              to="/events/new"
              variant="subtle"
              fullWidth
              mt="sm"
              leftSection={<CirclePlus size={18} />}
            >
              Записать разовое действие
            </Button>
          </Section>
          <Section
            title="На сегодня"
            link={
              <NavLink to="/tasks?period=today">
                Все дела{tasks.length ? ` · ${tasks.length}` : ""}
              </NavLink>
            }
          >
            {tasks.length ? (
              <div className="paper list">
                {tasks.slice(0, 3).map((t) => "id" in t ? (
                  <TaskRow key={t.id} task={t} me={me} />
                ) : (
                  <AgendaRow key={`${t.preset.id}-${t.due_date}`} item={t} me={me} />
                ))}
              </div>
            ) : (
              <Empty
                title="Сегодня свободно"
                text="Можно заняться тем, на что обычно не хватает времени."
              />
            )}
          </Section>
        </div>
        <div>
          <ThanksFeed me={me} compact />
          <Section
            title="Последние действия"
            link={<NavLink to="/contribution#journal">Открыть журнал</NavLink>}
          >
            {events.data?.items?.length ? (
              <div className="paper list">
                {events.data.items.map((e) => (
                  <EventRow key={e.id} event={e} me={me} />
                ))}
              </div>
            ) : (
              <Empty
                title="Пока тихо"
                text="Первое отмеченное действие появится здесь."
              />
            )}
          </Section>
          <MonthSummary />
        </div>
      </div>
    </>
  );
}
function MonthSummary() {
  const { from, to } = periodBounds("month", today(), 0, "", "");
  const q = useQuery({
    queryKey: ["report", "month", from, to],
    queryFn: () =>
      api<Report>(`/reports/contribution?from=${from}&to=${to}&view=agreed`),
  });
  if (!q.data) return null;
  return (
    <Section
      title="Этот месяц"
      link={<NavLink to="/contribution">Подробнее</NavLink>}
    >
      <Balance report={q.data} />
    </Section>
  );
}
function TaskRow({ task, me }: { task: Task; me: Me }) {
  const inv = useInvalidate(qk.tasks, ["agenda"], qk.events);
  const idempotencyKey = useRef(uuid());
  const [editOpen, editCtl] = useDisclosure(false);
  const [due, setDue] = useState(task.due_date || ""),
    [note, setNote] = useState(task.note || ""),
    [assignee, setAssignee] = useState(String(task.assignee || "any"));
  const done = useMutation({
    mutationFn: () =>
      api(`/tasks/${task.id}/complete`, {
        method: "POST",
        body: json({
          expected_version: task.version,
          use_defaults: true,
          intent: "quick",
          idempotency_key: idempotencyKey.current,
        }),
      }),
    onSuccess: inv,
  });
  const status = useMutation({
    mutationFn: (action: "skip" | "reopen") =>
      api(`/tasks/${task.id}/${action}`, {
        method: "POST",
        body: json({
          expected_version: task.version,
          reason: action === "skip" ? "Пропущено в списке" : undefined,
        }),
      }),
    onSuccess: inv,
  });
  const edit = useMutation({
    mutationFn: () =>
      api(`/tasks/${task.id}`, {
        method: "PATCH",
        body: json({
          due_date: due || null,
          note,
          assignee: assignee === "any" ? "any" : Number(assignee),
          expected_version: task.version,
        }),
      }),
    onSuccess: () => {
      inv();
      editCtl.close();
    },
  });
  return (
    <div className="row">
      {task.status === "open" ? (
        <ActionIcon
          variant="light"
          color="forest"
          size="lg"
          aria-label={`Готово: ${task.title || task.preset?.title}`}
          loading={done.isPending}
          onClick={() => done.mutate()}
        >
          <Check size={20} />
        </ActionIcon>
      ) : task.status === "skipped" ? (
        <ActionIcon
          variant="light"
          color="forest"
          aria-label={`Вернуть: ${task.title || task.preset?.title}`}
          onClick={() => status.mutate("reopen")}
        >
          <RotateCcw size={18} />
        </ActionIcon>
      ) : (
        <ActionIcon
          variant="light"
          color="forest"
          aria-label="Выполнено"
          disabled
        >
          <Check size={18} />
        </ActionIcon>
      )}
      <div className="rowBody">
        <div className="rowTitle">{task.title || task.preset?.title}</div>
        <div className="meta">{task.due_date || "Без даты"}{task.status === "open" && ` · Ответственный: ${[me.user, me.partner].find(p => p && String(p.id) === String(task.assignee))?.name || "Любой"}`}</div>
        {task.status === "done" && task.completion && <><Performer event={task.completion} me={me}/><Reactions event={task.completion} me={me}/></>}
        {task.status === "done" && !task.completion && <div className="meta">Исполнитель не указан</div>}
        {done.isError && <ErrorBox error={done.error} />}
      </div>
      {task.status === "open" && (
        <>
          <ActionIcon
            variant="subtle"
            color="forest"
            aria-label={`Изменить задачу: ${task.title || task.preset?.title}`}
            onClick={editCtl.open}
          >
            <Pencil size={18} />
          </ActionIcon>
          <ActionIcon
            variant="subtle"
            color="red"
            aria-label={`Пропустить: ${task.title || task.preset?.title}`}
            onClick={() => status.mutate("skip")}
          >
            <X size={18} />
          </ActionIcon>
          <DeferredDrawer
            opened={editOpen}
            onClose={editCtl.close}
            position="bottom"
            title="Изменить задачу"
          >
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                edit.mutate();
              }}
            >
              <TextInput
                type="date"
                label="Дата"
                value={due}
                onChange={(e) => setDue(e.currentTarget.value)}
              />
              <DrawerSelect
                label="Ответственный"
                value={assignee}
                onChange={(v) => setAssignee(v || "any")}
                data={[
                  { value: "any", label: "Любой" },
                  { value: String(me.user.id), label: `Я — ${me.user.name}` },
                  ...(me.partner
                    ? [{ value: String(me.partner.id), label: me.partner.name }]
                    : []),
                ]}
              />
              <Textarea
                label="Заметка"
                value={note}
                onChange={(e) => setNote(e.currentTarget.value)}
              />
              {edit.isError && <ErrorBox error={edit.error} />}
              <Button type="submit" loading={edit.isPending}>
                Сохранить задачу
              </Button>
            </form>
          </DeferredDrawer>
        </>
      )}
    </div>
  );
}
function AgendaRow({ item, me }: { item: AgendaItem; me: Me }) {
  const inv = useInvalidate(["agenda"], qk.events);
  const key = useRef(uuid());
  const act = useMutation({
    mutationFn: (action: "complete" | "skip" | "reopen") =>
      api(`/agenda/${item.preset.id}/${item.due_date}/${action}`, {
        method: "POST",
        body: json(
          action === "complete"
            ? {
                expected_version: item.version,
                expected_preset_version: item.preset.version,
                use_defaults: true,
                intent: "quick",
                idempotency_key: key.current,
              }
            : { expected_version: item.version },
        ),
      }),
    onSuccess: inv,
  });
  return (
    <div className="row">
      <ActionIcon
        variant="light"
        color="forest"
        aria-label={
          item.status === "open"
            ? `Готово: ${item.preset.title}`
            : `Вернуть: ${item.preset.title}`
        }
        onClick={() =>
          act.mutate(item.status === "open" ? "complete" : "reopen")
        }
        disabled={item.status === "done"}
      >
        {item.status === "done" ? (
          <Check />
        ) : item.status === "skipped" ? (
          <RotateCcw />
        ) : (
          <Check />
        )}
      </ActionIcon>
      <div className="rowBody">
        <div className="rowTitle">{item.preset.title}</div>
        <div className="meta">
          {item.due_date}
          {item.status === "skipped" ? " · Пропущено" : ""}
        </div>
        {item.completion && <><Performer event={item.completion} me={me}/><Reactions event={item.completion} me={me}/></>}
        {act.isError && <ErrorBox error={act.error}/>}
      </div>
      {item.status === "open" && (
        <ActionIcon
          variant="subtle"
          color="red"
          aria-label={`Пропустить: ${item.preset.title}`}
          onClick={() => act.mutate("skip")}
        >
          <X />
        </ActionIcon>
      )}
    </div>
  );
}
function taskMatches(task: Task, filter: string) {
  if (filter === "history") return task.status !== "open";
  if (task.status !== "open") return false;
  if (filter === "today") return task.due_date === today();
  if (filter === "undated") return !task.due_date;
  if (filter === "week") {
    if (!task.due_date) return false;
    return (
      task.due_date >= today() &&
      task.due_date <
        nextDate(
          nextDate(nextDate(nextDate(nextDate(nextDate(nextDate(today())))))),
        )
    );
  }
  return true;
}
function Tasks({ me }: { me: Me }) {
  const nav = useNavigate();
  const params = new URLSearchParams(useLocation().search);
  const draft = useRestoredDraft()?.task;
  const [tab, setTab] = useState(
    !draft && params.get("tab") === "presets" ? "presets" : "tasks",
  );
  const searchInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [taskFilter, setTaskFilter] = useState("open");
  const [presetFilter, setPresetFilter] = useState("active");
  const previewRange = params.get("period") === "today" ? todayTaskWindow() : null;
  const [agendaFrom, setAgendaFrom] = useState(previewRange?.from ?? today()),
    [agendaTo, setAgendaTo] = useState(() => previewRange?.to ?? shiftDay(today(), 7));
  const tasks = useQuery({
    queryKey: qk.tasks,
    queryFn: () => allPages<Task>("/tasks"),
  });
  const presets = useQuery({
    queryKey: ["presets", "catalog"],
    queryFn: () => allPages<Preset>("/presets?include_archived=true"),
  });
  const categories = useQuery({
    queryKey: ["categories", "catalog"],
    queryFn: () => allPages<Category>("/categories?include_archived=true"),
    enabled: tab === "presets",
  });
  const agenda = useQuery({
    queryKey: ["agenda", agendaFrom, agendaTo],
    queryFn: () =>
      api<List<AgendaItem>>(`/agenda?from=${agendaFrom}&to=${agendaTo}`),
  });
  const presetActions = usePresetActions(presets.data?.items ?? []);
  const [taskOpen, taskCtl] = useDisclosure(!!draft);
  const taskFilters: Record<string, { label: string; title: string; empty: string }> = {
    open: { label: "Открытые", title: "Открытые задачи", empty: "Нет открытых задач" },
    today: { label: "Сегодня", title: "Задачи на сегодня", empty: "На сегодня задач нет" },
    week: { label: "7 дней", title: "Задачи на 7 дней", empty: "На ближайшие 7 дней задач нет" },
    undated: { label: "Без даты", title: "Задачи без даты", empty: "Нет задач без даты" },
    history: { label: "История", title: "Выполненные и пропущенные задачи", empty: "Нет выполненных или пропущенных задач" },
  };
  const presetFilters: Record<string, { label: string; title: string; empty: string }> = {
    active: { label: "Активные", title: "Активные действия", empty: "Нет активных действий" },
    base: { label: "Основные", title: "Основные действия", empty: "Нет основных действий" },
    extra: { label: "Экстра", title: "Экстра-действия", empty: "Нет экстра-действий" },
    archive: { label: "Архив", title: "Действия в архиве", empty: "Архив пуст" },
  };
  const visibleTasks = tasks.data?.items.filter((task) => taskMatches(task, taskFilter)) ?? [];
  const query = search.trim();
  const visiblePresets = presets.data?.items.filter((preset) => {
    if (Boolean(preset.archived_at) !== (presetFilter === "archive")) return false;
    if (presetFilter === "base" || presetFilter === "extra") {
      if (preset.mode !== presetFilter) return false;
    }
    if (category && String(preset.category_id) !== category) return false;
    return preset.title.toLowerCase().includes(query.toLowerCase());
  }) ?? [];
  const resetPresets = () => {
    setSearch("");
    setCategory("");
    setPresetFilter("active");
    searchInput.current?.focus();
  };
  return (
    <>
      <PageHead
        title="Дела"
        subtitle="Планы отдельно, выполненные действия отдельно"
      />
      <Tabs
        value={tab}
        onChange={(v) => setTab(v || "tasks")}
        keepMounted={false}
        classNames={{ tab: taskStyles.tab, panel: taskStyles.panel }}
      >
        <Tabs.List aria-label="Дела">
          <Tabs.Tab value="tasks">Задачи</Tabs.Tab>
          <Tabs.Tab value="presets">Сохранённые действия</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="tasks">
          <div className={taskStyles.filters} role="group" aria-label="Разовые задачи">
            {Object.entries(taskFilters).map(([value, { label }]) => (
              <button
                key={value}
                className="filter"
                aria-pressed={taskFilter === value}
                onClick={() => setTaskFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <Section title={taskFilters[taskFilter].title + (tasks.isSuccess ? ` · ${visibleTasks.length}` : "")}>
            {tasks.isLoading ? (
              <Loading />
            ) : tasks.isError ? (
              <ErrorBox error={tasks.error} />
            ) : visibleTasks.length ? (
              <div className="paper list">
                {visibleTasks.map((task) => (
                  <TaskRow key={task.id} task={task} me={me} />
                ))}
              </div>
            ) : taskFilter === "open" ? (
              <Empty title="Нет открытых задач" text="Добавьте разовую задачу кнопкой «+»." />
            ) : (
              <div className="paper" role="status">
                <div className="rowTitle">{taskFilters[taskFilter].empty}</div>
                <button className={taskStyles.reset} onClick={() => setTaskFilter("open")}>
                  Показать все открытые задачи
                </button>
              </div>
            )}
          </Section>
          <Section title="Повторения">
            <div className={taskStyles.dates} role="group" aria-label="Период повторений">
              <TextInput
                type="date"
                label="С"
                value={agendaFrom}
                onChange={(e) => setAgendaFrom(e.currentTarget.value)}
              />
              <TextInput
                type="date"
                label="До"
                min={agendaFrom}
                value={agendaTo}
                onChange={(e) => setAgendaTo(e.currentTarget.value)}
              />
            </div>
            {agenda.isLoading ? (
              <Loading />
            ) : agenda.isError ? (
              <ErrorBox error={agenda.error} />
            ) : agenda.data?.items.length ? (
              <div className="paper list">
                {agenda.data.items.map((a) => (
                  <AgendaRow key={`${a.preset.id}-${a.due_date}`} item={a} me={me} />
                ))}
              </div>
            ) : (
              <Empty
                title="За этот период повторений нет"
                text="Выберите другие даты или добавьте расписание к сохранённому действию."
              />
            )}
          </Section>
          <Button
            className="fab"
            aria-label="Добавить задачу"
            onClick={taskCtl.open}
          >
            <Plus />
          </Button>
          <TaskCreate
            opened={taskOpen}
            close={taskCtl.close}
            presets={presets.data?.items || []}
          />
        </Tabs.Panel>
        <Tabs.Panel value="presets">
          <div className={taskStyles.fields}>
            <TextInput
              ref={searchInput}
              leftSection={<Search size={18} />}
              placeholder="Найти действие"
              label="Поиск сохранённых действий"
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
            />
            <NativeSelect
              label="Категория"
              value={category}
              disabled={!categories.data}
              onChange={(e) => setCategory(e.currentTarget.value)}
            >
              <option value="">Все категории</option>
              {categories.data?.items.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </NativeSelect>
          </div>
          {categories.isError && <ErrorBox error={categories.error} />}
          <div className={taskStyles.filters} role="group" aria-label="Сохранённые действия">
            {Object.entries(presetFilters).map(([value, { label }]) => (
              <button
                key={value}
                className="filter"
                aria-pressed={presetFilter === value}
                onClick={() => setPresetFilter(value)}
              >
                {label}
              </button>
            ))}
            {(search || category || presetFilter !== "active") && (
              <button className={taskStyles.reset} onClick={resetPresets}>
                Сбросить фильтры
              </button>
            )}
          </div>
          <Section title={presetFilters[presetFilter].title + (presets.isSuccess ? ` · ${visiblePresets.length}` : "")}>
            {presets.isLoading ? (
              <Loading />
            ) : presets.isError ? (
              <ErrorBox error={presets.error} />
            ) : visiblePresets.length ? (
              <div className="paper list">
                {presetFilter !== "archive" && <div className="meta">На «Сегодня» можно закрепить до четырёх дел. Это ваш личный выбор.</div>}
                {visiblePresets.map((p) => (
                  <div className="row" key={p.id}>
                    <div className="rowBody">
                      <div className="rowTitle">{p.title}</div>
                      <div className="meta">
                        {p.unit} ·{" "}
                        {p.mode === "extra" ? "Экстра" : "Основное"} ·{" "}
                        {p.active_agreed_weight
                          ? `Вес ${p.active_agreed_weight}`
                          : "Без общего веса"}
                      </div>
                      {!p.archived_at && <PresetActions preset={p} me={me} actions={presetActions} />}
                    </div>
                    <ActionIcon
                      variant="subtle"
                      color="forest"
                      aria-label={`Изменить: ${p.title}`}
                      onClick={() => nav(`/presets/${p.id}`)}
                    >
                      <Pencil size={18} />
                    </ActionIcon>
                  </div>
                ))}
              </div>
            ) : query || category || presetFilter !== "active" || presets.data?.items.length ? (
              <div className="paper rowTitle" role="status">
                {query
                  ? `По запросу «${query}» ничего не найдено`
                  : category
                    ? "В этой категории нет подходящих действий"
                    : presetFilters[presetFilter].empty}
              </div>
            ) : (
              <Empty
                title="Сохранённых действий нет"
                text="Создайте первое, чтобы отмечать его одним нажатием."
              />
            )}
            {presets.data && <StarterPicker presets={presets.data.items} me={me} />}
          </Section>
          <Button
            className="fab"
            aria-label="Добавить сохранённое действие"
            onClick={() => nav("/presets/new")}
          >
            <Plus />
          </Button>
        </Tabs.Panel>
      </Tabs>
    </>
  );
}
function TaskCreate({
  opened,
  close,
  presets,
}: {
  opened: boolean;
  close: () => void;
  presets: Preset[];
}) {
  const draft = useRestoredDraft()?.task;
  const [preset, setPreset] = useState<string | null>(draft?.preset ?? null),
    [date, setDate] = useState(draft?.date ?? ""),
    [note, setNote] = useState(draft?.note ?? ""),
    [oneOff, setOneOff] = useState(draft?.oneOff ?? false),
    [title, setTitle] = useState(draft?.title ?? ""),
    [category, setCategory] = useState(draft?.category ?? "");
  useActiveDraft(
    opened ? { task: { preset, date, note, oneOff, title, category } } : null,
  );
  const categories = useQuery({
    queryKey: qk.categories,
    queryFn: () => allPages<Category>("/categories"),
  });
  const inv = useInvalidate(qk.tasks);
  const m = useMutation({
    mutationFn: () =>
      api("/tasks", {
        method: "POST",
        body: json({
          ...(oneOff
            ? {
                preset: {
                  title,
                  unit: "одно выполнение",
                  description: "",
                  category_id: Number(category),
                  mode: "base",
                  default_allocations: "recorder",
                },
              }
            : { preset_id: Number(preset) }),
          due_date: date || null,
          note,
          assignee: "any",
        }),
      }),
    onSuccess: () => {
      inv();
      close();
    },
  });
  return (
    <DeferredDrawer
      opened={opened}
      onClose={close}
      title="Новое дело"
      position="bottom"
      size="auto"
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Switch
          label="Новое разовое дело"
          checked={oneOff}
          onChange={(e) => setOneOff(e.currentTarget.checked)}
        />
        {oneOff ? (
          <>
            <TextInput
              required
              label="Что нужно сделать"
              value={title}
              onChange={(e) => setTitle(e.currentTarget.value)}
            />
            <DrawerSelect
              required
              label="Категория"
              value={category}
              onChange={(v) => setCategory(v || "")}
              data={(categories.data?.items || [])
                .filter((c) => !c.archived_at)
                .map((c) => ({ value: String(c.id), label: c.name }))}
            />
          </>
        ) : (
          <DrawerSelect
            required
            label="Сохранённое действие"
            data={presets.map((p) => ({ value: String(p.id), label: p.title }))}
            value={preset}
            onChange={setPreset}
          />
        )}
        <TextInput
          type="date"
          label="Когда"
          value={date}
          onChange={(e) => setDate(e.currentTarget.value)}
        />
        <Textarea
          label="Заметка"
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
        {m.isError && <ErrorBox error={m.error} />}
        <Button type="submit" size="lg" loading={m.isPending}>
          Добавить дело
        </Button>
      </form>
    </DeferredDrawer>
  );
}

function Balance({ report }: { report: Report }) {
  const [a, b] = report.members;
  if (!a || !b || a.pct == null)
    return (
      <div className="paper">
        <strong>Пока нет оценённых действий</strong>
        <ReportCoverage report={report} />
      </div>
    );
  const firstShare = `${a.pct.toFixed(1).replace(".", ",")}%`;
  const secondShare = `${b.pct?.toFixed(1).replace(".", ",")}%`;
  return (
    <div className="paper">
      <div className="balanceNames">
        <span>
          {a.name} ·{" "}
          <span className="metric">{firstShare}</span>
        </span>
        <span>
          {b.name} ·{" "}
          <span className="metric">{secondShare}</span>
        </span>
      </div>
      <div
        className="balanceBar"
        role="img"
        aria-label={`${a.name}: ${firstShare}; ${b.name}: ${secondShare}`}
      >
        <span style={{ width: `${a.pct}%` }} />
        <span style={{ width: `${b.pct}%` }} />
      </div>
      <Group justify="space-between" mt="sm">
        <span className="meta">{pointsLabel(a.points)}</span>
        <span className="meta">{pointsLabel(b.points)}</span>
      </Group>
      <ReportCoverage report={report} />
      {!!report.finance?.total && (
        <div className="meta">
          Сумма указана у {report.finance.with_amount} из {report.finance.total}{" "}
          финансовых записей: {money(report.finance.amount_minor)}
        </div>
      )}
    </div>
  );
}
