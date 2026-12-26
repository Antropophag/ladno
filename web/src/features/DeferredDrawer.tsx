import { lazy, Suspense, useState } from "react";
import type { DrawerProps } from "@mantine/core";
import { Loading } from "./Screen";

const Drawer = lazy(() => import("./DrawerControls"));
export const DrawerSelect = lazy(() =>
  import("./DrawerControls").then(({ Select }) => ({ default: Select })),
);

export default function DeferredDrawer(props: DrawerProps) {
  // Wait for the first open, then keep the drawer mounted for Mantine's exit transition.
  const [mounted, setMounted] = useState(props.opened);
  if (!mounted && !props.opened) return null;
  if (!mounted) setMounted(true);
  return (
    <Suspense fallback={<Loading />}>
      <Drawer {...props} />
    </Suspense>
  );
}
