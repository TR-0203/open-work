import { lazy, Suspense } from "react";
import { SessionDotMatrixLoader } from "../sidebar/session-dot-matrix-loader";
import type { NewTaskComposerProps } from "./new-task-composer";

const Composer = lazy(async () => ({ default: (await import("./new-task-composer")).NewTaskComposer }));

export function CloudTaskComposer(props: NewTaskComposerProps) {
  return <Suspense fallback={<div className="flex h-32 w-full items-center justify-center"><SessionDotMatrixLoader label="正在加载输入框" /></div>}>
    <Composer {...props} />
  </Suspense>;
}
