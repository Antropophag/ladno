import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Checkbox, Select } from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  getError,
  json,
  today,
  type ApiError,
  type EventItem,
  type List,
  type Me,
  type Preset,
  type Proposal,
} from "../lib/api";
import styles from "./BackfillPanel.module.css";

type Definition = {
  revision: number;
  title: string;
  unit: string;
  description: string;
  kind: string;
  mode: "base" | "extra";
};
type HistoricalProposal = Proposal & {
  status?: string;
  backfill_event_ids?: number[];
};
type History = { definitions: Definition[]; proposals: HistoricalProposal[] };
type Props = { presetId: number; me: Me; eventId?: number };
const labels: Record<string, string> = {
  chore: "Быт",
  organization: "Организация",
  finance: "Финансы",
  base: "Основное",
  extra: "Экстра",
};
const monthStart = () => today().slice(0, 8) + "01";

async function allEvents(presetId: number) {
  const items: EventItem[] = [];
  let offset = 0;
  while (true) {
    const page = await api<List<EventItem>>(
      `/events?preset_id=${presetId}&include_cancelled=true&limit=200&offset=${offset}`,
    );
    items.push(...page.items);
    offset += page.items.length;
    if (!page.items.length || offset >= page.total) break;
  }
  return items;
}

export function BackfillPanel({ presetId, me, eventId }: Props) {
  const qc = useQueryClient();
  const preset = useQuery({
    queryKey: ["preset", presetId],
    queryFn: () => api<Preset>(`/presets/${presetId}`),
  });
  const history = useQuery({
    queryKey: ["preset-history", presetId],
    queryFn: () => api<History>(`/presets/${presetId}/history`),
  });
  const events = useQuery({
    queryKey: ["events", "backfill", presetId],
    queryFn: () => allEvents(presetId),
  });
  // Report links always use the event's saved definition, never the active one.
  const targeted = eventId !== undefined;
  const target = targeted ? events.data?.find((e) =>
    e.id === eventId && e.preset_id === presetId && !e.deleted_at && e.agreed_weight == null,
  ) : undefined;
  const [manualRevision, setRevision] = useState<number>();
  const revision = targeted ? target?.definition_revision : manualRevision;
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [personalValue, setPersonalValue] = useState<number>();
  const [agreedValue, setAgreedValue] = useState<number>();
  const [scope, setScope] = useState<"future_and_selected" | "backfill_only">(
    targeted ? "backfill_only" : "future_and_selected",
  );
  const [reviewRequired, setReviewRequired] = useState(false);
  const initialized = useRef(new Set<number>());
  const definitions = history.data?.definitions ?? [];
  const currentRevision = preset.data?.definition_revision;
  useEffect(() => {
    if (!targeted && revision == null && currentRevision != null)
      setRevision(currentRevision);
  }, [targeted, revision, currentRevision]);
  useEffect(() => {
    if (
      revision != null &&
      currentRevision != null &&
      revision !== currentRevision
    )
      setScope("backfill_only");
  }, [revision, currentRevision]);
  const definition = definitions.find((d) => d.revision === revision);
  const revisionEvents = useMemo(
    () =>
      (events.data ?? []).filter(
        (e) => e.definition_revision === revision && !e.deleted_at,
      ),
    [events.data, revision],
  );
  const selectable = revisionEvents.filter(
    (e) =>
      e.agreed_weight == null ||
      e.ratings_snapshot?.[String(me.user.id)] == null,
  );
  useEffect(() => {
    if (targeted || revision == null || initialized.current.has(revision) || !events.data)
      return;
    initialized.current.add(revision);
    const start = monthStart();
    setSelected(
      new Set(
        selectable.filter((e) => e.occurred_on >= start).map((e) => e.id),
      ),
    );
  }, [revision, events.data]); // selection is initialized once per revision and survives refetch/conflict
  const chosen = revisionEvents.filter((e) => selected.has(e.id));
  const personalChosen = chosen.filter(
    (e) => e.ratings_snapshot?.[String(me.user.id)] == null,
  );
  const agreedChosen = target ? [target] : chosen.filter((e) => e.agreed_weight == null);
  const invalidate = async () =>
    Promise.all(
      [
        "preset",
        "preset-history",
        "events",
        "event",
        "event-history",
        "presets",
        "report",
        "proposals",
      ].map((key) => qc.invalidateQueries({ queryKey: [key] })),
    );
  const mutationError = (error: unknown) => {
    if (
      (error as ApiError)?.code?.includes("changed") ||
      (error as ApiError)?.code === "version_conflict"
    ) {
      setReviewRequired(true);
      void invalidate();
    }
  };
  const personal = useMutation({
    mutationFn: () =>
      api(`/presets/${presetId}/ratings/me/backfill`, {
        method: "POST",
        body: json({
          value: personalValue,
          event_ids: personalChosen.map((e) => e.id),
          event_versions: Object.fromEntries(
            personalChosen.map((e) => [String(e.id), e.version]),
          ),
          target_definition_revision: revision,
          expected_version: preset.data!.version,
        }),
      }),
    onSuccess: async () => {
      setReviewRequired(false);
      await invalidate();
    },
    onError: mutationError,
  });
  const propose = useMutation({
    mutationFn: () =>
      api(`/presets/${presetId}/weight-proposals`, {
        method: "POST",
        body: json({
          value: agreedValue,
          scope,
          target_definition_revision: revision,
          backfill_event_ids: agreedChosen.map((e) => e.id),
          expected_version: preset.data!.version,
        }),
      }),
    onSuccess: async () => {
      setReviewRequired(false);
      await invalidate();
    },
    onError: mutationError,
  });
  const decide = useMutation({
    mutationFn: ({
      id,
      action,
      version,
    }: {
      id: number;
      action: "accept" | "reject" | "cancel";
      version: number;
    }) =>
      api(`/weight-proposals/${id}/${action}`, {
        method: "POST",
        body: json({ expected_version: version }),
      }),
    onSuccess: async () => {
      setReviewRequired(false);
      await invalidate();
    },
    onError: mutationError,
  });
  const pending = (history.data?.proposals ?? []).filter(
    (p) => p.status === "pending",
  );
  const loading = preset.isLoading || history.isLoading || events.isLoading;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (targeted && !loading) {
      panel.current?.focus();
      panel.current?.scrollIntoView();
    }
  }, [targeted, loading]);
  if (loading)
    return <div className={styles.card}>Загружаем историю оценок…</div>;
  if (preset.isError || history.isError || events.isError)
    return (
      <div className={styles.error}>
        {getError(preset.error || history.error || events.error)}
      </div>
    );
  if (targeted && (!target || !definition))
    return <p role="alert">Запись больше не доступна для согласования веса. Проверьте отчёт.</p>;
  return (
    <section ref={panel} tabIndex={-1} className={styles.panel} aria-label="Заполнение прошлых оценок">
      <div className={styles.card}>
        {target ? (
          <div>
            <h2 className={styles.title}>{target.title_snapshot}</h2>
            <p className={styles.muted}>
              {new Date(target.occurred_on).toLocaleDateString("ru-RU", { dateStyle: "long", timeZone: "UTC" })} · Версия {revision}
            </p>
          </div>
        ) : <>
        <div>
          <h2 className={styles.title}>Прошлые оценки</h2>
          <p className={styles.muted}>
            Выберите смысловую версию и конкретные записи. Уже заполненные
            значения не перезаписываются.
          </p>
        </div>
        <div
          className={styles.revisionTabs}
          role="group"
          aria-label="Версия действия"
        >
          {definitions.map((d) => (
            <button
              type="button"
              className={styles.revisionButton}
              aria-pressed={revision === d.revision}
              key={d.revision}
              onClick={() => {
                setRevision(d.revision);
                setSelected(new Set());
                setReviewRequired(false);
              }}
            >
              Версия {d.revision}
              {d.revision === currentRevision ? " · текущая" : ""}
            </button>
          ))}
        </div>
        </>}
        {definition && (
          <div className={styles.meaning}>
            {!target && <strong>{definition.title}</strong>}
            <span>{definition.unit}</span>
            {definition.description && (
              <span className={styles.muted}>{definition.description}</span>
            )}
            <span className={`${styles.muted} ${styles.kind}`}>
              {labels[definition.kind] ?? definition.kind} ·{" "}
              {labels[definition.mode] ?? definition.mode}
            </span>
          </div>
        )}
        {!targeted && (selectable.length ? (
          <>
            <Checkbox
              checked={
                selectable.length > 0 &&
                selectable.every((e) => selected.has(e.id))
              }
              indeterminate={
                selectable.some((e) => selected.has(e.id)) &&
                !selectable.every((e) => selected.has(e.id))
              }
              label={`Выбрать все доступные (${selectable.length})`}
              onChange={(e) =>
                setSelected(
                  e.currentTarget.checked
                    ? new Set(selectable.map((x) => x.id))
                    : new Set(),
                )
              }
            />
            <div className={styles.eventList}>
              {selectable.map((e) => (
                <label className={styles.event} key={e.id}>
                  <Checkbox
                    checked={selected.has(e.id)}
                    onChange={(x) => {
                      const checked = x.currentTarget.checked;
                      setSelected((old) => {
                        const next = new Set(old);
                        if (checked) next.add(e.id);
                        else next.delete(e.id);
                        return next;
                      });
                    }}
                  />
                  <span className={styles.eventText}>
                    <strong>
                      {e.title_snapshot || e.title || definition?.title}
                    </strong>
                    <span className={styles.muted}>
                      {new Date(`${e.occurred_on}T12:00:00`).toLocaleDateString(
                        "ru-RU",
                      )}
                    </span>
                    <span className={styles.badges}>
                      {e.ratings_snapshot?.[String(me.user.id)] == null && (
                        <span className={styles.badge}>Нет моей оценки</span>
                      )}
                      {e.agreed_weight == null && (
                        <span className={styles.badge}>Нет общего веса</span>
                      )}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </>
        ) : (
          <p className={styles.muted}>
            В этой версии нет записей с пропущенными оценками.
          </p>
        ))}
        {reviewRequired && (
          <div className={styles.review}>
            Данные изменились. Список обновлён, а ваш выбор сохранён. Проверьте
            записи ещё раз перед повтором.
            <Button
              variant="light"
              mt="sm"
              onClick={() => setReviewRequired(false)}
            >
              Проверил новые данные
            </Button>
          </div>
        )}
      </div>
      {!targeted && <div className={styles.card}>
        <div>
          <h3 className={styles.subheading}>Моя личная оценка</h3>
          <p className={styles.muted}>
            Заполнится только ваше пустое значение у выбранных записей версии{" "}
            {revision}.
          </p>
        </div>
        <div className={styles.weights}>
          {[1, 2, 3, 4, 5].map((v) => (
              <button
                type="button"
              className={styles.weight}
              aria-label={`Оценка ${v}`}
              aria-pressed={personalValue === v}
              key={v}
              onClick={() => setPersonalValue(v)}
            >
              {v}
            </button>
          ))}
        </div>
        <div className={styles.preview}>
          Будет заполнено: {personalChosen.length}.{" "}
          {personalChosen.length
            ? personalChosen.map((e) => e.occurred_on).join(", ")
            : "Выберите подходящие записи выше."}
        </div>
        {personal.isError && (
          <div className={styles.error}>{getError(personal.error)}</div>
        )}
        <Button
          disabled={!personalValue || !personalChosen.length || reviewRequired}
          loading={personal.isPending}
          onClick={() => personal.mutate()}
        >
          Применить мою оценку
        </Button>
      </div>}
      <div className={styles.card}>
        <div>
          <h3 className={styles.subheading}>Предложить общий вес</h3>
          <p className={styles.muted}>
            Партнёр увидит исторический смысл и точный список записей до
            принятия.
          </p>
        </div>
        <Select
          label="Область договорённости"
          value={scope}
          onChange={(v) => setScope(v as typeof scope)}
          data={[
            { value: "future_and_selected", label: "Будущие и выбранные" },
            { value: "backfill_only", label: "Только прошлые" },
          ]}
          disabled={targeted || revision !== currentRevision}
        />
        <div className={styles.weights}>
          {[1, 2, 3, 4, 5].map((v) => (
              <button
                type="button"
              className={styles.weight}
              aria-label={`Общий вес ${v}`}
              aria-pressed={agreedValue === v}
              key={v}
              onClick={() => setAgreedValue(v)}
            >
              {v}
            </button>
          ))}
        </div>
        <div className={styles.preview}>
          {scope === "future_and_selected"
            ? "Вес станет действующим для будущих выполнений. "
            : `Текущий вес не изменится. `}
          Выбрано прошлых записей: {agreedChosen.length}.
        </div>
        {propose.isError && (
          <div className={styles.error}>{getError(propose.error)}</div>
        )}
        <Button
          disabled={
            !agreedValue ||
            (scope === "backfill_only" && !agreedChosen.length) ||
            reviewRequired
          }
          loading={propose.isPending}
          onClick={() => propose.mutate()}
        >
          Отправить партнёру
        </Button>
      </div>
      {pending.length > 0 && (
        <div className={styles.card}>
          <h3 className={styles.subheading}>Ожидают решения</h3>
          <div className={styles.pendingList}>
            {pending.map((p) => {
              const d = definitions.find(
                (x) => x.revision === p.target_definition_revision,
              );
              const affected = (events.data ?? []).filter((e) =>
                p.backfill_event_ids?.includes(e.id),
              );
              const mine = p.proposer_id === me.user.id;
              return (
                <article className={styles.pending} key={p.id}>
                  <strong>
                    {d?.title || preset.data?.title} · вес {p.value}
                  </strong>
                  <p className={styles.muted}>
                    {d?.unit}
                    {d?.description ? ` · ${d.description}` : ""}
                  </p>
                  <div className={styles.preview}>
                    {p.scope === "backfill_only"
                      ? "Только прошлые записи"
                      : "Будущие и выбранные записи"}
                    {affected.length
                      ? `: ${affected.map((e) => `${e.title_snapshot || d?.title} — ${e.occurred_on}`).join("; ")}`
                      : ". Прошлые записи не выбраны."}
                  </div>
                  <div className={styles.actions}>
                    {mine ? (
                      <Button
                        variant="subtle"
                        color="red"
                        loading={decide.isPending}
                        onClick={() =>
                          decide.mutate({
                            id: p.id,
                            action: "cancel",
                            version: p.version,
                          })
                        }
                      >
                        Отменить предложение
                      </Button>
                    ) : (
                      <>
                        <Button
                          loading={decide.isPending}
                          onClick={() =>
                            decide.mutate({
                              id: p.id,
                              action: "accept",
                              version: p.version,
                            })
                          }
                        >
                          Принять
                        </Button>
                        <Button
                          variant="subtle"
                          color="red"
                          loading={decide.isPending}
                          onClick={() =>
                            decide.mutate({
                              id: p.id,
                              action: "reject",
                              version: p.version,
                            })
                          }
                        >
                          Отклонить
                        </Button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          {decide.isError && (
            <div className={styles.error}>{getError(decide.error)}</div>
          )}
        </div>
      )}
    </section>
  );
}
