import { useRef, useState } from 'react';
import { Button, Group } from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, getError, json, uuid, type EventItem, type Me, type Preset } from '../lib/api';
import { normalizeAllocation } from './AllocationPicker';

export function allocationLabel(preset: Preset, me: Me) {
  const allocation = normalizeAllocation(preset.default_allocations);
  const verb = preset.kind === 'finance' ? 'Финансирует' : 'Выполняет';
  if (allocation === 'recorder') return `${verb} ${me.user.name}`;
  const names = [me.user, me.partner].flatMap((user) => {
    if (!user) return [];
    const share = allocation.find((x) => x.user_id === user.id)?.share_bps;
    return share ? [share === 10000 ? user.name : `${user.name} ${share / 100}%`] : [];
  });
  return names.length > 1 ? names.join(' · ') : `${verb} ${names[0] ?? me.user.name}`;
}

type Mark = { preset: Preset; intent: 'quick' | 'standalone' };

export function useQuickMark() {
  const qc = useQueryClient();
  const keys = useRef(new Map<string, string>());
  const [lastQuick, setLastQuick] = useState<{ event: EventItem; preset: Preset } | null>(null);
  function refresh() {
    for (const key of ['events', 'tasks', 'agenda', 'report', 'activity']) {
      void qc.invalidateQueries({ queryKey: [key] });
    }
  }
  const undoQuick = useMutation({
    mutationFn: () =>
      api(`/events/${lastQuick!.event.id}/cancel`, {
        method: 'POST',
        body: json({ expected_version: lastQuick!.event.version }),
      }),
    onSuccess: () => {
      setLastQuick(null);
      refresh();
    },
  });
  const quick = useMutation({
    mutationFn: ({ preset, intent }: Mark) => {
      const key = `${preset.id}:${intent}`;
      const idempotencyKey = keys.current.get(key) || uuid();
      keys.current.set(key, idempotencyKey);
      return api<EventItem>('/events', {
        method: 'POST',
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
      keys.current.delete(`${preset.id}:${intent}`);
      undoQuick.reset();
      setLastQuick({ event, preset });
      refresh();
    },
  });
  return { quick, lastQuick, undoQuick };
}

export function usePresetActions(presets: Preset[]) {
  const qc = useQueryClient();
  const { quick: mark, lastQuick, undoQuick } = useQuickMark();
  const favorites = presets.filter((p) => p.favorite && !p.archived_at);
  const favorite = useMutation({
    mutationFn: (preset: Preset) =>
      api(`/presets/${preset.id}/favorite`, {
        method: 'PUT',
        body: json({ favorite: !preset.favorite, position: favorites.length }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['presets'] }),
  });
  return { mark, favorite, lastQuick, undoQuick, full: favorites.length >= 4 };
}

export function PresetActions({
  preset,
  me,
  actions,
  starter = false,
}: {
  preset: Preset;
  me: Me;
  actions: ReturnType<typeof usePresetActions>;
  starter?: boolean;
}) {
  const { mark, favorite, lastQuick, undoQuick, full } = actions;
  const marking = mark.variables?.preset.id === preset.id;
  const saving = favorite.variables?.id === preset.id;
  const favoriteLabel = preset.favorite ? 'Убрать из быстрых' : 'В быстрые отметки';
  const label = starter ? 'Отметить сейчас' : 'Отметить';
  return (
    <>
      <div className="meta">{allocationLabel(preset, me)}</div>
      <Group gap="xs" mt="sm">
        <Button
          variant={starter ? 'filled' : 'light'}
          aria-label={`${label}: ${preset.title}`}
          disabled={mark.isPending || undoQuick.isPending}
          loading={marking && mark.isPending}
          onClick={() => mark.mutate({ preset, intent: 'quick' })}
        >
          {label}
        </Button>
        <Button
          variant="subtle"
          aria-label={`${favoriteLabel}: ${preset.title}`}
          aria-pressed={!!preset.favorite}
          disabled={favorite.isPending || (full && !preset.favorite)}
          loading={saving && favorite.isPending}
          onClick={() => favorite.mutate(preset)}
        >
          {favoriteLabel}
        </Button>
      </Group>
      {lastQuick?.preset.id === preset.id && (
        <>
          <Group gap="xs">
            <span role="status">«{lastQuick.preset.title}» отмечено</span>
            <Button
              variant="subtle"
              color="red"
              disabled={mark.isPending}
              loading={undoQuick.isPending}
              aria-label={`Отменить отметку: ${preset.title}`}
              onClick={() => undoQuick.mutate()}
            >
              Отменить отметку
            </Button>
          </Group>
          {undoQuick.isError && (
            <div role="alert" className="error">
              {getError(undoQuick.error)}
            </div>
          )}
        </>
      )}
      {marking && mark.isError && (
        <div role="alert" className="error">
          {getError(mark.error)}
        </div>
      )}
      {saving && favorite.isError && (
        <div role="alert" className="error">
          {getError(favorite.error)}
        </div>
      )}
    </>
  );
}
