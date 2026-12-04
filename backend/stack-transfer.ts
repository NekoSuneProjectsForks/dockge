/*
 * Node-to-node stack transfer: what goes into the archive and how it is restored.
 *
 * Archive format v2 (.tar.gz, ownership + permissions + symlinks + empty dirs preserved):
 *
 *   <everything in the stack folder>
 *   .dockge-transfer/manifest.json
 *   .dockge-transfer/volumes/<n>.tar     named volumes used by the stack
 *   .dockge-transfer/external/<n>.tar    bind mounts that live OUTSIDE the stack folder
 *
 * Volumes and outside bind mounts are read/written through a small helper container
 * (alpine + busybox tar) so it works whether Dockge runs natively or in a container
 * that can't see those host paths itself.
 */
import fs, { promises as fsAsync } from "fs";
import path from "path";
import tar from "tar";
import { DockgeServer } from "./dockge-server";
import { Stack } from "./stack";
import { spawnDocker, getDockerExecutionSettings, toWslPath } from "./docker-cli";
import { log } from "./log";
import { RUNNING } from "../common/util-common";

export const TRANSFER_DIR = ".dockge-transfer";
const HELPER_IMAGE = "alpine:latest";

/** Host paths we never copy (sockets, devices, system config, the whole disk...) */
const SKIP_BIND_PREFIXES = [ "/var/run/docker.sock", "/run/docker.sock", "/dev", "/proc", "/sys", "/run", "/var/run", "/etc/localtime", "/etc/timezone", "/etc/hosts", "/etc/resolv.conf", "/lib/modules", "/usr", "/bin", "/sbin", "/lib", "/boot" ];

export interface TransferManifest {
    version: 2;
    stackName: string;
    project: string;
    volumes: { file: string, name: string, key: string }[];
    external: { file: string, source: string, isFile: boolean }[];
    skipped: string[];
}

export type ProgressFn = (stage: string, percent: number) => void;

interface ComposeConfig {
    name?: string;
    services?: Record<string, { volumes?: { type?: string, source?: string, target?: string }[] }>;
    volumes?: Record<string, { name?: string, external?: boolean | object }>;
}

/** The path the Docker daemon sees for a path on Dockge's side. */
async function daemonPath(server: DockgeServer, p: string) {
    const settings = await getDockerExecutionSettings(server);
    if (settings.mode === "wsl" && process.platform === "win32") {
        return toWslPath(p);
    }
    return path.resolve(p);
}

/**
 * Run a busybox script in a throwaway container. Untrusted values (paths from compose
 * files) go in `env` and are referenced as "$NAME" in the script, never interpolated.
 */
async function helper(server: DockgeServer, mounts: string[], script: string, env: Record<string, string> = {}) {
    const args = [ "run", "--rm", "--pull", "missing", "--network", "none" ];
    for (const m of mounts) {
        args.push("-v", m);
    }
    for (const [ k, v ] of Object.entries(env)) {
        args.push("-e", `${k}=${v}`);
    }
    args.push(HELPER_IMAGE, "sh", "-c", script);
    const res = await spawnDocker(server, args, undefined, {
        encoding: "utf-8",
        timeout: 6 * 60 * 60 * 1000,
        maxBuffer: 16 * 1024 * 1024,
    });
    return (res.stdout?.toString() || "").trim();
}

