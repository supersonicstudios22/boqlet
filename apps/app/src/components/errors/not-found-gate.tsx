"use client";

import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { useParams, usePathname } from "next/navigation";
import { currentNotFound, deepestNotFoundGate, forgetNotFound, registerNotFoundGate, subscribeNotFound } from "@/api/not-found";
import { NotFoundView } from "./not-found-view";

const Depth = createContext(0);

/** Route parameters that are ids of the API (UUIDs); anything else in their place can't exist. */
const ID_PARAMS = ["projectId", "boqId", "modelId", "versionId", "presetId", "orgId"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Shows the not-found page in place of a page whose main resource the API answered 404 for (`@/api/not-found`),
 * or 400 because an id in the URL isn't one (QA BUG-102). It stands where the route's error boundary does, so
 * the shell stays; of nested gates the innermost shows it. Nothing is thrown, so nothing is logged (QA BUG-054).
 */
export function NotFoundGate({ children, framed = false }: { children: ReactNode; framed?: boolean }) {
  const depth = useContext(Depth) + 1;
  const pathname = usePathname();
  const params = useParams();
  const report = useSyncExternalStore(subscribeNotFound, currentNotFound, () => null);
  const deepest = useSyncExternalStore(subscribeNotFound, deepestNotFoundGate, () => 0);
  useEffect(() => registerNotFoundGate(depth), [depth]);
  useEffect(() => () => forgetNotFound(pathname), [pathname]);

  const malformedId = ID_PARAMS.some((name) => typeof params?.[name] === "string" && !UUID.test(params[name] as string));
  const notFound = report?.path === pathname && depth >= deepest && (report.kind === "missing" || malformedId);
  return (
    <Depth.Provider value={depth}>
      {notFound ? (
        framed ? (
          <main className="mx-auto max-w-3xl px-8">
            <NotFoundView />
          </main>
        ) : (
          <NotFoundView />
        )
      ) : (
        children
      )}
    </Depth.Provider>
  );
}
