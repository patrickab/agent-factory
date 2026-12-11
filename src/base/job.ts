/**
 * Detached jobs: the one lifecycle of every detached runner but a task's and a wave's (gate proofs, land hooks,
 * scouts, the architect). A kind (`JobKind`) owns its paths, its record and its work; this module owns its pid lock.
 * - `startJob` takes the lock, declares, then hands the lock to the runner (`startRunner`)
 * - State: the lock is read BEFORE the record, and a runner writes its end before it gives the lock up (`runJob`):
 *   a job whose runner died reads `interrupted`, never `running`
 * - Builds on `lock.ts` (`lockFile`, `lockHeld`, `lockRunner`, `startRunner`) and `spawn.ts` (`stopProcesses`)
 */
import { lockFile, lockHeld, lockRunner, startRunner, unlockFile } from "./lock.ts";
import { stopProcesses, type RunnerEnv } from "./spawn.ts";
import { errorText } from "./util.ts";

export type JobState = "running" | "ended" | "interrupted";

/** A kind of detached job; its own module (proofs, land hooks, scouts, architect) owns its paths and its record. */
export interface JobKind<JobRecord> {
  /** What logs and errors call one: "proof", "land hook", "scout", "architect". */
  name: string;
  /** The runner entry; it runs as `bun <runner> <id> ...args`, so `id` is among its arguments (`lockRunner`). */
  runner: string;
  /** The runner's pid lock and the log its output is appended to. */
  files(id: string): { lock: string; log: string };
  /** The ids stored; given `origin`, at least those that session started (jobsOf filters by `origin(record)`). */
  ids(origin?: string): Promise<string[]>;
  /** The job's record as stored today; throws (FactoryError `not_found`) when there is none. */
  read(id: string): Promise<JobRecord>;
  /** Whether the record holds the job's end. */
  ended(record: JobRecord): boolean;
  /** The Pi session that started it, null when none (the CLI). */
  origin(record: JobRecord): string | null;
}

export interface Job<JobRecord> {
  id: string;
  record: JobRecord;
  state: JobState;
}

/** Starts job `id`'s runner under its lock: `declare` runs while this process holds it, `discard` undoes it when the runner did not start. */
export async function startJob<R>(
  kind: JobKind<R>,
  id: string,
  launch: {
    env: RunnerEnv;
    vars?: RunnerEnv;
    cwd: string;
    args?: string[];
    /** Writes the declaration; runs while the starter holds the lock. */
    declare?: () => Promise<void>;
    /** Undoes the declaration when the runner did not start. */
    discard?: () => Promise<void>;
  },
): Promise<void> {
  const { lock, log } = kind.files(id);
  await lockFile(lock, `${kind.name} ${id} is busy`);
  await launch.declare?.().catch(async (error: unknown) => {
    await unlockFile(lock);
    throw error;
  });
  const argv = [kind.runner, id, ...(launch.args ?? [])];
  // `startRunner` releases the lock itself when the runner does not start.
  await startRunner({ lock, argv, env: launch.env, vars: launch.vars, log, cwd: launch.cwd }).catch(async (error: unknown) => {
    await launch.discard?.();
    throw error;
  });
}

export async function readJob<R>(kind: JobKind<R>, id: string): Promise<Job<R>> {
  const isLockHeld = await lockHeld(kind.files(id).lock);
  const record = await kind.read(id);
  const state: JobState = kind.ended(record) ? "ended" : isLockHeld ? "running" : "interrupted";
  return { id, record, state };
}

/** The jobs Pi session `origin` started; a job whose record does not read is skipped. */
export async function jobsOf<R>(kind: JobKind<R>, origin: string): Promise<Job<R>[]> {
  const jobs = await Promise.all((await kind.ids(origin)).map((id) => readJob(kind, id).catch(() => undefined)));
  return jobs.filter((job): job is Job<R> => job !== undefined && kind.origin(job.record) === origin);
}

export async function stopJob<R>(kind: JobKind<R>, id: string): Promise<void> {
  const findRunner = async () => {
    const pid = await lockRunner(kind.files(id).lock, id);
    return pid === null ? [] : [pid];
  };
  await stopProcesses(findRunner, `the ${kind.name} ${id}`);
}

/** The runner process's main: `run` writes the kind's end, then the lock is given up and the process exits. */
export async function runJob<R>(kind: JobKind<R>, id: string, run: () => Promise<void>): Promise<never> {
  const isFailed = await run().then(
    () => false,
    (error: unknown) => {
      console.error(`${kind.name} runner: ${errorText(error)}`);
      return true;
    },
  );
  await unlockFile(kind.files(id).lock);
  process.exit(isFailed ? 1 : 0);
}
