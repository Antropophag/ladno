import { Loader } from "@mantine/core";
import { Sparkles } from "lucide-react";
import brand from "../../../config/brand.json";
import { getError } from "../lib/api";

export function PageHead({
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

export function Section({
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

export function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="paper empty">
      <Sparkles size={28} />
      <div className="rowTitle">{title}</div>
      <div className="meta">{text}</div>
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  return (
    <div role="alert" className="error">
      {getError(error)}
    </div>
  );
}

export function Loading() {
  return (
    <div className="empty">
      <Loader color="forest" />
      <div className="meta">Загружаем общее пространство…</div>
    </div>
  );
}