function isInside(child: string, parent: string) {
    const rel = path.relative(parent, child);
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function shouldSkipBind(source: string, stackDir: string, stacksDir: string) {
    const posix = source.replace(/\\/g, "/");
    if (posix === "/" || SKIP_BIND_PREFIXES.some((p) => posix === p || posix.startsWith(p + "/"))) {
        return "system path";
    }
    if (isInside(stackDir, source) || isInside(stacksDir, source)) {
        return "contains the stacks folder";
    }
    return "";
}

async function dirSize(dir: string): Promise<number> {
    let total = 0;
    const walk = async (d: string) => {
        let entries: fs.Dirent[] = [];
        try {
            entries = await fsAsync.readdir(d, { withFileTypes: true });
        } catch (e) {
            return;
        }
        for (const e of entries) {
            const p = path.join(d, e.name);
            if (e.isDirectory()) {
                await walk(p);
            } else if (e.isFile()) {
                try {
                    total += (await fsAsync.lstat(p)).size;
                } catch (err) {
                    // ignore
                }
            }
        }
    };
    await walk(dir);
    return total;
}

async function resolvedConfig(server: DockgeServer, stack: Stack): Promise<ComposeConfig> {
    try {
        const res = await spawnDocker(server, [ "compose", ...stack.getComposeGlobalOptions(false), "config", "--format", "json" ], stack.fullPath, {
            encoding: "utf-8",
            timeout: 60000,
        });
        return JSON.parse(res.stdout?.toString() || "{}");
    } catch (e) {
        log.warn("transfer", `[${stack.name}] could not resolve compose config, only the stack folder will be copied: ${e instanceof Error ? e.message : e}`);
        return {};
    }
}

export async function removeTransferDir(server: DockgeServer, stackDir: string) {
    const dir = path.join(stackDir, TRANSFER_DIR);
    if (!fs.existsSync(dir)) {
        return;
    }
    try {
        await fsAsync.rm(dir, { recursive: true,
            force: true });
    } catch (e) {
        // Files were written by the root helper container; let it clean up.
        await helper(server, [ `${await daemonPath(server, stackDir)}:/s` ], `rm -rf "/s/${TRANSFER_DIR}"`);
    }
}

/**
 * Source side: stop the stack (consistent data), dump volumes and outside bind mounts,
 * then pack everything into a .tar.gz.
 * @returns whether the stack was running before (so a failed transfer can restart it)
 */
export async function createStackArchive(server: DockgeServer, stack: Stack, archivePath: string, progress: ProgressFn): Promise<{ size: number, wasRunning: boolean, manifest: TransferManifest }> {
    const stackDir = stack.fullPath;
    const stacksDir = path.resolve(server.stacksDir);

    await stack.updateStatus();
    const wasRunning = stack.status === RUNNING;
    if (wasRunning) {
        progress("stop", 0);
        await spawnDocker(server, stack.getComposeOptions("stop"), stackDir, {
            encoding: "utf-8",
            timeout: 10 * 60 * 1000,
        });
        progress("stop", 100);
    }

    try {
        const config = await resolvedConfig(server, stack);
        const manifest: TransferManifest = {
            version: 2,
            stackName: stack.name,
            project: config.name || stack.projectName,
            volumes: [],
            external: [],
            skipped: [],
        };

        await removeTransferDir(server, stackDir);
        const workDir = path.join(stackDir, TRANSFER_DIR);
        await fsAsync.mkdir(path.join(workDir, "volumes"), { recursive: true });
        await fsAsync.mkdir(path.join(workDir, "external"), { recursive: true });
        const workDaemon = await daemonPath(server, workDir);

        // Named volumes declared by this stack (external ones belong to someone else)
        const volumeDefs = Object.entries(config.volumes || {}).filter(([ , v ]) => !v?.external);
        const binds = new Map<string, boolean>(); // source -> isFile
        for (const svc of Object.values(config.services || {})) {
            for (const v of svc.volumes || []) {
                if (v.type === "bind" && v.source && path.isAbsolute(v.source) && !isInside(path.resolve(v.source), stackDir)) {
                    const reason = shouldSkipBind(v.source, stackDir, stacksDir);
                    if (reason) {
                        manifest.skipped.push(`${v.source} (${reason})`);
                    } else {
                        binds.set(v.source, false);
                    }
                }
            }
        }

        const steps = volumeDefs.length + binds.size;
        let done = 0;

        for (const [ key, def ] of volumeDefs) {
            const name = def?.name || `${manifest.project}_${key}`;
            const file = `${manifest.volumes.length}.tar`;
            progress("volumes", Math.floor((done / Math.max(1, steps)) * 100));
            try {
                // Don't let `docker run -v` silently create an empty volume that never existed
                await spawnDocker(server, [ "volume", "inspect", name ], undefined, { encoding: "utf-8" });
                await helper(server, [ `${name}:/from:ro`, `${workDaemon}/volumes:/to` ], "tar cf \"/to/$FILE\" -C /from .", { FILE: file });
                manifest.volumes.push({ file,
                    name,
                    key });
            } catch (e) {
                // Volume was never created (stack not deployed yet) - nothing to copy
                manifest.skipped.push(`volume ${name} (${e instanceof Error ? e.message.split("\n")[0] : "error"})`);
            }
            done++;
        }

        for (const source of binds.keys()) {
            const file = `${manifest.external.length}.tar`;
            progress("volumes", Math.floor((done / Math.max(1, steps)) * 100));
            try {
                // Works for both directories and single files: archive the entry from its parent.
                const parent = path.posix.dirname(source.replace(/\\/g, "/"));
                const base = path.posix.basename(source.replace(/\\/g, "/"));
                const out = await helper(server, [ `${parent}:/from:ro`, `${workDaemon}/external:/to` ],
                    "if [ -e \"/from/$BASE\" ]; then if [ -d \"/from/$BASE\" ]; then echo dir; else echo file; fi; tar cf \"/to/$FILE\" -C /from \"$BASE\"; else echo missing; fi",
                    { BASE: base,
                        FILE: file });
                if (out.startsWith("missing")) {
                    manifest.skipped.push(`${source} (does not exist)`);
                } else {
                    manifest.external.push({ file,
                        source,
                        isFile: out.startsWith("file") });
                }
            } catch (e) {
                manifest.skipped.push(`${source} (${e instanceof Error ? e.message.split("\n")[0] : "error"})`);
            }
            done++;
        }
        progress("volumes", 100);

        await fsAsync.writeFile(path.join(workDir, "manifest.json"), JSON.stringify(manifest, null, 2));

        // Pack the whole stack folder (now including .dockge-transfer)
        const total = Math.max(1, await dirSize(stackDir));
        let packed = 0;
        let lastPercent = -1;
        progress("zip", 0);
        await tar.c({
            gzip: { level: 6 },
            file: archivePath,
            cwd: stackDir,
            portable: false, // keep uid/gid
            filter: (_p, stat) => {
                packed += (stat as fs.Stats).isFile?.() ? (stat as fs.Stats).size : 0;
                const percent = Math.min(99, Math.floor((packed / total) * 100));
                if (percent !== lastPercent) {
                    lastPercent = percent;
                    progress("zip", percent);
                }
                return true;
            },
        }, [ "." ]);
        progress("zip", 100);

        await removeTransferDir(server, stackDir);
        const size = (await fsAsync.stat(archivePath)).size;
        return { size,
            wasRunning,
            manifest };
    } catch (e) {
        await removeTransferDir(server, stackDir).catch(() => {});
        if (wasRunning) {
            await restartStack(server, stack);
        }
        throw e;
    }
}

export async function restartStack(server: DockgeServer, stack: Stack) {
    try {
        await spawnDocker(server, stack.getComposeOptions("start"), stack.fullPath, {
            encoding: "utf-8",
            timeout: 10 * 60 * 1000,
        });
    } catch (e) {
        log.warn("transfer", `[${stack.name}] failed to restart source stack: ${e instanceof Error ? e.message : e}`);
    }
}

/** Detect archive type by magic bytes: "tar.gz" (v2) or "zip" (older Dockge nodes). */
export async function archiveFormat(file: string): Promise<"tar.gz" | "zip" | "unknown"> {
    const fh = await fsAsync.open(file, "r");
    try {
        const buf = Buffer.alloc(4);
        await fh.read(buf, 0, 4, 0);
        if (buf[0] === 0x1f && buf[1] === 0x8b) {
            return "tar.gz";
        }
        if (buf[0] === 0x50 && buf[1] === 0x4b) {
            return "zip";
        }
        return "unknown";
    } finally {
        await fh.close();
    }
}

export async function extractTarGz(file: string, targetDir: string, progress: ProgressFn) {
    await fsAsync.mkdir(targetDir, { recursive: true });
    const total = Math.max(1, (await fsAsync.stat(file)).size);
    let lastPercent = -1;
    let read = 0;
    const stream = fs.createReadStream(file);
    stream.on("data", (chunk) => {
        read += chunk.length;
        const percent = Math.min(99, Math.floor((read / total) * 100));
        if (percent !== lastPercent) {
            lastPercent = percent;
            progress("unzip", percent);
        }
    });
    await new Promise<void>((resolve, reject) => {
        // tar refuses absolute paths and ".." entries by default (no zip-slip),
        // and restores ownership when Dockge runs as root.
        const extractor = tar.x({ cwd: targetDir,
            preserveOwner: typeof process.getuid === "function" && process.getuid() === 0 });
        stream.on("error", reject);
        extractor.on("error", reject);
        extractor.on("finish", () => resolve());
        stream.pipe(extractor);
    });
    progress("unzip", 100);
}

/**
 * Target side, after extraction: recreate named volumes and outside bind mounts.
 * Never overwrites data that already exists on the target.
 * @returns human readable notes (skipped items)
 */
export async function restoreStackData(server: DockgeServer, stackDir: string, progress: ProgressFn): Promise<string[]> {
    const workDir = path.join(stackDir, TRANSFER_DIR);
    const manifestFile = path.join(workDir, "manifest.json");
    if (!fs.existsSync(manifestFile)) {
        return [];
    }
    const manifest: TransferManifest = JSON.parse(await fsAsync.readFile(manifestFile, "utf-8"));
    // The archive came from another node: only accept well-formed entries.
    const safeName = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
    const safeFile = /^\d+\.tar$/;
    manifest.volumes = (manifest.volumes || []).filter((v) => safeName.test(v.name) && safeName.test(v.key) && safeFile.test(v.file));
    manifest.external = (manifest.external || []).filter((e) => typeof e.source === "string" && e.source.startsWith("/") && !e.source.includes("..") && safeFile.test(e.file)
        && !shouldSkipBind(e.source, stackDir, path.resolve(server.stacksDir)));
    manifest.skipped = (manifest.skipped || []).map(String);
    if (!safeName.test(manifest.project || "")) {
        manifest.project = path.basename(stackDir).toLowerCase();
    }
    const notes: string[] = [ ...manifest.skipped.map((s) => `Not copied from source: ${s}`) ];
    const workDaemon = await daemonPath(server, workDir);
    const steps = manifest.volumes.length + manifest.external.length;
    let done = 0;

    for (const v of manifest.volumes) {
        progress("restore", Math.floor((done / Math.max(1, steps)) * 100));
        // Labels make docker compose treat the volume as its own (no "not created by compose" warning)
        await spawnDocker(server, [ "volume", "create",
            "--label", `com.docker.compose.project=${manifest.project}`,
            "--label", `com.docker.compose.volume=${v.key}`,
            v.name ], undefined, { encoding: "utf-8" }).catch(() => {});
        const out = await helper(server, [ `${v.name}:/to`, `${workDaemon}/volumes:/from:ro` ],
            "if [ -z \"$(ls -A /to)\" ]; then tar xpf \"/from/$FILE\" -C /to && echo restored; else echo notempty; fi",
            { FILE: v.file });
        if (out.includes("notempty")) {
            notes.push(`Volume ${v.name} already has data on this node, left unchanged`);
        }
        done++;
    }

    for (const e of manifest.external) {
        progress("restore", Math.floor((done / Math.max(1, steps)) * 100));
        const parent = path.posix.dirname(e.source.replace(/\\/g, "/"));
        const base = path.posix.basename(e.source.replace(/\\/g, "/"));
        // Docker creates the parent folder on the host if it is missing.
        const out = await helper(server, [ `${parent}:/to`, `${workDaemon}/external:/from:ro` ],
            "if [ ! -e \"/to/$BASE\" ] || { [ -d \"/to/$BASE\" ] && [ -z \"$(ls -A \"/to/$BASE\")\" ]; }; then tar xpf \"/from/$FILE\" -C /to && echo restored; else echo exists; fi",
            { BASE: base,
                FILE: e.file });
        if (out.includes("exists")) {
            notes.push(`${e.source} already exists on this node, left unchanged`);
        }
        done++;
    }

    progress("restore", 100);
    await removeTransferDir(server, stackDir);
    return notes;
}
