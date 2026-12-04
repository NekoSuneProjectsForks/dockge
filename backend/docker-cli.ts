import path from "path";
import fs from "fs";
import childProcessAsync from "promisify-child-process";
import { spawn } from "child_process";
import { DockgeServer } from "./dockge-server";
import { Settings } from "./settings";
import { sync as commandExistsSync } from "command-exists";

export interface DockerExecutionSettings {
    mode: "native" | "wsl";
    wslDistro: string;
}

export interface DockerExecCommand {
    file: string;
    args: string[];
    cwd?: string;
}

const COMMON_DOCKER_BINARIES = [
    process.env.DOCKGE_DOCKER_PATH || "",
    "docker",
    "/usr/bin/docker",
    "/usr/local/bin/docker",
];

export async function getDockerExecutionSettings(server: DockgeServer): Promise<DockerExecutionSettings> {
    const mode = await Settings.get("dockerExecutionMode");
    const wslDistro = await Settings.get("dockerWslDistro");

    if (process.platform === "win32" && mode === "wsl") {
        return {
            mode: "wsl",
            wslDistro: String(wslDistro || ""),
        };
    }

    return {
        mode: "native",
        wslDistro: String(wslDistro || ""),
    };
}

export async function buildDockerCommand(server: DockgeServer, dockerArgs: string[], cwd?: string): Promise<DockerExecCommand> {
    const settings = await getDockerExecutionSettings(server);

    if (settings.mode === "wsl" && process.platform === "win32") {
        const args: string[] = [];
        if (settings.wslDistro) {
            args.push("-d", settings.wslDistro);
        }

        if (cwd) {
            args.push("--cd", toWslPath(path.resolve(cwd)));
        }

        args.push("--", "docker", ...dockerArgs);

        return {
            file: "wsl.exe",
            args,
        };
    }

    const dockerBinary = resolveDockerBinary();

    return {
        file: dockerBinary,
        args: dockerArgs,
        cwd,
    };
}

/** Default limits so a stuck daemon or a huge output can never hang/crash Dockge. */
export const DOCKER_DEFAULT_TIMEOUT = Number(process.env.DOCKGE_DOCKER_TIMEOUT_MS || 2 * 60 * 1000);
export const DOCKER_DEFAULT_MAX_BUFFER = 64 * 1024 * 1024;

export async function spawnDocker(server: DockgeServer, dockerArgs: string[], cwd?: string, extraOptions: Record<string, unknown> = {}) {
    const command = await buildDockerCommand(server, dockerArgs, cwd);
    try {
        return await childProcessAsync.spawn(command.file, command.args, {
            cwd: command.cwd,
            // promisify-child-process caps captured output at 200 KB by default, which
            // `docker ps -a` / `compose ls` / `image ls` exceed on busy hosts.
            maxBuffer: DOCKER_DEFAULT_MAX_BUFFER,
            // Kill commands that hang (e.g. unresponsive daemon) instead of blocking forever.
            timeout: DOCKER_DEFAULT_TIMEOUT,
            killSignal: "SIGKILL",
            ...extraOptions,
        });
    } catch (e) {
        if (e instanceof Error && "code" in e && e.code === "ENOENT") {
            throw new Error("Docker CLI was not found inside the Dockge runtime. Rebuild or update the image, or set DOCKGE_DOCKER_PATH to the docker binary.");
        }
        const sig = e as { killed?: boolean, signal?: string, message?: string };
        if (e instanceof Error && (sig.killed || sig.signal === "SIGKILL" || /killed with SIGKILL/.test(sig.message || ""))) {
            throw new Error(`docker ${dockerArgs.slice(0, 2).join(" ")} timed out`);
        }
        throw e;
    }
}

export interface DockerRunResult {
    code: number;
    stdout: Buffer;
    stderr: Buffer;
}

/**
 * Run docker with optional stdin data, capturing raw output.
 * Rejects on a non-zero exit code (error has .code, .stdout, .stderr).
 */
