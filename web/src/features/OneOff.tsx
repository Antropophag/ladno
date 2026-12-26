import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ActionIcon, Button, Select, TextInput, Textarea } from "@mantine/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import {
  api,
  json,
  parseMoney,
  today,
  uuid,
  type Category,
  type EventItem,
  type Me,
} from "../lib/api";
import AllocationPicker, { BeneficiaryPicker } from "./AllocationPicker";
import { type AllocationValue } from "./allocation";
import { allPages } from "../lib/paginate";
import { useActiveDraft, useRestoredDraft } from "../lib/sessionDraft";
import { qk } from "../lib/queries";
import { ErrorBox, PageHead } from "./Screen";

export default function OneOff({ me }: { me: Me }) {
  const nav = useNavigate();
  const categories = useQuery({
    queryKey: qk.categories,
    queryFn: () => allPages<Category>("/categories"),
  });
  const draft = useRestoredDraft()?.event;
  const [title, setTitle] = useState(draft?.title ?? ""),
    [unit, setUnit] = useState(draft?.unit ?? "одно выполнение"),
    [category, setCategory] = useState(draft?.category ?? ""),
    [mode, setMode] = useState<"base" | "extra">(draft?.mode ?? "base"),
    [date, setDate] = useState(draft?.date ?? today()),
    [comment, setComment] = useState(draft?.comment ?? ""),
    [amount, setAmount] = useState(draft?.amount ?? ""),
    [allocation, setAllocation] = useState<AllocationValue>(draft?.allocation ?? [
      { user_id: me.user.id, share_bps: 10000 },
    ]),
    [beneficiary, setBeneficiary] = useState<number | "both" | null>(draft?.beneficiary ?? null);
  const key = useRef(draft?.idempotencyKey ?? uuid());
  useActiveDraft({
    event: {
      title, unit, category, mode, date, comment, amount, allocation, beneficiary,
      idempotencyKey: key.current,
    },
  });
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
