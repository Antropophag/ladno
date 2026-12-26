import { useEffect, useRef, useState } from "react";
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import {
  ActionIcon,
  Avatar,
  Button,
  Checkbox,
  Drawer,
  Group,
  Loader,
  Modal,
  NumberInput,
  PasswordInput,
  Select,
  Switch,
  Tabs,
  TextInput,
  Textarea,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import {
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Archive,
  Check,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  ClipboardList,
  Download,
  Heart,
  Home,
  MoreHorizontal,
  Pencil,
  Plus,
  ReceiptRussianRuble,
  RotateCcw,
  Search,
  Settings,
  ShoppingBasket,
  Sparkles,
  Trash2,
  UserRound,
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
  parseMoney,
  setCsrf,
  today,
  uuid,
  type Category,
  type EventItem,
  type List,
  type Me,
  type Preset,
  type Proposal,
  type Report,
  type ShoppingItem,
  type Task,
} from "./lib/api";
import { Performer, Reactions, ThanksFeed, ThanksPreview, ProgressPanel } from "./features/Activity";
import Contribution from "./features/Contribution";
import { periodBounds } from "./features/periods";
import StarterPicker from "./features/StarterPicker";
import { useRegisterSW } from "virtual:pwa-register/react";
import AllocationPicker, {
  BeneficiaryPicker,
  normalizeAllocation,
  type AllocationValue,
} from "./features/AllocationPicker";
import ProfileSettings from "./features/ProfileSettings";
import FavoriteOrder from "./features/FavoriteOrder";
import { BackfillPanel } from "./features/BackfillPanel";
import ProposalRoute from "./features/ProposalRoute";
import { allPages } from "./lib/paginate";
import { safeReturnPath } from "./lib/returnPath";

const nav = [
  ["/today", "Сегодня", Home],
  ["/tasks", "Дела", ClipboardList],
  ["/shopping", "Покупки", ShoppingBasket],
  ["/contribution", "Вклад", ReceiptRussianRuble],
  ["/us", "Мы", Users],
] as const;
let unauthorizedTransition = false;
const qk = {
  me: ["me"],
  presets: ["presets"],
  events: ["events"],
  tasks: ["tasks"],
  shopping: ["shopping"],
  categories: ["categories"],
  proposals: ["proposals"],
} as const;
const dateLong = () =>
  new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Europe/Moscow",
  }).format(new Date());
