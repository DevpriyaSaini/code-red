"use client";
// Live run hook: starts/controls runs and streams Frames over Socket.IO (or from the mock engine).
import { useCallback, useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import * as api from "./api";
import type { Decision, DisruptParams, DisruptType, Frame, RunInfo, SeriesPoint, SimEvent, Summary } from "./types";

export type RunState = {
  mode: api.Mode | null;
  run: RunInfo | null;
  frame: Frame | null;
  series: SeriesPoint[];
  decisions: Decision[];
  events: SimEvent[];
  summary: Summary | null;
  finished: boolean;
  error: string | null;
  busy: boolean;
};

const MAX_DECISIONS = 150;
const MAX_EVENTS = 80;

export function useRun() {
  const [state, setState] = useState<RunState>({
    mode: null, run: null, frame: null, series: [], decisions: [], events: [], summary: null, finished: false, error: null, busy: false,
  });
  const runRef = useRef<RunInfo | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const unsubMock = useRef<(() => void) | null>(null);
  const finishing = useRef(false);

  const patch = useCallback((p: Partial<RunState> | ((s: RunState) => Partial<RunState>)) => {
    setState((s) => ({ ...s, ...(typeof p === "function" ? p(s) : p) }));
  }, []);

  const onFinished = useCallback(
    async (runId: string, summary?: Summary) => {
      if (runRef.current?.run_id !== runId || finishing.current) return;
      finishing.current = true;
      let s = summary ?? null;
      if (!s) {
        try {
          s = await api.getSummary(runId);
        } catch {
          s = null;
        }
      }
      patch((st) => ({ finished: true, summary: s, series: s?.series?.length ? s.series : st.series }));
    },
    [patch],
  );

  const onFrame = useCallback(
    (f: Frame) => {
      if (runRef.current?.run_id !== f.run_id) return;
      setState((s) => {
        let series = s.series;
        if (f.series && !series.some((p) => p.t === f.series!.t)) series = [...series, f.series];
        const decisions = f.decisions?.length ? [...[...f.decisions].reverse(), ...s.decisions].slice(0, MAX_DECISIONS) : s.decisions;
        const events = f.events?.length ? [...[...f.events].reverse(), ...s.events].slice(0, MAX_EVENTS) : s.events;
        return { ...s, frame: f, series, decisions, events };
      });
      if (f.status === "finished") void onFinished(f.run_id);
    },
    [onFinished],
  );

  const detach = useCallback(() => {
    const prev = runRef.current;
    if (prev && socketRef.current) socketRef.current.emit("leave", { run_id: prev.run_id });
    unsubMock.current?.();
    unsubMock.current = null;
  }, []);

  const ensureSocket = useCallback(async () => {
    if (socketRef.current) return socketRef.current;
    const { io } = await import("socket.io-client");
    const sock = io(api.API_URL, { transports: ["websocket", "polling"], reconnection: true });
    sock.on("connect", () => {
      if (runRef.current) sock.emit("join", { run_id: runRef.current.run_id });
    });
    sock.on("frame", (f: Frame) => onFrame(f));
    sock.on("run_finished", (m: { run_id: string; summary?: Summary }) => void onFinished(m.run_id, m.summary));
    socketRef.current = sock;
    return sock;
  }, [onFrame, onFinished]);

  const attach = useCallback(
    async (info: RunInfo, fresh: boolean) => {
      detach();
      runRef.current = info;
      finishing.current = false;
      patch({ run: info, frame: null, series: [], decisions: [], events: [], summary: null, finished: false, error: null });
      api.saveActiveRun(info);
      const mode = await api.getMode();
      if (mode === "mock") {
        const m = await import("./mock/engine");
        unsubMock.current = m.mockSubscribe(info.run_id, onFrame, (s) => void onFinished(info.run_id, s));
      } else {
        const sock = await ensureSocket();
        if (sock.connected) sock.emit("join", { run_id: info.run_id });
      }
      if (!fresh) {
        try {
          const s = await api.getSummary(info.run_id);
          if (s?.series?.length) patch({ series: s.series });
        } catch {
          /* summary may not be available mid-run */
        }
      }
    },
    [detach, ensureSocket, onFrame, onFinished, patch],
  );

  // boot: resolve mode, re-attach to a still-running run
  useEffect(() => {
    let alive = true;
    (async () => {
      const mode = await api.getMode();
      if (!alive) return;
      patch({ mode });
      const saved = api.loadActiveRun();
      if (saved && (await api.isRunAlive(saved.run_id)) && alive) await attach(saved, false);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      unsubMock.current?.();
      socketRef.current?.disconnect();
      socketRef.current = null;
    },
    [],
  );

  const wrap = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
      patch({ busy: true, error: null });
      try {
        return await fn();
      } catch (e) {
        patch({ error: e instanceof Error ? e.message : String(e) });
        return undefined;
      } finally {
        patch({ busy: false });
      }
    },
    [patch],
  );

  const start = useCallback(
    (scenario: string, seed: number, speed: number) =>
      wrap(async () => {
        const prev = runRef.current;
        if (prev && !state.finished) {
          try {
            await api.controlRun(prev.run_id, "stop");
          } catch {
            /* ignore */
          }
        }
        const info = await api.startRun(scenario, seed, speed);
        await attach(info, true);
        return info;
      }),
    [attach, wrap, state.finished],
  );

  const control = useCallback(
    (action: "pause" | "resume" | "stop" | "speed", speed?: number) =>
      wrap(async () => {
        const r = runRef.current;
        if (!r) return;
        const res = await api.controlRun(r.run_id, action, speed);
        patch((s) => (s.frame ? { frame: { ...s.frame, status: (res.status as Frame["status"]) ?? s.frame.status, speed: res.speed ?? s.frame.speed } } : {}));
        return res;
      }),
    [patch, wrap],
  );

  const doDisrupt = useCallback(
    (type: DisruptType, params?: DisruptParams) =>
      wrap(async () => {
        const r = runRef.current;
        if (!r) throw new Error("Start a run first");
        return api.disrupt(r.run_id, type, params);
      }),
    [wrap],
  );

  const dismissSummary = useCallback(() => patch({ summary: null }), [patch]);

  return { ...state, start, control, disrupt: doDisrupt, dismissSummary };
}
