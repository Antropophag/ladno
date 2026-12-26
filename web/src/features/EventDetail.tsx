import { useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ActionIcon, Button, Drawer, Group, Modal, TextInput, Textarea } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Pencil, X } from "lucide-react";
import {
  api,
  json,
  money,
  parseMoney,
  today,
  uuid,
  type EventItem,
  type List,
  type Me,
  type Preset,
} from "../lib/api";
import { Performer, Reactions } from "./Activity";
import AllocationPicker, { BeneficiaryPicker } from "./AllocationPicker";
import { normalizeAllocation, type AllocationValue } from "./allocation";
import { qk, useInvalidate } from "../lib/queries";
import { ErrorBox, Loading, PageHead, Section } from "./Screen";

const eventChanges = new Map([
  ["create", "Запись создана"],
  ["update", "Запись исправлена"],
  ["cancel", "Запись отменена"],
  ["rating", "Личная оценка сохранена"],
  ["rating_backfill", "Добавлена личная оценка за прошлое действие"],
  ["weight_backfill", "Применён согласованный вес"],
]);

export default function EventDetail({ me }: { me: Me }) {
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
          actor_id: number | null;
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
      void history.refetch();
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
        subtitle={new Date(e.occurred_on).toLocaleDateString("ru-RU", {
          dateStyle: "long", timeZone: "UTC",
        })}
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
            {history.data.items.map((h) => {
              const author = [me.user, me.partner].find((m) => m?.id === h.actor_id)?.name;
              return (
                <div className="row" key={h.id}>
                  <div className="rowBody">
                    <div>{eventChanges.get(h.action) ?? "Изменение записи"}</div>
                    <div className="meta">
                      {author && `${author} · `}
                      <time dateTime={h.created_at}>
                        {new Date(h.created_at).toLocaleString("ru-RU", {
                          dateStyle: "long", timeStyle: "short", timeZone: "Europe/Moscow",
                        })}
                      </time>
                    </div>
                  </div>
                </div>
              );
            })}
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