export async function runDocker(server: DockgeServer, dockerArgs: string[], options: {
    cwd?: string,
    input?: Buffer | string,
    timeout?: number,
    maxBuffer?: number,
} = {}): Promise<DockerRunResult> {
    const command = await buildDockerCommand(server, dockerArgs, options.cwd);
    const maxBuffer = options.maxBuffer ?? DOCKER_DEFAULT_MAX_BUFFER;
    const timeout = options.timeout ?? DOCKER_DEFAULT_TIMEOUT;

    return new Promise((resolve, reject) => {
        const child = spawn(command.file, command.args, {
            cwd: command.cwd,
            stdio: [ options.input !== undefined ? "pipe" : "ignore", "pipe", "pipe" ],
        });
        const out: Buffer[] = [];
        const err: Buffer[] = [];
        let size = 0;
        let failed: Error | undefined;
        let settled = false;

        const timer = setTimeout(() => {
            failed = new Error(`docker ${dockerArgs.slice(0, 2).join(" ")} timed out`);
            child.kill("SIGKILL");
            // Don't wait for grandchildren that may still hold the pipes open
            settled = true;
            child.stdout?.destroy();
            child.stderr?.destroy();
            reject(Object.assign(failed, { code: -1,
                stdout: Buffer.concat(out),
                stderr: Buffer.concat(err) }));
        }, timeout);

        const collect = (list: Buffer[]) => (chunk: Buffer) => {
            size += chunk.length;
            if (size > maxBuffer) {
                failed = new Error("Output too large");
                child.kill("SIGKILL");
                return;
            }
            list.push(chunk);
        };
        child.stdout?.on("data", collect(out));
        child.stderr?.on("data", collect(err));

        child.on("error", (e: NodeJS.ErrnoException) => {
            clearTimeout(timer);
            if (settled) {
                return;
            }
            settled = true;
            if (e.code === "ENOENT") {
                reject(new Error("Docker CLI was not found inside the Dockge runtime. Rebuild or update the image, or set DOCKGE_DOCKER_PATH to the docker binary."));
            } else {
                reject(e);
            }
        });

        child.on("close", (code) => {
            clearTimeout(timer);
            if (settled) {
                return;
            }
            const result = {
                code: code ?? -1,
                stdout: Buffer.concat(out),
                stderr: Buffer.concat(err),
            };
            if (failed) {
                reject(Object.assign(failed, result));
            } else if (result.code !== 0) {
                const msg = result.stderr.toString("utf-8").trim() || `docker exited with code ${result.code}`;
                reject(Object.assign(new Error(msg), result));
            } else {
                resolve(result);
            }
        });

        if (options.input !== undefined && child.stdin) {
            child.stdin.on("error", () => { /* process exited early, error reported via close */ });
            child.stdin.end(options.input);
        }
    });
}

export function toWslPath(inputPath: string) {
    const normalized = path.resolve(inputPath).replace(/\\/g, "/");
    const match = normalized.match(/^([A-Za-z]):\/(.*)$/);
    if (!match) {
        return normalized;
    }
    return `/mnt/${match[1].toLowerCase()}/${match[2]}`;
}

export async function buildDockerConsoleCommand(server: DockgeServer): Promise<DockerExecCommand> {
    const settings = await getDockerExecutionSettings(server);

    if (settings.mode === "wsl" && process.platform === "win32") {
        const args: string[] = [];
        if (settings.wslDistro) {
            args.push("-d", settings.wslDistro);
        }
        args.push("--cd", toWslPath(server.stackDirFullPath), "--", "bash", "-l");
        return {
            file: "wsl.exe",
            args,
        };
    }

    if (process.platform === "win32") {
        return {
            file: commandExistsSync("pwsh.exe") ? "pwsh.exe" : "powershell.exe",
            args: [],
            cwd: server.stacksDir,
        };
    }

    return {
        file: "bash",
        args: [],
        cwd: server.stacksDir,
    };
}

function resolveDockerBinary() {
    for (const candidate of COMMON_DOCKER_BINARIES) {
        if (!candidate) {
            continue;
        }

        if (candidate === "docker") {
            if (commandExistsSync(candidate)) {
                return candidate;
            }
            continue;
        }

        if (fs.existsSync(candidate)) {
            return candidate;
        }
    }

    return "docker";
}
