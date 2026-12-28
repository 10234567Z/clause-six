"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Reply, Request } from "../../reader/browser/messages";
import { asset } from "../site";
import { questions, type Field } from "./draft";
import type { Crop } from "./DocumentPicker";
import type { Observation } from "./evidence";

type Progress = Extract<Reply, { kind: "progress" }>;
type State = "idle" | "loading" | "ready" | "reading" | "clearing";
type Finished = (run: NonNullable<Observation["run"]>) => void;

export function usePatram() {
  const ref = useRef<Worker | null>(null);
  const startup = useRef<number | undefined>(undefined);
  const latest = useRef<Request["kind"]>("size");
  const kernel = useRef("");
  const done = useRef<Finished | null>(null);
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<Progress | null>(null);
  const [bytes, setBytes] = useState<number | null>(0);
  const [fromDisk, setFromDisk] = useState(false);
  const stop = useCallback(() => {
    window.clearTimeout(startup.current);
    startup.current = undefined;
    ref.current?.terminate();
    ref.current = null;
    kernel.current = "";
    done.current = null;
  }, []);
  const send = useCallback(
    function send(request: Request) {
      latest.current = request.kind;
      function fail(reason: string, refresh = true) {
        stop();
        setState("idle");
        setProgress(null);
        // A failed download may have saved more bytes. A failed size probe
        // must neither replace the original error nor start a retry loop.
        if (latest.current === "size") {
          setError((previous) => previous || reason);
          return;
        }
        setError(reason);
        if (refresh) send({ kind: "size" });
      }
      try {
        if (!ref.current) {
          // Older worker bundles treated every cache open as a download request.
          const worker = new Worker(asset("cpu/read.js?v=2"));
          ref.current = worker;
          // The kernel and download deadlines only start after the worker
          // script has loaded. Its size reply doubles as a startup check.
          startup.current = window.setTimeout(() => {
            if (worker === ref.current)
              fail("The local reader didn’t start. Check your connection and try again.", false);
          }, 30_000);
          worker.onerror = (event) => {
            if (worker === ref.current)
              fail(
                event.message ||
                  "Couldn’t start the local reader. Reload or try a current desktop browser.",
              );
          };
          worker.onmessageerror = () => {
            if (worker === ref.current) fail("The reader returned an invalid message.");
          };
          worker.onmessage = (event: MessageEvent<Reply>) => {
            if (worker !== ref.current) return;
            window.clearTimeout(startup.current);
            startup.current = undefined;
            const r = event.data;
            if (r.kind === "progress") {
              setProgress(r);
              return;
            }
            if (r.kind === "size") {
              if (latest.current !== "remove") setBytes(r.bytes);
              return;
            }
            if (r.kind === "removal") {
              if (!r.ready) stop();
              setState(r.ready ? "ready" : "idle");
              setError(r.error);
              setBytes(r.bytes);
              return;
            }
            setProgress(null);
            if (r.kind === "failure") {
              fail(r.reason);
              return;
            }
            if (r.kind === "ready") {
              kernel.current = r.kernel;
              setState("ready");
              return;
            }
            const callback = done.current;
            done.current = null;
            if (!callback || r.pairs.length !== 1)
              return fail("The reader did not return both answers.");
            callback({
              kernel: kernel.current,
              seconds: r.seconds,
              pair: r.pairs[0],
              prefixCached: r.prefixCached,
              rgbSha256: r.rgbSha256,
            });
            setState("ready");
          };
          // A user retry may start with init instead of the usual size probe.
          // Don't include a slow model download in the startup timeout.
          if (request.kind !== "size") worker.postMessage({ kind: "size" } satisfies Request);
        }
        ref.current.postMessage(request);
      } catch (err) {
        fail(err instanceof Error ? err.message : "This device could not start Patram.");
      }
    },
    [stop],
  );
  useEffect(() => {
    send({ kind: "size" });
    return stop;
  }, [send, stop]);
  const busy = state === "loading" || state === "reading" || state === "clearing";
  return {
    state,
    bytes,
    error,
    progress,
    busy,
    fromDisk,
    load(source: "cache" | "download" | File[]) {
      if (busy || state === "ready") return;
      setState("loading");
      setError("");
      setProgress(null);
      const files = Array.isArray(source) ? source : undefined;
      setFromDisk(!!files);
      send({ kind: "init", files, download: source === "download" });
    },
    read(crop: Crop, field: Field, onFinish: Finished) {
      if (state !== "ready") return;
      done.current = onFinish;
      setState("reading");
      setError("");
      setProgress(null);
      const { rgba, width, height } = crop;
      const { task, question } = questions[field];
      send({ kind: "read", rgba, width, height, fields: [{ task, question }] });
    },
    cancel() {
      stop();
      setState("idle");
      setProgress(null);
      setError("");
      send({ kind: "size" });
    },
    clear() {
      if (busy) return;
      setState("clearing");
      setProgress(null);
      setError("");
      send({ kind: "remove" });
    },
  };
}
