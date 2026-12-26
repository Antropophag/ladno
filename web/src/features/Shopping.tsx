import { useState } from "react";
import {
  ActionIcon,
  Button,
  Checkbox,
  Drawer,
  Group,
  Modal,
  TextInput,
  Textarea,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { api, json, type ApiError, type List, type Me, type ShoppingItem } from "../lib/api";
import { allPages } from "../lib/paginate";
import { useActiveDraft, useRestoredDraft } from "../lib/sessionDraft";
import { qk, useInvalidate } from "../lib/queries";
import { Empty, ErrorBox, PageHead, Section } from "./Screen";

export default function Shopping({ me }: { me: Me }) {
  const [editing, setEditing] = useState<ShoppingItem | null>(null);
  const draft = useRestoredDraft()?.shopping;
  const [open, ctl] = useDisclosure(!!draft);
  const [clearOpen, clearCtl] = useDisclosure(false);
  const items = useQuery<List<ShoppingItem>, ApiError>({
    queryKey: qk.shopping,
    queryFn: () => allPages<ShoppingItem>("/shopping"),
    networkMode: "always",
    refetchOnReconnect: true,
    retry: false,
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
        {items.isLoading && <div role="status">Загружаем покупки…</div>}
        {items.isError && (
          <div className="error" role="alert">
            {items.data
              ? "Не удалось обновить покупки. Показан прошлый список."
              : "Не удалось загрузить покупки."}
            {items.error.code === "offline" && " Нет связи с сервером."}
            <div>
              <Button
                mt="xs"
                loading={items.isFetching}
                onClick={() => items.refetch()}
              >
                Повторить
              </Button>
            </div>
          </div>
        )}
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
        ) : items.isSuccess && (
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
  const draft = useRestoredDraft()?.shopping;
  const [name, setName] = useState(draft?.name ?? ""),
    [quantity, setQuantity] = useState(draft?.quantity ?? ""),
    [note, setNote] = useState(draft?.note ?? "");
  useActiveDraft(opened ? { shopping: { name, quantity, note } } : null);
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
