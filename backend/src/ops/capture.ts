/** #55 local LLM capture: append JSONL records, stop above 1 GB, never break simulation for logging. */
export const CAPTURE_MAX_BYTES = 1024 ** 3; // 1 GB

/** Stop capture when the log file exceeds the local size cap. */
export function shouldStopCapture(fileSizeBytes: number): boolean {
  return fileSizeBytes > CAPTURE_MAX_BYTES;
}

/** One capture record as a JSONL line. */
export function captureRecord(rec: object): string {
  return JSON.stringify(rec) + '\n';
}

/** Capture is allowed only when not manually disabled and under the size cap. */
export function captureAllowed(off: boolean, fileSizeBytes: number): boolean {
  return !off && !shouldStopCapture(fileSizeBytes);
}
