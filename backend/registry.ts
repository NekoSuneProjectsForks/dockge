/*
 * Private registry login/logout for the Docker host a Dockge node controls.
 * Uses the docker CLI's own credential store (~/.docker/config.json), so
 * `docker compose pull` picks the credentials up automatically.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { spawn } from "child_process";
import { DockgeServer } from "./dockge-server";
import { buildDockerCommand, getDockerExecutionSettings } from "./docker-cli";
import { ValidationError } from "./util-server";

export interface RegistryEntry {
    server: string;
    username?: string;
    credsStore?: string;
}

function dockerConfigPath() {
    const dir = process.env.DOCKER_CONFIG || path.join(os.homedir(), ".docker");
    return path.join(dir, "config.json");
}

/** Registries the docker CLI has credentials for (passwords are never returned). */
export async function listRegistries(server: DockgeServer): Promise<{ entries: RegistryEntry[], note?: string }> {
    const settings = await getDockerExecutionSettings(server);
    if (settings.mode === "wsl") {
        return {
            entries: [],
            note: "Docker runs inside WSL; logins are stored in the WSL user's ~/.docker/config.json and can't be listed from Windows. Login/logout still work.",
        };
    }

    const file = dockerConfigPath();
    if (!fs.existsSync(file)) {
        return { entries: [] };
    }

    try {
        const config = JSON.parse(fs.readFileSync(file, "utf-8"));
        const entries: RegistryEntry[] = [];
        const seen = new Set<string>();

        for (const [ srv, auth ] of Object.entries(config.auths || {})) {
            let username: string | undefined;
            const a = auth as { auth?: string, username?: string };
            if (a.username) {
                username = a.username;
            } else if (a.auth) {
                username = Buffer.from(a.auth, "base64").toString("utf-8").split(":")[0];
            }
            entries.push({ server: srv,
                username,
                credsStore: config.credsStore });
            seen.add(srv);
        }
        for (const [ srv, helper ] of Object.entries(config.credHelpers || {})) {
            if (!seen.has(srv)) {
                entries.push({ server: srv,
                    credsStore: String(helper) });
            }
        }
        return { entries };
    } catch (e) {
        return {
            entries: [],
            note: `Unable to read ${file}`,
        };
    }
}

function validateServer(serverName: string) {
    // hostname[:port][/path] - no spaces, no shell or flag tricks
    // (Docker Hub is stored as https://index.docker.io/v1/)
    if (!/^(https?:\/\/)?[A-Za-z0-9][A-Za-z0-9.-]*(:\d+)?(\/[A-Za-z0-9._/-]*)?$/.test(serverName)) {
        throw new ValidationError("Invalid registry address");
    }
}

function runDocker(file: string, args: string[], cwd: string | undefined, stdin?: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const child = spawn(file, args, { cwd });
        let out = "";
        child.stdout.on("data", (d) => (out += d.toString()));
        child.stderr.on("data", (d) => (out += d.toString()));
        child.on("error", reject);
        child.on("close", (code) => {
            if (code === 0) {
                resolve(out.trim());
            } else {
                reject(new Error(out.trim() || `docker exited with code ${code}`));
            }
        });
        if (stdin !== undefined) {
            child.stdin.write(stdin);
        }
        child.stdin.end();
    });
}

export async function registryLogin(server: DockgeServer, registry: string, username: string, password: string) {
    // Empty registry = Docker Hub
    if (registry) {
        validateServer(registry);
    }
    if (!username || /[\s]/.test(username) || username.startsWith("-")) {
        throw new ValidationError("Invalid username");
    }
    if (!password) {
        throw new ValidationError("Password / token is required");
    }

    const args = [ "login", "--username", username, "--password-stdin" ];
    if (registry) {
        args.push(registry);
    }
    const command = await buildDockerCommand(server, args);
    // Password goes through stdin, never on the command line.
    return runDocker(command.file, command.args, command.cwd, password);
}

export async function registryLogout(server: DockgeServer, registry: string) {
    if (registry) {
        validateServer(registry);
    }
    const args = [ "logout" ];
    if (registry) {
        args.push(registry);
    }
    const command = await buildDockerCommand(server, args);
    return runDocker(command.file, command.args, command.cwd);
}
