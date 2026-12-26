import { useContext, useState } from "react";
import { NavLink } from "react-router-dom";
import {
  ActionIcon,
  Avatar,
  Button,
  Drawer,
  Group,
  Modal,
  PasswordInput,
  Select,
  TextInput,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ChevronRight,
  Download,
  Pencil,
  RotateCcw,
  Settings,
  UserRound,
} from "lucide-react";
import {
  api,
  json,
  setCsrf,
  type Category,
  type EventItem,
  type Me,
  type Preset,
  type Proposal,
} from "../lib/api";
import { EventRow } from "./Activity";
import PartnerInvitation from "./PartnerInvitation";
import ProfileSettings from "./ProfileSettings";
import FavoriteOrder from "./FavoriteOrder";
import { allPages } from "../lib/paginate";
import { SessionDraftContext } from "../lib/sessionDraft";
import { qk, useInvalidate } from "../lib/queries";
import { Empty, ErrorBox, Loading, PageHead, Section } from "./Screen";

export default function Us({ me }: { me: Me }) {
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
  const drafts = useContext(SessionDraftContext);
  const logout = useMutation({
    onMutate: () => drafts?.clear(),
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
      {!me.partner && (
        <Section title="Пригласить партнёра">
          <PartnerInvitation />
        </Section>
      )}
      <Section
        title={`На решение${proposals.length ? ` · ${proposals.length}` : ""}`}
      >
        {presets.isLoading ? (
          <Loading />
        ) : presets.isError ? (
          <ErrorBox error={presets.error} />
        ) : proposals.length ? (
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
      <Section title="Личные настройки">
        <ProfileSettings me={me} />
      </Section>
      <Section title="Быстрые отметки">
        <FavoriteOrder />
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
                <NavLink
                  key={p.id}
                  className="row ratingLink"
                  to={`/presets/${p.id}`}
                >
                  <div className="rowBody">
                    <div className="rowTitle">
                      <span className="srOnly">Оценить: </span>{p.title}
                    </div>
                    <div className="meta">Ваша личная оценка не выставлена</div>
                  </div>
                  <ChevronRight aria-hidden="true" />
                </NavLink>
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
