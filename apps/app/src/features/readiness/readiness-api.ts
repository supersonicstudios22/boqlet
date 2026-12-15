import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";

export type ReadinessCheck = Schemas["ReadinessCheck"];
export type ReadinessReport = Schemas["ReadinessReport"];
export type ReadinessStarted = Schemas["ReadinessCheckStarted"];

/** The calls the readiness check makes; the component takes another implementation in tests. */
export interface ReadinessClient {
  start(file: { name: string; size: number }, challengeResponse?: string): Promise<ReadinessStarted>;
  /** PUT the file to the signed URL, reporting the share sent (0..1). */
  upload(instructions: Schemas["UploadInstructions"], file: Blob, onProgress: (share: number) => void): Promise<void>;
  complete(id: string): Promise<ReadinessCheck>;
  get(id: string): Promise<ReadinessCheck>;
}

/** The upload failed at storage (not an API answer): `status` 0 means no answer at all. */
export class UploadFailed extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`upload failed (${status})`);
    this.name = "UploadFailed";
    this.status = status;
  }
}

/** One PUT with upload progress (fetch has none, so XHR), as the model uploader does (`features/models/upload.ts`). */
function put(instructions: Schemas["UploadInstructions"], file: Blob, onProgress: (share: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", instructions.url);
    for (const [name, value] of Object.entries(instructions.headers ?? {})) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / Math.max(1, event.total));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new UploadFailed(xhr.status)));
    xhr.onerror = () => reject(new UploadFailed(0));
    xhr.send(file);
  });
}

export const readinessClient: ReadinessClient = {
  async start(file, challengeResponse) {
    const body = { fileName: file.name, sizeBytes: file.size, ...(challengeResponse ? { challengeResponse } : {}) };
    return (await api.POST("/public/readiness-checks", { body })).data!;
  },
  upload: put,
  async complete(id) {
    return (await api.POST("/public/readiness-checks/{token}/complete", { params: { path: { token: id } } })).data!;
  },
  async get(id) {
    return (await api.GET("/public/readiness-checks/{token}", { params: { path: { token: id } } })).data!;
  },
};

/** A check that will not change any more. */
export const finished = (check: Pick<ReadinessCheck, "status">) => check.status === "succeeded" || check.status === "failed";
