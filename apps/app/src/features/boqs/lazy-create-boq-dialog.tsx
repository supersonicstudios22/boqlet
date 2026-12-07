"use client";

import { useState, type ComponentProps } from "react";
import dynamic from "next/dynamic";
import type { CreateBoqDialog as Dialog } from "./create-boq-dialog";

const CreateBoqDialog = dynamic(() => import("./create-boq-dialog").then((m) => m.CreateBoqDialog), { ssr: false });

/**
 * "New BoQ", loaded when it is first opened (as the workspace's dialogs are): its form, hooks and fields are not
 * part of the first load of the pages that offer it (the bundle budget, DEC-197). Once opened it stays mounted, so
 * closing it behaves as before (the focus goes back to `returnFocus`).
 */
export function LazyCreateBoqDialog(props: ComponentProps<typeof Dialog>) {
  const [asked, setAsked] = useState(props.open);
  if (props.open && !asked) setAsked(true);
  return asked ? <CreateBoqDialog {...props} /> : null;
}
