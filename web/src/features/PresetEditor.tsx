import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  NumberInput,
  Select,
  Switch,
  TextInput,
  Textarea,
} from "@mantine/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { api, json, parseMoney, today, type Category, type Me, type Preset } from "../lib/api";
import AllocationPicker, { BeneficiaryPicker } from "./AllocationPicker";
import { normalizeAllocation } from "./allocation";
import { RatingBlock } from "./RatingBlock";
import { BackfillPanel } from "./BackfillPanel";
import { allPages } from "../lib/paginate";
import { useActiveDraft, useRestoredDraft, type PresetForm } from "../lib/sessionDraft";
import { qk, useInvalidate } from "../lib/queries";
import { ErrorBox, Loading, PageHead } from "./Screen";

export default function PresetEditor({ me }: { me: Me }) {
  const { id } = useParams();
  const nav = useNavigate();
  const params = new URLSearchParams(useLocation().search);
  const backfill = params.get("backfill");
  if (id && backfill !== null) {
    return (
      <>
        <PageHead
          title="Вес прошлой записи"
          action={<ActionIcon variant="subtle" aria-label="Закрыть" onClick={() => nav(-1)}><X /></ActionIcon>}
        />
        <BackfillPanel key={`${id}:${backfill}`} presetId={Number(id)} eventId={Number(backfill)} me={me} />
      </>
    );
  }
  return <PresetFormEditor me={me} id={id} createExtra={params.get("mode") === "extra"} />;
}

function PresetFormEditor({ me, id, createExtra }: { me: Me; id?: string; createExtra: boolean }) {
  const nav = useNavigate();
  const categories = useQuery({
    queryKey: qk.categories,
    queryFn: () => allPages<Category>("/categories"),
  });
  const preset = useQuery({
    queryKey: ["preset", id],
    queryFn: () => api<Preset>(`/presets/${id}`),
    enabled: !!id,
  });
  const draft = useRestoredDraft()?.preset;
  const hydrated = useRef(!!draft);
  const baseVersion = useRef(draft?.baseVersion);
  const [scheduleTouched, setScheduleTouched] = useState(draft?.scheduleTouched ?? false);
  const [dynamicRecorder, setDynamicRecorder] = useState(draft?.dynamicRecorder ?? true);
  const [meaningAccepted, setMeaningAccepted] = useState(false);
  const [f, setF] = useState<PresetForm>(draft?.form ?? {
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
  useActiveDraft(id && !hydrated.current ? null : {
    preset: {
      form: f,
      baseVersion: baseVersion.current,
      scheduleTouched,
      dynamicRecorder,
    },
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
        <div className="paper formSection">
          <h2>Как оцениваем</h2>
          {preset.data ? (
            <RatingBlock
              key={id}
              preset={preset.data}
              user={me.user}
              onRated={(previous, next) => {
                // Only advance a draft across its own rating change, never a partner's edit.
                if (baseVersion.current === previous) baseVersion.current = next;
              }}
            />
          ) : (
            <div className="notice">
              Сначала сохраните действие, затем поставьте личную оценку и предложите общий вес.
            </div>
          )}
        </div>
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
