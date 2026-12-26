import { useRef, useState } from 'react';
import { Button, Checkbox, Drawer } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, getError, json, type Category, type List, type Me, type Preset } from '../lib/api';
import { PresetActions, usePresetActions } from './PresetActions';

const examples = [
  ['Вынести мусор', 'один вынос', 'chore', 'base'],
  ['Помыть посуду', 'один цикл', 'chore', 'base'],
  ['Разобрать посудомойку', 'один цикл', 'chore', 'base'],
  ['Постирать и развесить', 'одна загрузка', 'chore', 'base'],
  ['Убрать ванную', 'одна уборка', 'chore', 'base'],
  ['Приготовить ужин', 'один ужин', 'chore', 'base'],
  ['Спланировать продукты', 'одна недельная закупка', 'organization', 'base'],
  ['Оформить заказ продуктов', 'один заказ', 'organization', 'base'],
  ['Организовать визит мастера', 'один визит', 'organization', 'base'],
  ['Обеспечить продукты', 'одна неделя', 'finance', 'base'],
  ['Оплатить коммунальные услуги', 'один месяц', 'finance', 'base'],
  ['Оплатить терапию', 'один сеанс', 'finance', 'base'],
  ['Организовать свидание', 'один вечер', 'organization', 'extra'],
  ['Сделать сюрприз', 'один поступок', 'organization', 'extra'],
] as const;

export default function StarterPicker({ presets, me }: { presets: Preset[]; me: Me }) {
  const actions = usePresetActions(presets);
  const [opened, setOpened] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const completed = useRef(new Map<string, Preset>());
  const qc = useQueryClient();
  const categories = useQuery({
    queryKey: ['categories'],
    queryFn: () => api<List<Category>>('/categories'),
    enabled: opened,
  });
  const add = useMutation({
    mutationFn: async () => {
      // A retry resumes a partially saved selection without repeating confirmed creations.
      for (const title of selected) {
        if (completed.current.has(title)) continue;
        const example = examples.find((x) => x[0] === title)!;
        const category = categories.data?.items.find((c) => c.kind === example[2] && !c.archived_at);
        if (!category)
          throw { message: 'Для этого действия нет активной категории. Добавьте её в разделе «Мы».' };
        const saved = await api<Preset>('/presets', {
          method: 'POST',
          body: json({
            title: example[0],
            unit: example[1],
            category_id: category.id,
            mode: example[3],
            default_allocations: 'recorder',
          }),
        });
        completed.current.set(title, saved);
      }
      return [...completed.current.values()];
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['presets'] }),
  });
  const empty = !presets.some((p) => !p.archived_at);
  if (skipped || (!opened && !empty)) return null;
  const close = () => {
    if (add.isPending || actions.favorite.isPending || actions.mark.isPending || actions.undoQuick.isPending)
      return;
    if (add.isError) void qc.invalidateQueries({ queryKey: ['presets'] });
    if (add.isSuccess) {
      completed.current.clear();
      setSelected([]);
      add.reset();
    }
    setOpened(false);
  };
  return (
    <>
      {empty && (
        <div className="paper" style={{ marginTop: 16 }}>
          <p style={{ marginTop: 0 }}>
            Добавьте привычные дела в общий список. Каждый сможет выбрать свои быстрые отметки.
          </p>
          <Button fullWidth onClick={() => setOpened(true)}>
            Выбрать стартовые действия
          </Button>
          <Button fullWidth variant="subtle" mt="xs" onClick={() => setSkipped(true)}>
            Пока пропустить
          </Button>
        </div>
      )}
      <Drawer
        opened={opened}
        onClose={close}
        position="bottom"
        size="85dvh"
        closeButtonProps={{ 'aria-label': 'Закрыть' }}
        title={add.data ? `Добавлено: ${add.data.length}` : 'С чего начнём?'}
      >
        {add.data ? (
          <>
            <p>Выберите до четырёх дел для быстрых отметок на «Сегодня». Этот выбор виден только вам.</p>
            {add.data.map((saved) => {
              const preset = presets.find((p) => p.id === saved.id) ?? saved;
              return (
                <div key={preset.id} className="row">
                  <div className="rowBody">
                    <div className="rowTitle">{preset.title}</div>
                    <PresetActions preset={preset} me={me} actions={actions} starter />
                  </div>
                </div>
              );
            })}
            <Button fullWidth variant="light" mt="md" onClick={close}>
              Готово
            </Button>
          </>
        ) : (
          <>
            <p>
              Здесь нет готовых оценок, сумм и выполнений. Каждое действие потом можно изменить или
              архивировать.
            </p>
            <Checkbox.Group value={selected} onChange={setSelected} label="Выберите подходящие действия">
              <div style={{ display: 'grid', gap: 16, margin: '20px 0' }}>
                {examples.map(([title, unit, , mode]) => (
                  <Checkbox
                    key={title}
                    value={title}
                    label={title}
                    description={`${unit}${mode === 'extra' ? ' · Экстра' : ''}`}
                    disabled={completed.current.has(title) || add.isPending}
                  />
                ))}
              </div>
            </Checkbox.Group>
            {add.isError && (
              <p role="alert" className="error">
                {getError(add.error)}
              </p>
            )}
            <Button
              fullWidth
              size="lg"
              disabled={!selected.length || categories.isLoading}
              loading={add.isPending}
              onClick={() => add.mutate()}
            >
              Добавить выбранные · {selected.length}
            </Button>
          </>
        )}
      </Drawer>
    </>
  );
}
