import { Button } from "@mantine/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  api,
  getError,
  json,
  type ApiError,
  type Preset,
  type User,
} from "../lib/api";

type Props = {
  preset: Preset;
  user: User;
  onRated: (previous: number, next: number) => void;
};

function SaveFailure({
  error,
  intent,
  presetId,
  retry,
}: {
  error: unknown;
  intent: string;
  presetId: number;
  retry: () => void;
}) {
  const qc = useQueryClient();
  const code = (error as ApiError).code;
  const conflict = code === "version_conflict" || code === "definition_changed";
  const reload = useMutation({
    networkMode: "always",
    mutationFn: () =>
      qc.fetchQuery({
        queryKey: ["preset", String(presetId)],
        queryFn: () => api<Preset>(`/presets/${presetId}`),
        staleTime: 0,
        retry: false,
        networkMode: "always",
      }),
  });
  const needsReload = conflict && !reload.isSuccess;
  return (
    <div className="error" role="alert">
      {intent} {conflict ? "Действие изменено." : getError(error)}
      {reload.isError && <div>{getError(reload.error)}</div>}
      {reload.isSuccess && <div>Данные обновлены. Проверьте выбор.</div>}
      <div>
        <Button
          type="button"
          mt="xs"
          loading={reload.isPending}
          onClick={needsReload ? () => reload.mutate() : retry}
        >
          {needsReload ? "Обновить данные" : "Повторить"}
        </Button>
      </div>
    </div>
  );
}

export function RatingBlock({ preset, user, onRated }: Props) {
  const qc = useQueryClient();
  const path = `/presets/${preset.id}`;
  const presetKey = ["preset", String(preset.id)];
  const refresh = () => {
    for (const key of ["presets", "activity"]) {
      void qc.invalidateQueries({ queryKey: [key] });
    }
    void qc.invalidateQueries({ queryKey: ["preset", preset.id] });
  };
  const rating = useMutation({
    networkMode: "always",
    mutationFn: async (value: number | null) => {
      const previous = preset.version;
      const saved = await api<Preset>(`${path}/rating/me`, {
        method: value === null ? "DELETE" : "PUT",
        body: json({ value: value ?? undefined, expected_version: previous }),
      });
      return { previous, saved };
    },
    onSuccess: ({ previous, saved }) => {
      void qc.cancelQueries({ queryKey: presetKey });
      qc.setQueryData(presetKey, saved);
      onRated(previous, saved.version);
      refresh();
    },
  });
  const proposal = useMutation({
    networkMode: "always",
    mutationFn: async (value: number) => {
      const latest = await api<Preset>(path);
      if (latest.pending_proposal || latest.definition_revision !== preset.definition_revision) {
        void qc.cancelQueries({ queryKey: presetKey });
        qc.setQueryData(presetKey, latest);
        throw { code: "definition_changed", message: "Действие изменено." } satisfies ApiError;
      }
      return api(`${path}/weight-proposals`, {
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
    onSuccess: () => {
      refresh();
      void qc.invalidateQueries({ queryKey: presetKey });
    },
  });
  const confirmed = preset.ratings?.[String(user.id)] ?? null;
  let status = confirmed === null ? "Не оценено" : `Моя оценка: ${confirmed}`;
  if (rating.isPending) {
    status =
      rating.variables === null
        ? "Удаляем оценку…"
        : `Сохраняем оценку: ${rating.variables}…`;
  } else if (rating.isSuccess && rating.variables === confirmed) {
    status =
      confirmed === null ? "Оценка удалена" : `Оценка сохранена: ${confirmed}`;
  }
  return (
    <>
      <div role="group" aria-label="Моя личная оценка">
        <div className="rowTitle">Моя личная оценка · {user.name}</div>
        <div className="meta">
          Насколько значимым вкладом в нашу жизнь ты считаешь это действие?
          Оценка сохраняется сразу, отдельно от настроек.
        </div>
        <div className="rating" style={{ marginTop: 9 }}>
          {[1, 2, 3, 4, 5].map((v) => (
            <button
              type="button"
              key={v}
              className={confirmed === v ? "on" : ""}
              aria-pressed={confirmed === v}
              disabled={rating.isPending}
              onClick={() => rating.mutate(v)}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="meta" role="status">
          {status}
        </div>
        {rating.isError && (
          <SaveFailure
            presetId={preset.id}
            error={rating.error}
            intent={
              rating.variables === null
                ? "Удаление оценки не подтверждено."
                : `Сохранение оценки ${rating.variables} не подтверждено.`
            }
            retry={() => rating.mutate(rating.variables)}
          />
        )}
        {confirmed !== null && (
          <Button
            type="button"
            variant="subtle"
            disabled={rating.isPending}
            onClick={() => rating.mutate(null)}
          >
            Очистить мою оценку
          </Button>
        )}
      </div>
      <div role="group" aria-label="Предложить партнёру общий вес">
        <div className="rowTitle">Предложить партнёру общий вес</div>
        <div className="meta">
          {preset.active_agreed_weight
            ? `Сейчас действует вес ${preset.active_agreed_weight}`
            : "Вес ещё не согласован"}
        </div>
        {!preset.pending_proposal && (
          <div className="rating" style={{ marginTop: 9 }}>
            {[1, 2, 3, 4, 5].map((v) => (
              <button
                type="button"
                key={v}
                disabled={proposal.isPending}
                onClick={() => proposal.mutate(v)}
                aria-label={`Предложить общий вес ${v}`}
              >
                {v}
              </button>
            ))}
          </div>
        )}
        <div
          role="status"
          className={preset.pending_proposal ? "notice" : "meta"}
        >
          {preset.pending_proposal
            ? `Ожидает решения: ${preset.pending_proposal.value}`
            : proposal.isPending
              ? `Отправляем предложение: ${proposal.variables}…`
              : proposal.isSuccess
                ? `Предложение отправлено: ${proposal.variables}`
                : null}
        </div>
        {proposal.isError && !preset.pending_proposal && (
          <SaveFailure
            presetId={preset.id}
            error={proposal.error}
            intent={`Отправка предложения с весом ${proposal.variables} не подтверждена.`}
            retry={() => proposal.mutate(proposal.variables)}
          />
        )}
      </div>
    </>
  );
}