function PageHead({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <>
      <div className="topbar">
        <div className="brand">{brand.displayName}</div>
        {action}
      </div>
      <h1 className="screenTitle">{title}</h1>
      {subtitle && <p className="subtitle">{subtitle}</p>}
    </>
  );
}
function Section({
  title,
  link,
  children,
}: {
  title: string;
  link?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="sectionHead">
        <h2>{title}</h2>
        {link}
      </div>
      {children}
    </section>
  );
}
function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="paper empty">
      <Sparkles size={28} />
      <div className="rowTitle">{title}</div>
      <div className="meta">{text}</div>
    </div>
  );
}
function ErrorBox({ error }: { error: unknown }) {
  return (
    <div role="alert" className="error">
      {getError(error)}
    </div>
  );
}
function Loading() {
  return (
    <div className="empty">
      <Loader color="forest" />
      <div className="meta">Загружаем общее пространство…</div>
    </div>
  );
}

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
        setAuthExpired(true);
        setCsrf();
        void queryClient.cancelQueries();
        queryClient.removeQueries({
          predicate: (q) => q.queryKey[0] !== "setup",
        });
        const returnTo = `${routeLocation.pathname}${routeLocation.search}`;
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
  }, [navigate, queryClient, routeLocation.pathname, routeLocation.search]);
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
  if (routeLocation.pathname === "/login")
    return withUpdate(
      !authExpired && me.data ? <Navigate to="/today" replace /> : <Login />,
    );
  if (routeLocation.pathname.startsWith("/join")) return withUpdate(<Join />);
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
      <Shell me={me.data} />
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
function Login() {
  const [form, setForm] = useState({ login: "", password: "" });
  const route = useLocation();
  const requested = new URLSearchParams(route.search).get("returnTo");
  const returnTo = safeReturnPath(requested, window.location.origin);
  const m = useMutation({
    mutationFn: () => api("/auth/login", { method: "POST", body: json(form) }),
    onSuccess: () => {
      unauthorizedTransition = false;
      location.assign(returnTo);
    },
  });
  return (
    <AuthFrame note={brand.description}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        {requested && (
          <div className="notice" role="status">
            Войдите снова, чтобы продолжить работу.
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
  const token = new URLSearchParams(location.hash.slice(1)).get("token") || "";
  const [form, setForm] = useState({
    token,
    name: "",
    login: "",
    password: "",
  });
  const m = useMutation({
    mutationFn: () =>
      api("/invitations/accept", { method: "POST", body: json(form) }),
    onSuccess: () => location.assign("/today"),
  });
  return (
    <AuthFrame note="Вас ждут в общем пространстве">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        {!token && (
          <div className="error">В ссылке нет токена приглашения.</div>
        )}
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
          label="Пароль"
          value={form.password}
          onChange={(e) =>
            setForm({ ...form, password: e.currentTarget.value })
          }
        />
        {m.isError && <ErrorBox error={m.error} />}
        <Button type="submit" size="lg" disabled={!token} loading={m.isPending}>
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
        <div className="authNote">{note}</div>
        <div className="paper">{children}</div>
      </div>
    </main>
  );
}
function Shell({ me }: { me: Me }) {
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

function useInvalidate(...keys: (readonly string[])[]) {
  const qc = useQueryClient();
  return () => [...keys, ["activity"]].forEach((k) => qc.invalidateQueries({ queryKey: k }));
}
function nextDate(value: string) {
  const d = new Date(`${value}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
function allocationLabel(p: Preset, me: Me) {
  const value = normalizeAllocation(p.default_allocations);
  const verb = p.kind === "finance" ? "Финансирует" : "Выполняет";
  if (value === "recorder") return `${verb} ${me.user.name}`;
  const mine = value.find((x) => x.user_id === me.user.id)?.share_bps ?? 0;
  const partner = me.partner
    ? (value.find((x) => x.user_id === me.partner!.id)?.share_bps ?? 0)
    : 0;
  if (mine === 10000) return `${verb} ${me.user.name}`;
  if (partner === 10000 && me.partner) return `${verb} ${me.partner.name}`;
  if (mine === 5000 && partner === 5000) return "Вместе 50/50";
  if (mine !== 10000 && me.partner)
    return `Вместе ${mine / 100}/${partner / 100}`;
  return `${verb} ${me.user.name}`;
}
function Today({ me }: { me: Me }) {
  const nav = useNavigate();
  const quickKeys = useRef(new Map<string, string>());
  const [lastQuick, setLastQuick] = useState<{
    event: EventItem;
    preset: Preset;
  } | null>(null);
  const presets = useQuery({
    queryKey: ["presets", "favorites"],
    queryFn: () => allPages<Preset>("/presets"),
  });
  const events = useQuery({
    queryKey: qk.events,
    queryFn: () => api<List<EventItem>>("/events?limit=6"),
  });
  const agenda = useQuery({
    queryKey: ["agenda", today()],
    queryFn: () => api<List<AgendaItem>>(`/agenda?from=${today()}&to=${nextDate(today())}`),
  });
  const planned = useQuery({ queryKey: ["tasks", "today"], queryFn: () => allPages<Task>("/tasks") });
  const inv = useInvalidate(qk.events, qk.tasks, ["agenda"], ["report"]);
  const quick = useMutation({
    mutationFn: ({ preset, intent }: { preset: Preset; intent: "quick" | "standalone" }) => {
      const key = `${preset.id}:${intent}`;
      const idempotencyKey = quickKeys.current.get(key) || uuid();
      quickKeys.current.set(key, idempotencyKey);
      return api<EventItem>(`/events`, {
        method: "POST",
        body: json({
          preset_id: preset.id,
          expected_preset_version: preset.version,
          use_defaults: true,
          intent,
          idempotency_key: idempotencyKey,
        }),
      });
    },
    onSuccess: (event, { preset, intent }) => {
      quickKeys.current.delete(`${preset.id}:${intent}`);
      setLastQuick({ event, preset });
      inv();
    },
  });
  const undoQuick = useMutation({
    mutationFn: () =>
      api(`/events/${lastQuick!.event.id}/cancel`, {
        method: "POST",
        body: json({ expected_version: lastQuick!.event.version }),
      }),
    onSuccess: () => {
      setLastQuick(null);
      inv();
    },
  });
  const fav = (presets.data?.items || [])
    .filter((p) => p.favorite)
    .sort(
      (a, b) =>
        ((a as Preset & { favorite_position?: number }).favorite_position ??
          0) -
        ((b as Preset & { favorite_position?: number }).favorite_position ?? 0),
    )
    .slice(0, 4);
  const tasks = (planned.data?.items || []).filter(t => t.status === "open" && t.due_date === today());
  const recurring = (agenda.data?.items || []).filter(t => t.status === "open");
  return (
    <>
      <PageHead
        title="Сегодня"
        subtitle={dateLong()}
        action={
          <Group gap="sm"><NavLink to="/activity" className="thanksNav"><Heart size={18} />Спасибо</NavLink><button
            className="avatarPair"
            aria-label="Открыть раздел Мы"
            onClick={() => nav("/us")}
            style={{ border: 0, background: "none" }}
          >
            <Avatar color="forest">{me.user.name[0]}</Avatar>
            {me.partner && <Avatar color="pink">{me.partner.name[0]}</Avatar>}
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
            ) : fav.length ? (
              <div className="quickGrid">
                {fav.map((p) => (
                  <div className="paper quick" key={p.id}>
                    <button
                      className="quickMain"
                      disabled={quick.isPending}
                      onClick={() => quick.mutate({ preset: p, intent: "quick" })}
                      aria-label={`Отметить: ${p.title}`}
                    >
                      <div className="quickTitle">{p.title}</div>
                      <div className="quickMeta">
                        {p.unit}
                        {p.amount_minor != null && (
                          <> · {money(p.amount_minor)}</>
                        )}
                      </div>
                      {allocationLabel(p, me) && (
                        <div className="quickMeta">
                          {allocationLabel(p, me)}
                        </div>
                      )}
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
            ) : (
              <>
                <Empty
                  title="Здесь будут частые действия"
                  text="Добавьте сохранённое действие и отметьте его избранным."
                />
                <StarterPicker />
              </>
            )}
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
              <NavLink to="/tasks">
                Все дела{tasks.length + recurring.length ? ` · ${tasks.length + recurring.length}` : ""}
              </NavLink>
            }
          >
            {tasks.length + recurring.length ? (
              <div className="paper list">
                {tasks.slice(0, 3).map((t) => (
                  <TaskRow key={t.id} task={t} me={me} />
                ))}
                {recurring.slice(0, Math.max(0, 3 - tasks.length)).map(t => <AgendaRow key={`${t.preset.id}-${t.due_date}`} item={t} me={me} />)}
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
            link={<NavLink to="/contribution">Открыть журнал</NavLink>}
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
          <Drawer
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
              <Select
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
          </Drawer>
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
function EventRow({ event, me }: { event: EventItem; me: Me }) {
  return <article className="row eventRow"><div className="rowBody">
    <Performer event={event} me={me}/>
    <NavLink className="eventLink" to={`/events/${event.id}`}><span className="rowTitle">{event.title_snapshot || event.title}</span><ChevronRight size={18}/></NavLink>
    <div className="meta">{event.occurred_on}{event.amount_minor != null && <> · {money(event.amount_minor)}</>}</div>
    <Reactions event={event} me={me}/>
  </div></article>;
}
function OneOff({ me }: { me: Me }) {
  const nav = useNavigate();
  const categories = useQuery({
    queryKey: qk.categories,
    queryFn: () => allPages<Category>("/categories"),
  });
  const [title, setTitle] = useState(""),
    [unit, setUnit] = useState("одно выполнение"),
    [category, setCategory] = useState(""),
    [mode, setMode] = useState<"base" | "extra">("base"),
    [date, setDate] = useState(today()),
    [comment, setComment] = useState(""),
    [amount, setAmount] = useState(""),
    [allocation, setAllocation] = useState<AllocationValue>([
      { user_id: me.user.id, share_bps: 10000 },
    ]),
    [beneficiary, setBeneficiary] = useState<number | "both" | null>(null);
  const key = useRef(uuid());
  const create = useMutation({
    mutationFn: () => {
      const minor = parseMoney(amount);
      if (Number.isNaN(minor))
        throw { message: "Введите сумму с точностью до копеек" };
      const allocations =
        allocation === "recorder"
          ? [{ user_id: me.user.id, share_bps: 10000 }]
          : allocation;
      return api<EventItem>("/events", {
        method: "POST",
        body: json({
          preset: {
            title,
            unit,
            description: "",
            category_id: Number(category),
            mode,
            default_allocations: allocations,
            amount_minor: minor,
          },
          occurred_on: date,
          allocations,
          amount_minor: minor,
          beneficiary,
          comment,
          intent: "standalone",
          idempotency_key: key.current,
          use_defaults: false,
        }),
      });
    },
    onSuccess: (e) => nav(`/events/${e.id}`),
  });
  return (
    <>
      <PageHead
        title="Разовое действие"
        subtitle="Сохранится сразу в журнале"
        action={
          <ActionIcon
            variant="subtle"
            color="forest"
            aria-label="Закрыть"
            onClick={() => nav(-1)}
          >
            <X />
          </ActionIcon>
        }
      />
      <form
        className="paper form"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <TextInput
          required
          maxLength={120}
          label="Что сделано"
          value={title}
          onChange={(e) => setTitle(e.currentTarget.value)}
        />
        <TextInput
          required
          maxLength={120}
          label="Единица"
          value={unit}
          onChange={(e) => setUnit(e.currentTarget.value)}
        />
        <Select
          required
          label="Категория"
          value={category}
          onChange={(v) => setCategory(v || "")}
          data={(categories.data?.items || [])
            .filter((c) => !c.archived_at)
            .map((c) => ({ value: String(c.id), label: c.name }))}
        />
        <Select
          label="Как учитывать"
          value={mode}
          onChange={(v) => setMode((v || "base") as typeof mode)}
          data={[
            { value: "base", label: "Основное" },
            { value: "extra", label: "Экстра" },
          ]}
        />
        <TextInput
          type="date"
          max={today()}
          required
          label="Дата"
          value={date}
          onChange={(e) => setDate(e.currentTarget.value)}
        />
        <AllocationPicker
          me={me}
          value={allocation}
          onChange={setAllocation}
          kind={
            categories.data?.items.find((c) => String(c.id) === category)?.kind
          }
        />
        <BeneficiaryPicker
          me={me}
          value={beneficiary}
          onChange={setBeneficiary}
        />
        <TextInput
          label="Сумма, ₽"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.currentTarget.value)}
        />
        <Textarea
          maxLength={2000}
          label="Комментарий"
          value={comment}
          onChange={(e) => setComment(e.currentTarget.value)}
        />
        {create.isError && (
          <>
            <ErrorBox error={create.error} />
            <div className="meta">
              Повтор отправки использует тот же ключ и не создаст дубль.
            </div>
          </>
        )}
        <Button type="submit" size="lg" loading={create.isPending}>
          {create.isError ? "Повторить отправку" : "Записать действие"}
        </Button>
      </form>
    </>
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
type AgendaItem = {
  preset: Preset;
  due_date: string;
  status: "open" | "done" | "skipped";
  completion_event_id?: number | null;
  completion?: EventItem | null;
  version: number;
};
function Tasks({ me }: { me: Me }) {
  const nav = useNavigate();
  const params = new URLSearchParams(useLocation().search);
  const [tab, setTab] = useState(
    params.get("tab") === "presets" ? "presets" : "tasks",
  );
  const [search, setSearch] = useState("");
  const [taskFilter, setTaskFilter] = useState("open");
  const [presetFilter, setPresetFilter] = useState("active");
  const [agendaFrom, setAgendaFrom] = useState(today()),
    [agendaTo, setAgendaTo] = useState(() => {
      let d = today();
      for (let i = 0; i < 7; i++) d = nextDate(d);
      return d;
    });
  const tasks = useQuery({
    queryKey: qk.tasks,
    queryFn: () => allPages<Task>("/tasks"),
  });
  const presets = useQuery({
    queryKey: ["presets", "catalog"],
    queryFn: () => allPages<Preset>("/presets?include_archived=true"),
  });
  const agenda = useQuery({
    queryKey: ["agenda", agendaFrom, agendaTo],
    queryFn: () =>
      api<List<AgendaItem>>(`/agenda?from=${agendaFrom}&to=${agendaTo}`),
  });
  const [taskOpen, taskCtl] = useDisclosure(false);
  return (
    <>
      <PageHead
        title="Дела"
        subtitle="Планы отдельно, выполненные действия отдельно"
      />
      <Tabs value={tab} onChange={(v) => setTab(v || "tasks")}>
        <Tabs.List grow>
          <Tabs.Tab value="tasks">Задачи</Tabs.Tab>
          <Tabs.Tab value="presets">Сохранённые действия</Tabs.Tab>
        </Tabs.List>
      </Tabs>
      {tab === "tasks" ? (
        <>
          <div className="filters" style={{ marginTop: 18 }}>
            {[
              ["open", "Открытые"],
              ["today", "Сегодня"],
              ["week", "7 дней"],
              ["undated", "Без даты"],
              ["history", "Завершённые"],
            ].map(([value, label]) => (
              <button
                key={value}
                className={`filter ${taskFilter === value ? "on" : ""}`}
                onClick={() => setTaskFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <Section title="Актуальные">
            {tasks.data?.items?.filter((t) => taskMatches(t, taskFilter))
              .length ? (
              <div className="paper list">
                {tasks.data.items
                  .filter((t) => taskMatches(t, taskFilter))
                  .map((t) => (
                    <TaskRow key={t.id} task={t} me={me} />
                  ))}
              </div>
            ) : (
              <Empty
                title="Нет открытых задач"
                text="Добавьте разовое дело или расписание к сохранённому действию."
              />
            )}
          </Section>
          <Section title="Повторения">
            <Group grow mb="sm">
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
            </Group>
            {agenda.data?.items.length ? (
              <div className="paper list">
                {agenda.data.items.map((a) => (
                  <AgendaRow key={`${a.preset.id}-${a.due_date}`} item={a} me={me} />
                ))}
              </div>
            ) : (
              <Empty
                title="Повторений нет"
                text="Добавьте расписание к сохранённому действию."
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
        </>
      ) : (
        <>
          <TextInput
            mt="lg"
            leftSection={<Search size={18} />}
            placeholder="Найти действие"
            aria-label="Поиск сохранённых действий"
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
          />
          <div className="filters" style={{ marginTop: 12 }}>
            {[
              ["active", "Активные"],
              ["base", "Основные"],
              ["extra", "Экстра"],
              ["archive", "Архив"],
            ].map(([value, label]) => (
              <button
                key={value}
                className={`filter ${presetFilter === value ? "on" : ""}`}
                onClick={() => setPresetFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <Section title="Ваши действия">
            {presets.data?.items?.length ? (
              <div className="paper list">
                {presets.data.items
                  .filter((p) =>
                    p.title.toLowerCase().includes(search.toLowerCase()),
                  )
                  .filter((p) =>
                    presetFilter === "active"
                      ? !p.archived_at
                      : presetFilter === "archive"
                        ? !!p.archived_at
                        : p.mode === presetFilter && !p.archived_at,
                  )
                  .map((p) => (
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
            ) : (
              <Empty
                title="Сохранённых действий нет"
                text="Создайте первое, чтобы отмечать его одним нажатием."
              />
            )}
            {!presets.data?.items?.length && <StarterPicker />}
          </Section>
          <Button
            className="fab"
            aria-label="Добавить сохранённое действие"
            onClick={() => nav("/presets/new")}
          >
            <Plus />
          </Button>
        </>
      )}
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
  const [preset, setPreset] = useState<string | null>(null),
    [date, setDate] = useState(""),
    [note, setNote] = useState(""),
    [oneOff, setOneOff] = useState(false),
    [title, setTitle] = useState(""),
    [category, setCategory] = useState("");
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
    <Drawer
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
            <Select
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
          <Select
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
    </Drawer>
  );
}

type PresetForm = {
  title: string;
  unit: string;
  description: string;
  category_id: string;
  mode: "base" | "extra";
  amount: string;
  beneficiary: string;
  allocation: AllocationValue;
  schedule: "none" | "weekly" | "monthly";
  weekdays: string[];
  monthday: number | string;
  favorite: boolean;
};
function PresetEditor({ me }: { me: Me }) {
  const { id } = useParams();
  const nav = useNavigate();
  const createExtra =
    new URLSearchParams(useLocation().search).get("mode") === "extra";
  const categories = useQuery({
    queryKey: qk.categories,
    queryFn: () => allPages<Category>("/categories"),
  });
  const preset = useQuery({
    queryKey: ["preset", id],
    queryFn: () => api<Preset>(`/presets/${id}`),
    enabled: !!id,
  });
  const hydrated = useRef(false);
  const baseVersion = useRef<number | undefined>(undefined);
  const [scheduleTouched, setScheduleTouched] = useState(false);
  const [dynamicRecorder, setDynamicRecorder] = useState(true);
  const [meaningAccepted, setMeaningAccepted] = useState(false);
  const [f, setF] = useState<PresetForm>({
    title: "",
    unit: "",
    description: "",
    category_id: "",
    mode: createExtra ? "extra" : "base",
    amount: "",
    beneficiary: "",
    allocation: "recorder",
    schedule: "none",
    weekdays: [],
    monthday: 1,
    favorite: false,
  });
  useEffect(() => {
    if (preset.data && !hydrated.current) {
      const p = preset.data;
      hydrated.current = true;
      baseVersion.current = p.version;
      setDynamicRecorder(
        p.default_allocations == null || p.default_allocations === "recorder",
      );
      const schedule = p.schedule as
        | { type?: string; weekdays?: number[]; month_day?: number }
        | null
        | undefined;
      setF((x) => ({
        ...x,
        title: p.title,
        unit: p.unit,
        description: p.description || "",
        category_id: String(p.category_id),
        mode: p.mode,
        amount:
          p.amount_minor == null
            ? ""
            : String(p.amount_minor / 100).replace(".", ","),
        beneficiary: p.beneficiary == null ? "" : String(p.beneficiary),
        allocation: normalizeAllocation(p.default_allocations),
        favorite: !!p.favorite,
        schedule:
          schedule?.type === "weekdays"
            ? "weekly"
            : schedule?.type === "monthly"
              ? "monthly"
              : "none",
        weekdays: (schedule?.weekdays || []).map(String),
        monthday: schedule?.month_day || 1,
      }));
    }
  }, [preset.data]);
  const inv = useInvalidate(qk.presets);
  const save = useMutation({
    mutationFn: async () => {
      const amount = parseMoney(f.amount);
      if (Number.isNaN(amount))
        throw { message: "Введите сумму в рублях, например 1 234,56" };
      const body = {
        title: f.title,
        unit: f.unit,
        description: f.description,
        category_id: Number(f.category_id),
        mode: f.mode,
        amount_minor: amount,
        beneficiary:
          f.beneficiary === ""
            ? null
            : f.beneficiary === "both"
              ? "both"
              : Number(f.beneficiary),
        default_allocations: dynamicRecorder ? "recorder" : f.allocation,
        ...(id && !scheduleTouched
          ? {}
          : {
              schedule:
                f.schedule === "none"
                  ? null
                  : f.schedule === "weekly"
                    ? {
                        type: "weekdays",
                        weekdays: f.weekdays.map(Number),
                        start_date: today(),
                      }
                    : {
                        type: "monthly",
                        month_day: Number(f.monthday),
                        start_date: today(),
                      },
            }),
        expected_version: baseVersion.current,
      };
      const saved = await api<Preset>(id ? `/presets/${id}` : "/presets", {
        method: id ? "PATCH" : "POST",
        body: json(body),
      });
      await api(`/presets/${saved.id}/favorite`, {
        method: "PUT",
        body: json({ favorite: f.favorite, position: 0 }),
      });
      return saved;
    },
    onSuccess: () => {
      inv();
      nav("/tasks?tab=presets");
    },
  });
  const archive = useMutation({
    mutationFn: () =>
      api(
        `/presets/${id}/${preset.data?.archived_at ? "unarchive" : "archive"}`,
        {
          method: "POST",
          body: json({ expected_version: preset.data?.version }),
        },
      ),
    onSuccess: () => {
      inv();
      nav("/tasks?tab=presets");
    },
  });
  const set = <K extends keyof PresetForm>(k: K, v: PresetForm[K]) =>
    setF({ ...f, [k]: v });
  const selectedKind = categories.data?.items.find(
    (c) => String(c.id) === f.category_id,
  )?.kind;
  const semanticChanged =
    !!preset.data &&
    (f.unit !== preset.data.unit ||
      f.description !== (preset.data.description || "") ||
      f.mode !== preset.data.mode ||
      selectedKind !== preset.data.kind);
  if (id && preset.isLoading) return <Loading />;
  return (
    <>
      <PageHead
        title={id ? "Изменить действие" : "Новое действие"}
        subtitle="Настройки можно изменить позже"
        action={
          <ActionIcon
            variant="subtle"
            color="forest"
            onClick={() => nav(-1)}
            aria-label="Закрыть"
          >
            <X />
          </ActionIcon>
        }
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="paper formSection">
          <h2>Что делаем</h2>
          <TextInput
            required
            maxLength={120}
            label="Название"
            placeholder="Например, приготовить ужин"
            value={f.title}
            onChange={(e) => set("title", e.currentTarget.value)}
          />
          <TextInput
            required
            maxLength={120}
            label="Единица выполнения"
            placeholder="Один ужин"
            value={f.unit}
            onChange={(e) => set("unit", e.currentTarget.value)}
          />
          <Textarea
            maxLength={1000}
            label="Какой результат считаем выполненным"
            value={f.description}
            onChange={(e) => set("description", e.currentTarget.value)}
          />
          <Select
            required
            label="Категория"
            data={(categories.data?.items || [])
              .filter((c) => !c.archived_at)
              .map((c) => ({ value: String(c.id), label: c.name }))}
            value={f.category_id}
            onChange={(v) => set("category_id", v || "")}
          />
          <Select
            label="Как учитывать"
            data={[
              { value: "base", label: "Основное — входит в долю" },
              { value: "extra", label: "Экстра — показывается отдельно" },
            ]}
            value={f.mode}
            onChange={(v) => set("mode", (v || "base") as "base" | "extra")}
          />
        </div>
        <RatingBlock preset={preset.data} userId={me.user.id} />
        {id && <BackfillPanel presetId={Number(id)} me={me} />}
        <div className="paper formSection">
          <h2>Быстрая отметка</h2>
          <AllocationPicker
            me={me}
            value={f.allocation}
            onChange={(v) => {
              setDynamicRecorder(v === "recorder");
              set("allocation", v);
            }}
            kind={
              categories.data?.items.find((c) => String(c.id) === f.category_id)
                ?.kind
            }
            allowRecorder
          />
          <TextInput
            label="Обычная сумма, ₽"
            inputMode="decimal"
            value={f.amount}
            onChange={(e) => set("amount", e.currentTarget.value)}
          />
          <BeneficiaryPicker
            me={me}
            value={
              f.beneficiary === ""
                ? null
                : f.beneficiary === "both"
                  ? "both"
                  : Number(f.beneficiary)
            }
            onChange={(v) => set("beneficiary", v == null ? "" : String(v))}
          />
          <Select
            label="Повторение"
            data={[
              { value: "none", label: "Без расписания" },
              { value: "weekly", label: "По дням недели" },
              { value: "monthly", label: "Раз в месяц" },
            ]}
            value={f.schedule}
            onChange={(v) => {
              set("schedule", (v || "none") as PresetForm["schedule"]);
              setScheduleTouched(true);
            }}
          />
          {f.schedule === "weekly" && (
            <Checkbox.Group
              label="Дни недели"
              value={f.weekdays}
              onChange={(v) => {
                set("weekdays", v);
                setScheduleTouched(true);
              }}
            >
              <Group mt="xs">
                {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((d, i) => (
                  <Checkbox key={d} value={String(i)} label={d} />
                ))}
              </Group>
            </Checkbox.Group>
          )}
          {f.schedule === "monthly" && (
            <NumberInput
              label="Число месяца"
              min={1}
              max={31}
              value={f.monthday}
              onChange={(v) => {
                set("monthday", v);
                setScheduleTouched(true);
              }}
            />
          )}
          <Switch
            label="Показывать в быстрых отметках"
            checked={f.favorite}
            onChange={(e) => set("favorite", e.currentTarget.checked)}
          />
        </div>
        {save.isError && <ErrorBox error={save.error} />}
        {save.isError &&
          (save.error as { code?: string }).code === "version_conflict" && (
            <Button
              type="button"
              variant="light"
              onClick={async () => {
                const latest = await preset.refetch();
                baseVersion.current = latest.data?.version;
              }}
            >
              Загрузить новую версию для осознанного повтора
            </Button>
          )}
        {semanticChanged && (
          <div className="notice">
            <Checkbox
              checked={meaningAccepted}
              onChange={(e) => setMeaningAccepted(e.currentTarget.checked)}
              label="Я понимаю: это меняет смысл действия. Личные оценки и общий вес будущих выполнений будут сброшены; история сохранится."
            />
          </div>
        )}
        <div className="stickyAction">
          <Button
            fullWidth
            size="lg"
            type="submit"
            disabled={semanticChanged && !meaningAccepted}
            loading={save.isPending}
          >
            Сохранить действие
          </Button>
        </div>
        {id && (
          <Button
            type="button"
            variant="subtle"
            color={preset.data?.archived_at ? "forest" : "red"}
            fullWidth
            mt="sm"
            onClick={() => archive.mutate()}
            loading={archive.isPending}
          >
            {preset.data?.archived_at
              ? "Вернуть из архива"
              : "Переместить в архив"}
          </Button>
        )}
      </form>
    </>
  );
}
function RatingBlock({ preset, userId }: { preset?: Preset; userId: number }) {
  const inv = useInvalidate(qk.presets);
  const qc = useQueryClient();
  const refresh = () => {
    inv();
    if (preset)
      void qc.invalidateQueries({ queryKey: ["preset", String(preset.id)] });
  };
  const rating = useMutation({
    mutationFn: (value: number) =>
      api(`/presets/${preset!.id}/rating/me`, {
        method: "PUT",
        body: json({ value, expected_version: preset!.version }),
      }),
    onSuccess: refresh,
  });
  const clearRating = useMutation({
    mutationFn: () =>
      api(`/presets/${preset!.id}/rating/me`, {
        method: "DELETE",
        body: json({ expected_version: preset!.version }),
      }),
    onSuccess: refresh,
  });
  const proposal = useMutation({
    mutationFn: async (value: number) => {
      const latest = await api<Preset>(`/presets/${preset!.id}`);
      return api(`/presets/${preset!.id}/weight-proposals`, {
        method: "POST",
        body: json({
          value,
          scope: "future_and_selected",
          target_definition_revision: latest.definition_revision,
          backfill_event_ids: [],
          expected_version: latest.version,
        }),
      });
    },
    onSuccess: refresh,
  });
  return (
    <div className="paper formSection">
      <h2>Как оцениваем</h2>
      {!preset ? (
        <div className="notice">
          Сначала сохраните действие, затем поставьте личную оценку и предложите
          общий вес.
        </div>
      ) : (
        <>
          <div>
            <div className="rowTitle">Моя личная оценка</div>
            <div className="meta">
              Насколько значимым вкладом в нашу жизнь ты считаешь это действие?
            </div>
            <div className="rating" style={{ marginTop: 9 }}>
              {[1, 2, 3, 4, 5].map((v) => (
                <button
                  type="button"
                  key={v}
                  className={preset.ratings?.[String(userId)] === v ? "on" : ""}
                  onClick={() => rating.mutate(v)}
                >
                  {v}
                </button>
              ))}
            </div>
            {preset.ratings?.[String(userId)] != null && (
              <Button
                type="button"
                size="xs"
                variant="subtle"
                color="gray"
                loading={clearRating.isPending}
                onClick={() => clearRating.mutate()}
              >
                Очистить мою оценку
              </Button>
            )}
          </div>
          <div>
            <div className="rowTitle">Согласованный вес</div>
            <div className="meta">
              {preset.active_agreed_weight
                ? `Сейчас действует вес ${preset.active_agreed_weight}`
                : "Вес ещё не согласован"}
            </div>
            {preset.pending_proposal ? (
              <div className="notice">
                Ожидает решения: {preset.pending_proposal.value}
              </div>
            ) : (
              <div className="rating" style={{ marginTop: 9 }}>
                {[1, 2, 3, 4, 5].map((v) => (
                  <button
                    type="button"
                    key={v}
                    onClick={() => proposal.mutate(v)}
                    aria-label={`Предложить общий вес ${v}`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Shopping({ me }: { me: Me }) {
  const [editing, setEditing] = useState<ShoppingItem | null>(null);
  const [open, ctl] = useDisclosure(false);
  const [clearOpen, clearCtl] = useDisclosure(false);
  const items = useQuery({
    queryKey: qk.shopping,
    queryFn: () => allPages<ShoppingItem>("/shopping"),
  });
  const inv = useInvalidate(qk.shopping);
  const toggle = useMutation({
    mutationFn: (x: ShoppingItem) =>
      api(`/shopping/${x.id}/${x.purchased_at ? "reopen" : "purchase"}`, {
        method: "POST",
        body: json({ expected_version: x.version }),
      }),
    onSuccess: inv,
  });
  const remove = useMutation({
    mutationFn: (x: ShoppingItem) =>
      api(`/shopping/${x.id}`, {
        method: "DELETE",
        body: json({ expected_version: x.version }),
      }),
    onSuccess: inv,
  });
  const clear = useMutation({
    mutationFn: () =>
      api("/shopping/clear-purchased", { method: "POST", body: "{}" }),
    onSuccess: () => {
      inv();
      clearCtl.close();
    },
  });
  const active = items.data?.items.filter((x) => !x.purchased_at) || [],
    done = items.data?.items.filter((x) => x.purchased_at) || [];
  return (
    <>
      <PageHead title="Покупки" subtitle="Один список на двоих" />
      <Section
        title={`Нужно купить${active.length ? ` · ${active.length}` : ""}`}
      >
        {active.length ? (
          <div className="paper list">
            {active.map((x) => (
              <ShoppingRow
                key={x.id}
                item={x}
                userId={me.user.id}
                edit={() => setEditing(x)}
                toggle={() => toggle.mutate(x)}
                remove={() => remove.mutate(x)}
              />
            ))}
          </div>
        ) : (
          <Empty
            title="Всё куплено"
            text="Добавьте то, что понадобится в следующий раз."
          />
        )}
      </Section>
      {done.length > 0 && (
        <Section
          title={`Куплено · ${done.length}`}
          link={
            <button
              className="textButton"
              style={{ border: 0, background: "none" }}
              onClick={clearCtl.open}
            >
              Очистить
            </button>
          }
        >
          <div className="paper list">
            {done.map((x) => (
              <ShoppingRow
                key={x.id}
                item={x}
                userId={me.user.id}
                edit={() => setEditing(x)}
                toggle={() => toggle.mutate(x)}
                remove={() => remove.mutate(x)}
              />
            ))}
          </div>
        </Section>
      )}
      <Button className="fab" aria-label="Добавить покупку" onClick={ctl.open}>
        <Plus />
      </Button>
      <ShoppingCreate opened={open} close={ctl.close} />
      {editing && (
        <ShoppingEdit
          item={editing}
          latest={items.data?.items.find((x) => x.id === editing.id)}
          close={() => setEditing(null)}
        />
      )}
      <Modal
        opened={clearOpen}
        onClose={clearCtl.close}
        title="Очистить купленное?"
      >
        <p>
          Будут удалены {done.length} отмеченных пунктов. Это действие нельзя
          отменить.
        </p>
        <Group justify="flex-end">
          <Button variant="subtle" onClick={clearCtl.close}>
            Оставить
          </Button>
          <Button
            color="red"
            loading={clear.isPending}
            onClick={() => clear.mutate()}
          >
            Удалить купленное
          </Button>
        </Group>
      </Modal>
    </>
  );
}
function ShoppingRow({
  item,
  userId,
  edit,
  toggle,
  remove,
}: {
  item: ShoppingItem;
  userId: number;
  edit: () => void;
  toggle: () => void;
  remove: () => void;
}) {
  return (
    <div className="row">
      <Checkbox
        checked={!!item.purchased_at}
        onChange={toggle}
        aria-label={`${item.purchased_at ? "Вернуть" : "Куплено"}: ${item.title}`}
        size="lg"
        color="forest"
      />
      <div className="rowBody">
        <div
          className="rowTitle"
          style={
            item.purchased_at
              ? { textDecoration: "line-through", color: "var(--muted)" }
              : {}
          }
        >
          {item.title}
        </div>
        {(item.quantity || item.note) && (
          <div className="meta">
            {[item.quantity, item.note].filter(Boolean).join(" · ")}
          </div>
        )}
        {item.purchased_by != null && (
          <div className="meta">
            {item.purchased_by === userId ? "Куплено вами" : "Куплено партнёром"}
          </div>
        )}
      </div>
      <ActionIcon
        variant="subtle"
        color="forest"
        aria-label={`Изменить: ${item.title}`}
        onClick={edit}
      >
        <Pencil size={17} />
      </ActionIcon>
      <ActionIcon
        variant="subtle"
        color="red"
        aria-label={`Удалить: ${item.title}`}
        onClick={remove}
      >
        <Trash2 size={17} />
      </ActionIcon>
    </div>
  );
}
function ShoppingEdit({
  item,
  latest,
  close,
}: {
  item: ShoppingItem;
  latest?: ShoppingItem;
  close: () => void;
}) {
  const [base, setBase] = useState(item);
  const [title, setTitle] = useState(item.title),
    [quantity, setQuantity] = useState(item.quantity || ""),
    [note, setNote] = useState(item.note || "");
  const inv = useInvalidate(qk.shopping);
  const edit = useMutation({
    mutationFn: () =>
      api(`/shopping/${item.id}`, {
        method: "PATCH",
        body: json({ title, quantity, note, expected_version: base.version }),
      }),
    onError: inv,
    onSuccess: () => {
      inv();
      close();
    },
  });
  const conflict = (edit.error as { code?: string } | null)?.code === "version_conflict";
  function review(current: ShoppingItem) {
    if (title === base.title) setTitle(current.title);
    if (quantity === (base.quantity || "")) setQuantity(current.quantity || "");
    if (note === (base.note || "")) setNote(current.note || "");
    setBase(current);
    edit.reset();
  }
  return (
    <Drawer
      opened
      onClose={close}
      position="bottom"
      title="Изменить покупку"
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!conflict) edit.mutate();
        }}
      >
        <TextInput
          required
          maxLength={200}
          label="Что купить"
          value={title}
          onChange={(e) => setTitle(e.currentTarget.value)}
        />
        <TextInput
          maxLength={50}
          label="Количество"
          value={quantity}
          onChange={(e) => setQuantity(e.currentTarget.value)}
        />
        <Textarea
          maxLength={500}
          label="Заметка"
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
        {edit.isError && <ErrorBox error={edit.error} />}
        {conflict && latest && latest.version !== base.version && (
          <div className="notice">
            <p>Сейчас в списке: {[latest.title, latest.quantity, latest.note].filter(Boolean).join(" · ")}</p>
            <p>Обновим только поля, которые вы не меняли. Проверьте свои правки перед сохранением.</p>
            <Button type="button" variant="light" onClick={() => review(latest)}>
              Сверить изменения
            </Button>
          </div>
        )}
        <Button type="submit" disabled={conflict} loading={edit.isPending}>
          Сохранить
        </Button>
      </form>
    </Drawer>
  );
}
function ShoppingCreate({
  opened,
  close,
}: {
  opened: boolean;
  close: () => void;
}) {
  const [name, setName] = useState(""),
    [quantity, setQuantity] = useState(""),
    [note, setNote] = useState("");
  const inv = useInvalidate(qk.shopping);
  const m = useMutation({
    mutationFn: () =>
      api("/shopping", {
        method: "POST",
        body: json({
          title: name,
          quantity,
          note,
        }),
      }),
    onSuccess: () => {
      inv();
      setName("");
      setQuantity("");
      setNote("");
      close();
    },
  });
  return (
    <Drawer
      opened={opened}
      onClose={close}
      position="bottom"
      title="Добавить в список"
      size="auto"
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <TextInput
          autoFocus
          required
          maxLength={200}
          label="Что купить"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <TextInput
          maxLength={50}
          label="Количество"
          placeholder="2 упаковки"
          value={quantity}
          onChange={(e) => setQuantity(e.currentTarget.value)}
        />
        <Textarea
          maxLength={500}
          label="Заметка"
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
        {m.isError && <ErrorBox error={m.error} />}
        <Button type="submit" size="lg" loading={m.isPending}>
          Добавить
        </Button>
      </form>
    </Drawer>
  );
}

function LegacyContribution({ me }: { me: Me }) {
  const [offset, setOffset] = useState(0),
    [view, setView] = useState<"agreed" | "mine" | "partner">("agreed"),
    [category, setCategory] = useState<string | null>(null);
  const p = periodBounds("month", today(), offset, "", "");
  const categories = useQuery({
    queryKey: qk.categories,
    queryFn: () => allPages<Category>("/categories"),
  });
  const viewer =
    view === "mine"
      ? me.user.id
      : view === "partner"
        ? me.partner?.id
        : undefined;
  const report = useQuery({
    queryKey: ["report", p.from, p.to, view, category],
    queryFn: () =>
      api<Report>(
        `/reports/contribution?from=${p.from}&to=${p.to}&view=${view === "agreed" ? "agreed" : "personal"}${viewer ? `&viewer_id=${viewer}` : ""}${category ? `&category_id=${category}` : ""}`,
      ),
  });
  const events = useQuery({
    queryKey: ["events", p.from, p.to],
    queryFn: () =>
      api<List<EventItem>>(`/events?from=${p.from}&to=${p.to}&limit=200`),
  });
  return (
    <>
      <PageHead
        title="Вклад"
        subtitle="Доля среди записанных и оценённых действий"
      />
      <div className="paper">
        <Group justify="space-between">
          <ActionIcon
            variant="subtle"
            color="forest"
            aria-label="Предыдущий период"
            onClick={() => setOffset((x) => x - 1)}
          >
            <ChevronLeft />
          </ActionIcon>
          <div className="rowTitle" style={{ textTransform: "capitalize" }}>
            {new Intl.DateTimeFormat("ru-RU", {
              month: "long",
              year: "numeric",
              timeZone: "Europe/Moscow",
            }).format(new Date(p.from))}
          </div>
          <ActionIcon
            variant="subtle"
            color="forest"
            aria-label="Следующий период"
            disabled={offset >= 0}
            onClick={() => setOffset((x) => x + 1)}
          >
            <ChevronRight />
          </ActionIcon>
        </Group>
        <Select
          mt="md"
          label="Как считаем"
          value={view}
          onChange={(v) => setView((v || "agreed") as typeof view)}
          data={[
            { value: "agreed", label: "По договорённости" },
            { value: "mine", label: "По моей шкале" },
            ...(me.partner
              ? [{ value: "partner", label: `По шкале ${me.partner.name}` }]
              : []),
          ]}
        />
        <Select
          mt="sm"
          clearable
          label="Категории отчёта"
          placeholder="Все категории"
          value={category}
          onChange={setCategory}
          data={(categories.data?.items || []).map((c) => ({
            value: String(c.id),
            label: c.name,
          }))}
        />
      </div>
      <Section title="Доля учтённого вклада">
        {report.isLoading ? (
          <Loading />
        ) : report.data ? (
          <Balance report={report.data} />
        ) : (
          <ErrorBox error={report.error} />
        )}
      </Section>
      <Section
        title="Журнал за период"
        link={<span className="meta">{events.data?.total || 0} действий</span>}
      >
        {events.data?.items.length ? (
          <div className="paper list">
            {events.data.items.map((e) => (
              <EventRow key={e.id} event={e} me={me} />
            ))}
          </div>
        ) : (
          <Empty
            title="В этом периоде пусто"
            text="Выберите другой период или отметьте действие."
          />
        )}
      </Section>
    </>
  );
}
function Balance({ report }: { report: Report }) {
  const [a, b] = report.members;
  if (!a || !b || a.pct == null)
    return (
      <Empty
        title="Пока нет оценённых действий"
        text={`Учтено ${report.coverage.included} из ${report.coverage.total} действий.`}
      />
    );
  return (
    <div className="paper">
      <div className="balanceNames">
        <span>
          {a.name} ·{" "}
          <span className="metric">{a.pct.toFixed(1).replace(".", ",")}%</span>
        </span>
        <span>
          {b.name} ·{" "}
          <span className="metric">{b.pct?.toFixed(1).replace(".", ",")}%</span>
        </span>
      </div>
      <div
        className="balanceBar"
        aria-label={`${a.name} ${a.pct.toFixed(1)}%, ${b.name} ${b.pct?.toFixed(1)}%`}
      >
        <span style={{ width: `${a.pct}%` }} />
        <span style={{ width: `${b.pct}%` }} />
      </div>
      <Group justify="space-between" mt="sm">
        <span className="meta">{a.points} балла</span>
        <span className="meta">{b.points} балла</span>
      </Group>
      <div className="meta" style={{ marginTop: 12 }}>
        Учтено {report.coverage.included} из {report.coverage.total} действий
      </div>
      {report.finance && (
        <div className="meta">
          Сумма указана у {report.finance.with_amount} из {report.finance.total}{" "}
          финансовых записей: {money(report.finance.amount_minor)}
        </div>
      )}
    </div>
  );
}

function EventDetail({ me }: { me: Me }) {
  const { id } = useParams();
  const nav = useNavigate();
  const [editOpen, editCtl] = useDisclosure(false);
  const [cancelOpen, cancelCtl] = useDisclosure(false);
  const [editDate, setEditDate] = useState(""),
    [editAmount, setEditAmount] = useState(""),
    [editComment, setEditComment] = useState(""),
    [editAllocation, setEditAllocation] = useState<AllocationValue>([
      { user_id: me.user.id, share_bps: 10000 },
    ]),
    [editBeneficiary, setEditBeneficiary] = useState<number | "both" | null>(
      null,
    );
  const event = useQuery({
    queryKey: ["event", id],
    queryFn: () => api<EventItem>(`/events/${id}`),
  });
  const sourcePreset = useQuery({
    queryKey: ["preset", event.data?.preset_id],
    queryFn: () => api<Preset>(`/presets/${event.data!.preset_id}`),
    enabled: !!event.data?.preset_id,
  });
  const repeatKey = useRef(uuid());
  const history = useQuery({
    queryKey: ["event-history", id],
    queryFn: () =>
      api<
        List<{
          id: number;
          action: string;
          created_at: string;
          actor?: { name: string };
        }>
      >(`/events/${id}/history`),
  });
  const inv = useInvalidate(qk.events, ["report"]);
  const rating = useMutation({
    mutationFn: (value: number) =>
      api(`/events/${id}/rating/me`, {
        method: "PUT",
        body: json({ value, expected_version: event.data?.version }),
      }),
    onSuccess: () => {
      inv();
      void event.refetch();
      void history.refetch();
    },
  });
  const cancel = useMutation({
    mutationFn: () =>
      api(`/events/${id}/cancel`, {
        method: "POST",
        body: json({ expected_version: event.data?.version }),
      }),
    onSuccess: () => {
      inv();
      nav("/today");
    },
  });
  const edit = useMutation({
    mutationFn: () => {
      const amount = parseMoney(editAmount);
      if (Number.isNaN(amount))
        throw { message: "Введите сумму с точностью до копеек" };
      return api(`/events/${id}`, {
        method: "PATCH",
        body: json({
          occurred_on: editDate,
          amount_minor: amount,
          comment: editComment,
          allocations:
            editAllocation === "recorder"
              ? [{ user_id: me.user.id, share_bps: 10000 }]
              : editAllocation,
          beneficiary: editBeneficiary,
          expected_version: event.data?.version,
        }),
      });
    },
    onSuccess: () => {
      void event.refetch();
      inv();
      editCtl.close();
    },
  });
  const savePreset = useMutation({
    mutationFn: () =>
      api(`/presets/${sourcePreset.data!.id}/save`, {
        method: "POST",
        body: json({ expected_version: sourcePreset.data!.version }),
      }),
    onSuccess: () => void sourcePreset.refetch(),
  });
  const repeat = useMutation({
    mutationFn: () => {
      const e = event.data!;
      const normalized = normalizeAllocation(e.allocations);
      return api<EventItem>("/events", {
        method: "POST",
        body: json({
          preset_id: e.preset_id,
          expected_preset_version: sourcePreset.data?.version,
          occurred_on: today(),
          allocations:
            normalized === "recorder"
              ? [{ user_id: me.user.id, share_bps: 10000 }]
              : normalized,
          amount_minor: e.amount_minor ?? null,
          beneficiary: e.beneficiary ?? null,
          comment: e.comment || "",
          intent: "standalone",
          idempotency_key: repeatKey.current,
          use_defaults: false,
        }),
      });
    },
    onSuccess: (newEvent) => nav(`/events/${newEvent.id}`),
  });
  if (event.isLoading) return <Loading />;
  if (!event.data) return <ErrorBox error={event.error} />;
  const e = event.data;
  return (
    <>
      <PageHead
        title={e.title_snapshot || e.title || "Действие"}
        subtitle={e.occurred_on}
        action={
          <ActionIcon
            variant="subtle"
            color="forest"
            aria-label="Назад"
            onClick={() => nav(-1)}
          >
            <X />
          </ActionIcon>
        }
      />
      <div className="paper list">
        <Performer event={e} me={me}/>
        <Reactions event={e} me={me}/>
        <div className="row">
          <div className="rowBody">
            <div className="meta">Единица</div>
            <div>{e.unit_snapshot || "Одно выполнение"}</div>
          </div>
        </div>
        {e.amount_minor != null && (
          <div className="row">
            <div className="rowBody">
              <div className="meta">Сумма</div>
              <div className="metric">{money(e.amount_minor)}</div>
            </div>
          </div>
        )}
        <div className="row">
          <div className="rowBody">
            <div className="meta">Согласованный вес</div>
            <div>{e.agreed_weight ?? "Ещё не согласован"}</div>
          </div>
        </div>
        {e.comment && (
          <div className="row">
            <div className="rowBody">
              <div className="meta">Комментарий</div>
              <div>{e.comment}</div>
            </div>
          </div>
        )}
      </div>
      <Section title="Моя оценка">
        <div className="paper">
          <div className="rating">
            {[1, 2, 3, 4, 5].map((v) => (
              <button
                className={
                  e.ratings_snapshot?.[String(me.user.id)] === v ? "on" : ""
                }
                key={v}
                onClick={() => rating.mutate(v)}
              >
                {v}
              </button>
            ))}
          </div>
          <div className="meta" style={{ marginTop: 8 }}>
            Оценка этого события сохранится в его истории.
          </div>
        </div>
      </Section>
      <Section title="История">
        {history.data?.items.length ? (
          <div className="paper list">
            {history.data.items.map((h) => (
              <div className="row" key={h.id}>
                <div className="rowBody">
                  <div>{h.action}</div>
                  <div className="meta">
                    {h.actor?.name} ·{" "}
                    {new Date(h.created_at).toLocaleString("ru-RU")}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="paper meta">Изменений пока не было.</div>
        )}
      </Section>
      <Group grow mt="lg">
        <Button
          variant="light"
          loading={repeat.isPending}
          onClick={() => repeat.mutate()}
        >
          Повторить сегодня
        </Button>
        {sourcePreset.data?.is_saved === false && (
          <Button
            variant="light"
            loading={savePreset.isPending}
            onClick={() => savePreset.mutate()}
          >
            Сохранить как действие
          </Button>
        )}
      </Group>
      {e.recorded_by === me.user.id && (
        <>
          <Button
            variant="light"
            fullWidth
            mt="xl"
            leftSection={<Pencil size={18} />}
            onClick={() => {
              setEditDate(e.occurred_on);
              setEditAmount(
                e.amount_minor == null
                  ? ""
                  : String(e.amount_minor / 100).replace(".", ","),
              );
              setEditComment(e.comment || "");
              setEditAllocation(normalizeAllocation(e.allocations));
              setEditBeneficiary(e.beneficiary ?? null);
              editCtl.open();
            }}
          >
            Исправить запись
          </Button>
          <Button
            color="red"
            variant="light"
            fullWidth
            mt="xl"
            leftSection={<X size={18} />}
            loading={cancel.isPending}
            onClick={cancelCtl.open}
          >
            Отменить запись
          </Button>
          <Drawer
            opened={editOpen}
            onClose={editCtl.close}
            position="bottom"
            title="Исправить запись"
          >
            <form
              className="form"
              onSubmit={(x) => {
                x.preventDefault();
                edit.mutate();
              }}
            >
              <TextInput
                required
                type="date"
                max={today()}
                label="Дата"
                value={editDate}
                onChange={(x) => setEditDate(x.currentTarget.value)}
              />
              <TextInput
                label="Сумма, ₽"
                inputMode="decimal"
                value={editAmount}
                onChange={(x) => setEditAmount(x.currentTarget.value)}
              />
              <Textarea
                label="Комментарий"
                maxLength={2000}
                value={editComment}
                onChange={(x) => setEditComment(x.currentTarget.value)}
              />
              <AllocationPicker
                me={me}
                value={editAllocation}
                onChange={setEditAllocation}
              />
              <BeneficiaryPicker
                me={me}
                value={editBeneficiary}
                onChange={setEditBeneficiary}
              />
              {edit.isError && <ErrorBox error={edit.error} />}
              <Button type="submit" loading={edit.isPending}>
                Сохранить исправления
              </Button>
            </form>
          </Drawer>
          <Modal
            opened={cancelOpen}
            onClose={cancelCtl.close}
            title="Отменить запись?"
          >
            <p>
              Она останется в истории, но перестанет участвовать в доле и
              суммах.
            </p>
            <Group justify="flex-end">
              <Button variant="subtle" onClick={cancelCtl.close}>
                Оставить
              </Button>
              <Button
                color="red"
                loading={cancel.isPending}
                onClick={() => cancel.mutate()}
              >
                Отменить запись
              </Button>
            </Group>
          </Modal>
        </>
      )}
    </>
  );
}

function Us({ me }: { me: Me }) {
  const [invite, setInvite] = useState("");
  const [pwOpen, pwCtl] = useDisclosure(false);
  const [catOpen, catCtl] = useDisclosure(false);
  const [houseOpen, houseCtl] = useDisclosure(false);
  const [houseName, setHouseName] = useState(me.household.name);
  const qc = useQueryClient();
  const presets = useQuery({
    queryKey: ["presets", "all"],
    queryFn: () => allPages<Preset>("/presets"),
  });
  const allEvents = useQuery({
    queryKey: ["events", "all-for-backfill"],
    queryFn: () => allPages<EventItem>("/events"),
  });
  const categories = useQuery({
    queryKey: qk.categories,
    queryFn: () => allPages<Category>("/categories"),
  });
  const proposals = (presets.data?.items || [])
    .filter((p) => p.pending_proposal)
    .map((p) => ({ ...p.pending_proposal!, preset: p }));
  const createInvite = useMutation({
    mutationFn: () =>
      api<{ url?: string; token?: string }>("/invitations", {
        method: "POST",
        body: "{}",
      }),
    onSuccess: (d) =>
      setInvite(d.url || `${location.origin}/join#token=${d.token}`),
  });
  const logout = useMutation({
    mutationFn: () => api("/auth/logout", { method: "POST", body: "{}" }),
    onSuccess: () => {
      setCsrf();
      qc.clear();
      location.assign("/login");
    },
  });
  const updateHouse = useMutation({
    mutationFn: () =>
      api("/household", {
        method: "PATCH",
        body: json({ name: houseName, expected_version: me.household.version }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.me });
      houseCtl.close();
    },
  });
  return (
    <>
      <PageHead title="Мы" subtitle={me.household.name} />
      <div className="paper">
        <Group justify="space-between">
          <Group>
            <Avatar color="forest" size="lg">
              {me.user.name[0]}
            </Avatar>
            <div>
              <div className="rowTitle">{me.user.name}</div>
              <div className="meta">Это вы</div>
            </div>
          </Group>
          {me.partner ? (
            <Group>
              <div style={{ textAlign: "right" }}>
                <div className="rowTitle">{me.partner.name}</div>
                <div className="meta">Партнёр</div>
              </div>
              <Avatar color="pink" size="lg">
                {me.partner.name[0]}
              </Avatar>
            </Group>
          ) : (
            <div className="meta">Ждём партнёра</div>
          )}
        </Group>
        <Button variant="subtle" size="xs" mt="md" onClick={houseCtl.open}>
          Изменить название пространства
        </Button>
      </div>
      <Section title="Личные настройки">
        <ProfileSettings me={me} />
      </Section>
      <Section title="Быстрые отметки">
        <FavoriteOrder />
      </Section>
      {!me.partner && (
        <Section title="Пригласить партнёра">
          <div className="paper form">
            {invite ? (
              <>
                <TextInput
                  readOnly
                  label="Ссылка действует 48 часов"
                  value={invite}
                />
                <Button
                  variant="light"
                  onClick={() => navigator.clipboard.writeText(invite)}
                >
                  Скопировать ссылку
                </Button>
              </>
            ) : (
              <Button
                onClick={() => createInvite.mutate()}
                loading={createInvite.isPending}
              >
                Создать приглашение
              </Button>
            )}
          </div>
        </Section>
      )}
      <Section
        title={`Ожидают решения${proposals.length ? ` · ${proposals.length}` : ""}`}
      >
        {proposals.length ? (
          <div className="paper list">
            {proposals.map((p) => (
              <ProposalRow key={p.id} proposal={p} me={me} />
            ))}
          </div>
        ) : (
          <Empty
            title="Все договорённости разобраны"
            text="Новые предложения общего веса появятся здесь."
          />
        )}
      </Section>
      <Section title="Не хватает оценок">
        {(presets.data?.items || []).filter(
          (p) => p.ratings?.[String(me.user.id)] == null,
        ).length ? (
          <div className="paper list">
            {presets
              .data!.items.filter(
                (p) => p.ratings?.[String(me.user.id)] == null,
              )
              .slice(0, 5)
              .map((p) => (
                <div className="row" key={p.id}>
                  <div className="rowBody">
                    <div className="rowTitle">{p.title}</div>
                    <div className="meta">Ваша личная оценка не выставлена</div>
                  </div>
                  <NavLink to={`/presets/${p.id}`}>
                    <ChevronRight />
                  </NavLink>
                </div>
              ))}
          </div>
        ) : (
          <Empty
            title="Все действия оценены"
            text="Личные оценки можно изменить в любое время."
          />
        )}
      </Section>
      <Section
        title="Экстра и благодарности"
        link={<NavLink to="/presets/new?mode=extra">Добавить экстра</NavLink>}
      >
        {(allEvents.data?.items || []).filter(
          (e) => e.mode_snapshot === "extra",
        ).length ? (
          <div className="paper list">
            {(allEvents.data?.items || [])
              .filter((e) => e.mode_snapshot === "extra")
              .slice(0, 8)
              .map((e) => (
                <EventRow key={e.id} event={e} me={me} />
              ))}
          </div>
        ) : (
          <Empty
            title="Здесь появится дополнительная забота"
            text="Сюрпризы, свидания и другие поступки показываются отдельно от основной доли."
          />
        )}
      </Section>
      <Section title="Настройки">
        <div className="paper list">
          <button
            className="row"
            style={{
              border: 0,
              width: "100%",
              background: "none",
              textAlign: "left",
            }}
            onClick={catCtl.open}
          >
            <Settings />
            <div className="rowBody">
              <div className="rowTitle">Категории</div>
              <div className="meta">Названия и архив</div>
            </div>
            <ChevronRight />
          </button>
          <a
            className="row"
            href="/api/export/json"
            download
            style={{ textDecoration: "none", color: "inherit" }}
          >
            <Download />
            <div className="rowBody">
              <div className="rowTitle">Экспорт данных</div>
              <div className="meta">Скачать безопасную копию в JSON</div>
            </div>
            <ChevronRight />
          </a>
          <button
            className="row"
            style={{
              border: 0,
              width: "100%",
              background: "none",
              textAlign: "left",
            }}
            onClick={pwCtl.open}
          >
            <UserRound />
            <div className="rowBody">
              <div className="rowTitle">Изменить пароль</div>
            </div>
            <ChevronRight />
          </button>
        </div>
      </Section>
      <Button
        variant="subtle"
        color="red"
        fullWidth
        mt="xl"
        loading={logout.isPending}
        onClick={() => logout.mutate()}
      >
        Выйти
      </Button>
      <PasswordChange opened={pwOpen} close={pwCtl.close} />
      <Modal
        opened={houseOpen}
        onClose={houseCtl.close}
        title="Название пространства"
      >
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            updateHouse.mutate();
          }}
        >
          <TextInput
            required
            maxLength={120}
            label="Название"
            value={houseName}
            onChange={(e) => setHouseName(e.currentTarget.value)}
          />
          {updateHouse.isError && <ErrorBox error={updateHouse.error} />}
          <Button type="submit" loading={updateHouse.isPending}>
            Сохранить
          </Button>
        </form>
      </Modal>
      <Categories
        opened={catOpen}
        close={catCtl.close}
        categories={categories.data?.items || []}
      />
    </>
  );
}
function PersonalBackfill({
  preset,
  value,
  eventIds,
}: {
  preset: Preset;
  value: number;
  eventIds: number[];
}) {
  const inv = useInvalidate(qk.events, qk.presets);
  const m = useMutation({
    mutationFn: () =>
      api(`/presets/${preset.id}/ratings/me/backfill`, {
        method: "POST",
        body: json({
          value,
          event_ids: eventIds,
          expected_version: preset.version,
          target_definition_revision: preset.definition_revision,
        }),
      }),
    onSuccess: inv,
  });
  return (
    <div className="row">
      <div className="rowBody">
        <div className="rowTitle">{preset.title}</div>
        <div className="meta">
          Оценка {value} · {eventIds.length} неоценённых записей
        </div>
      </div>
      <Button
        size="xs"
        variant="light"
        loading={m.isPending}
        onClick={() => m.mutate()}
      >
        Применить
      </Button>
    </div>
  );
}
function ProposalRow({ proposal, me }: { proposal: Proposal; me: Me }) {
  const inv = useInvalidate(qk.presets);
  const qc = useQueryClient();
  const mine = proposal.proposer_id === me.user.id;
  const historical = !!proposal.backfill_event_ids?.length;
  const act = useMutation({
    mutationFn: (kind: "accept" | "reject" | "cancel") =>
      api(`/weight-proposals/${proposal.id}/${kind}`, {
        method: "POST",
        body: json({ expected_version: proposal.version }),
      }),
    onSuccess: () => {
      inv();
      void qc.invalidateQueries({ queryKey: ["report"] });
      void qc.invalidateQueries({ queryKey: ["events"] });
      void qc.invalidateQueries({ queryKey: ["preset"] });
    },
  });
  return (
    <div className="row">
      <div className="rowBody">
        <div className="rowTitle">{proposal.preset?.title}</div>
        <div className="meta">
          {proposal.proposer?.name || "Партнёр"} предлагает вес {proposal.value}
          {proposal.scope === "backfill_only" ? " для прошлых записей" : ""}
        </div>
        <Group mt="sm">
          <Button
            component={NavLink}
            to={`/proposals/${proposal.id}`}
            size="xs"
            variant="light"
          >
            {historical ? "Просмотреть и принять" : "Подробности"}
          </Button>
          {mine ? (
            <>
              <span className="meta">Ожидаем решения партнёра</span>
              <Button
                size="xs"
                variant="subtle"
                color="red"
                onClick={() => act.mutate("cancel")}
              >
                Отменить предложение
              </Button>
            </>
          ) : (
            !historical && (
              <>
                <Button size="xs" onClick={() => act.mutate("accept")}>
                  Принять
                </Button>
                <Button
                  size="xs"
                  variant="subtle"
                  color="red"
                  onClick={() => act.mutate("reject")}
                >
                  Отклонить
                </Button>
              </>
            )
          )}
        </Group>
        {act.isError && <ErrorBox error={act.error} />}
      </div>
    </div>
  );
}
function PasswordChange({
  opened,
  close,
}: {
  opened: boolean;
  close: () => void;
}) {
  const [current, setCurrent] = useState(""),
    [next, setNext] = useState("");
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () =>
      api<{ csrf_token: string }>("/auth/change-password", {
        method: "POST",
        body: json({ current_password: current, new_password: next }),
      }),
    onSuccess: (data) => {
      setCsrf(data.csrf_token);
      void qc.invalidateQueries({ queryKey: qk.me });
      setCurrent("");
      setNext("");
      close();
    },
  });
  return (
    <Modal opened={opened} onClose={close} title="Изменить пароль">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <PasswordInput
          required
          label="Текущий пароль"
          value={current}
          onChange={(e) => setCurrent(e.currentTarget.value)}
        />
        <PasswordInput
          required
          minLength={12}
          label="Новый пароль"
          description="Не меньше 12 символов"
          value={next}
          onChange={(e) => setNext(e.currentTarget.value)}
        />
        {m.isError && <ErrorBox error={m.error} />}
        <Button type="submit" loading={m.isPending}>
          Изменить пароль
        </Button>
      </form>
    </Modal>
  );
}
function Categories({
  opened,
  close,
  categories,
}: {
  opened: boolean;
  close: () => void;
  categories: Category[];
}) {
  const [name, setName] = useState(""),
    [kind, setKind] = useState("chore");
  const [editing, setEditing] = useState<Category | null>(null);
  const [editName, setEditName] = useState("");
  const inv = useInvalidate(qk.categories);
  const create = useMutation({
    mutationFn: () =>
      api("/categories", { method: "POST", body: json({ name, kind }) }),
    onSuccess: () => {
      inv();
      setName("");
    },
  });
  const archiveCategory = useMutation({
    mutationFn: (c: Category) =>
      api(`/categories/${c.id}/${c.archived_at ? "unarchive" : "archive"}`, {
        method: "POST",
        body: json({ expected_version: c.version }),
      }),
    onSuccess: inv,
  });
  const renameCategory = useMutation({
    mutationFn: () =>
      api(`/categories/${editing!.id}`, {
        method: "PATCH",
        body: json({ name: editName, expected_version: editing!.version }),
      }),
    onSuccess: () => {
      inv();
      setEditing(null);
    },
  });
  return (
    <Drawer
      opened={opened}
      onClose={close}
      position="bottom"
      size="lg"
      title="Категории"
    >
      <div className="list">
        {categories.map((c) => (
          <div className="row" key={c.id}>
            <div className="rowBody">
              <div className="rowTitle">{c.name}</div>
              <div className="meta">
                {c.kind === "chore"
                  ? "Быт"
                  : c.kind === "organization"
                    ? "Организация"
                    : "Финансы"}
                {c.archived_at ? " · В архиве" : ""}
              </div>
            </div>
            <ActionIcon
              variant="subtle"
              color="forest"
              aria-label={`Переименовать ${c.name}`}
              onClick={() => {
                setEditing(c);
                setEditName(c.name);
              }}
            >
              <Pencil size={17} />
            </ActionIcon>
            <ActionIcon
              variant="subtle"
              color={c.archived_at ? "forest" : "red"}
              aria-label={
                c.archived_at ? `Вернуть ${c.name}` : `Архивировать ${c.name}`
              }
              onClick={() => archiveCategory.mutate(c)}
            >
              {c.archived_at ? <RotateCcw size={17} /> : <Archive size={17} />}
            </ActionIcon>
          </div>
        ))}
      </div>
      <form
        className="form"
        style={{ marginTop: 20 }}
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <TextInput
          required
          label="Новая категория"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <Select
          label="Вид"
          value={kind}
          onChange={(v) => setKind(v || "chore")}
          data={[
            { value: "chore", label: "Быт" },
            { value: "organization", label: "Организация" },
            { value: "finance", label: "Финансы" },
          ]}
        />
        <Button type="submit" loading={create.isPending}>
          Добавить категорию
        </Button>
      </form>
      <Modal
        opened={!!editing}
        onClose={() => setEditing(null)}
        title="Переименовать категорию"
      >
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            renameCategory.mutate();
          }}
        >
          <TextInput
            required
            maxLength={120}
            label="Название"
            value={editName}
            onChange={(e) => setEditName(e.currentTarget.value)}
          />
          <Button type="submit" loading={renameCategory.isPending}>
            Сохранить
          </Button>
        </form>
      </Modal>
    </Drawer>
  );
}
