/*
 * Multi-architecture support for Dockge stacks.
 *
 * Lets a stack choose which CPU platform its containers run as:
 *   - "native"       : do nothing, let Docker pick the host platform (upstream behaviour)
 *   - "auto"         : use the host platform when the image has it, otherwise fall back
 *                      to another platform (e.g. AMD64 on an ARM64 host) and run it
 *                      under QEMU emulation
 *   - "linux/amd64", "linux/arm64", "linux/arm/v7" : force every service to that platform
 *
 * The choice lives in the stack's compose file as `x-dockge: { platform: ... }`
 * (compose ignores `x-` keys), or falls back to the node-wide default setting.
 *
 * Dockge never rewrites the user's compose file for this. Instead it writes a
 * generated override file (.dockge.platform.yaml) next to it and adds it with -f.
 * Services that already declare `platform:` themselves are always left alone.
 */
import fs, { promises as fsAsync } from "fs";
import path from "path";
import yaml from "yaml";
import { DockgeServer } from "./dockge-server";
import { spawnDocker } from "./docker-cli";
import { Settings } from "./settings";
import { log } from "./log";

export const PLATFORM_OVERRIDE_FILE = ".dockge.platform.yaml";
export const BINFMT_IMAGE = "tonistiigi/binfmt:latest";
export const TEST_IMAGE = "alpine:latest";

export const PLATFORM_MODES = [ "native", "auto", "linux/amd64", "linux/arm64", "linux/arm/v7" ] as const;
export type PlatformMode = typeof PLATFORM_MODES[number];

export const SETTING_DEFAULT_MODE = "defaultStackPlatform";
export const SETTING_AUTO_INSTALL = "autoInstallEmulation";

/** Arch name (Docker style) -> name used by tonistiigi/binfmt --install */
const BINFMT_ARCH: Record<string, string> = {
    amd64: "amd64",
    arm64: "arm64",
    arm: "arm",
    "386": "386",
    riscv64: "riscv64",
    ppc64le: "ppc64le",
    s390x: "s390x",
};

export interface PlatformSettings {
    defaultMode: PlatformMode;
    autoInstallEmulation: boolean;
}

export interface EmulationStatus {
    hostPlatform: string;
    supported: string[];
    emulators: string[];
    /** binfmt handlers that are not QEMU (e.g. box64 / FEX). Installing QEMU next to these changes which one runs x86_64 binaries. */
    foreignHandlers: string[];
}

export interface PlatformDecision {
    service: string;
    image?: string;
    platform: string;
    reason: string;
}

export interface PreparedPlatform {
    mode: PlatformMode;
    decisions: PlatformDecision[];
    /** Platforms (not the host's) that need emulation for this stack */
    foreignPlatforms: string[];
}

export function isPlatformMode(value: unknown): value is PlatformMode {
    return typeof value === "string" && (PLATFORM_MODES as readonly string[]).includes(value);
}

export async function getPlatformSettings(): Promise<PlatformSettings> {
    const mode = await Settings.get(SETTING_DEFAULT_MODE);
    const autoInstall = await Settings.get(SETTING_AUTO_INSTALL);
    return {
        defaultMode: isPlatformMode(mode) ? mode : "auto",
        autoInstallEmulation: autoInstall === null || autoInstall === undefined ? true : Boolean(autoInstall),
    };
}

export async function setPlatformSettings(input: Partial<PlatformSettings>) {
    if (input.defaultMode !== undefined) {
        if (!isPlatformMode(input.defaultMode)) {
            throw new Error("Invalid platform mode");
        }
        await Settings.set(SETTING_DEFAULT_MODE, input.defaultMode, "platform");
    }
    if (input.autoInstallEmulation !== undefined) {
        await Settings.set(SETTING_AUTO_INSTALL, Boolean(input.autoInstallEmulation), "platform");
    }
}

/** Normalise "linux/arm64/v8" -> "linux/arm64", "x86_64" -> "amd64" etc. */
export function normalizePlatform(p: string): string {
    let [ os, arch, variant ] = p.trim().toLowerCase().split("/");
    if (!arch) {
        // only an arch was given
        arch = os;
        os = "linux";
    }
    const archMap: Record<string, string> = {
        x86_64: "amd64",
        x64: "amd64",
        aarch64: "arm64",
        armv7l: "arm",
        armhf: "arm",
        i386: "386",
        i686: "386",
    };
    arch = archMap[arch] || arch;
    if (arch === "arm64" && variant === "v8") {
        variant = "";
    }
    if (arch === "arm" && !variant && /armv7|armhf/.test(p.toLowerCase())) {
        variant = "v7";
    }
    return [ os, arch, variant ].filter(Boolean).join("/");
}

function archOf(platform: string) {
    return normalizePlatform(platform).split("/")[1] || "";
}

/** Does an image platform satisfy the wanted platform? ("linux/arm" matches any arm variant) */
function platformMatches(imagePlatform: string, wanted: string) {
    const a = normalizePlatform(imagePlatform).split("/");
    const b = normalizePlatform(wanted).split("/");
    if (a[0] !== b[0] || a[1] !== b[1]) {
        return false;
    }
    if (!b[2] || !a[2]) {
        return true;
    }
    return a[2] === b[2];
}

let hostPlatformCache: string | undefined;

export async function getHostPlatform(server: DockgeServer): Promise<string> {
    if (hostPlatformCache) {
        return hostPlatformCache;
    }
    try {
        const res = await spawnDocker(server, [ "version", "--format", "{{.Server.Os}}/{{.Server.Arch}}" ], undefined, {
            encoding: "utf-8",
            timeout: 15000,
        });
        const out = res.stdout?.toString().trim();
        if (out && out.includes("/")) {
            hostPlatformCache = normalizePlatform(out);
            return hostPlatformCache;
        }
    } catch (e) {
        log.warn("platform", "Unable to detect docker host platform: " + (e instanceof Error ? e.message : e));
    }
    // Fallback: the platform Dockge itself runs on
    return normalizePlatform(`linux/${process.arch === "x64" ? "amd64" : process.arch}`);
}

/**
 * Ask tonistiigi/binfmt (through the host's Docker daemon) which platforms the
 * kernel can run. Works the same whether Dockge runs natively or in a container,
 * because the check runs in a privileged helper container on the host.
 */
export async function getEmulationStatus(server: DockgeServer): Promise<EmulationStatus> {
    const hostPlatform = await getHostPlatform(server);
    const res = await spawnDocker(server, [ "run", "--privileged", "--rm", BINFMT_IMAGE ], undefined, {
        encoding: "utf-8",
        timeout: 180000,
    });
    const out = res.stdout?.toString() || "";
    const start = out.indexOf("{");
    let parsed: { supported?: string[], emulators?: string[] } = {};
    if (start >= 0) {
        try {
            parsed = JSON.parse(out.substring(start));
        } catch (e) {
            log.warn("platform", "Unable to parse binfmt output: " + out);
        }
    }
    const emulators = parsed.emulators || [];
    return {
        hostPlatform,
        supported: (parsed.supported || []).map(normalizePlatform),
        emulators,
        foreignHandlers: emulators.filter((name) => !name.startsWith("qemu-") && !name.startsWith("buildkit-qemu-") && name !== "status" && name !== "register"),
    };
}

export function binfmtInstallArgs(archs: string[]) {
    const names = archs.map((a) => BINFMT_ARCH[archOf(a)] || archOf(a)).filter(Boolean);
    return [ "run", "--privileged", "--rm", BINFMT_IMAGE, "--install", [ ...new Set(names) ].join(",") ];
}

export function binfmtUninstallArgs(emulators: string[]) {
    return [ "run", "--privileged", "--rm", BINFMT_IMAGE, "--uninstall", emulators.join(",") ];
}

export function platformTestArgs(platform: string) {
    return [ "run", "--rm", "--pull", "missing", "--platform", platform, TEST_IMAGE, "uname", "-m" ];
}

export async function installEmulation(server: DockgeServer, archs: string[]) {
    const res = await spawnDocker(server, binfmtInstallArgs(archs), undefined, {
        encoding: "utf-8",
        timeout: 300000,
    });
    return `${res.stdout?.toString() || ""}\n${res.stderr?.toString() || ""}`.trim();
}

export async function uninstallEmulation(server: DockgeServer, emulators: string[]) {
    const safe = emulators.filter((e) => /^qemu-[a-z0-9_]+$/.test(e));
    if (safe.length === 0) {
        throw new Error("Only qemu-* emulators installed by Dockge can be removed here");
    }
    const res = await spawnDocker(server, binfmtUninstallArgs(safe), undefined, {
        encoding: "utf-8",
        timeout: 300000,
    });
    return `${res.stdout?.toString() || ""}\n${res.stderr?.toString() || ""}`.trim();
}

/** Actually start a container for the platform and report what `uname -m` says. */
export async function testPlatform(server: DockgeServer, platform: string) {
    try {
        const res = await spawnDocker(server, platformTestArgs(normalizePlatform(platform)), undefined, {
            encoding: "utf-8",
            timeout: 300000,
        });
        const machine = res.stdout?.toString().trim().split("\n").pop() || "";
        return {
            ok: true,
            machine,
        };
    } catch (e) {
        const err = e as { stderr?: string, message?: string };
        return {
            ok: false,
            machine: "",
            error: (err.stderr?.toString() || err.message || "Unknown error").trim(),
        };
    }
}

const imagePlatformCache = new Map<string, { platforms: string[], time: number }>();
const IMAGE_CACHE_TTL = 10 * 60 * 1000;

/**
 * List the platforms an image is published for, using the registry manifest
 * (`docker manifest inspect -v`, works for multi-arch lists and single-arch images).
 * Falls back to a locally pulled copy. Returns [] when it can't tell.
 */
export async function getImagePlatforms(server: DockgeServer, image: string): Promise<string[]> {
    const cached = imagePlatformCache.get(image);
    if (cached && Date.now() - cached.time < IMAGE_CACHE_TTL) {
        return cached.platforms;
    }

    let platforms: string[] = [];
    try {
        const res = await spawnDocker(server, [ "manifest", "inspect", "-v", image ], undefined, {
            encoding: "utf-8",
            timeout: 30000,
        });
        const data = JSON.parse(res.stdout?.toString() || "null");
        const list = Array.isArray(data) ? data : [ data ];
        for (const item of list) {
            const p = item?.Descriptor?.platform;
            if (p?.os && p?.architecture && p.os !== "unknown" && p.architecture !== "unknown") {
                platforms.push(normalizePlatform([ p.os, p.architecture, p.variant ].filter(Boolean).join("/")));
            }
        }
    } catch (e) {
        log.debug("platform", `manifest inspect failed for ${image}: ${e instanceof Error ? e.message : e}`);
    }

    if (platforms.length === 0) {
        try {
            const res = await spawnDocker(server, [ "image", "inspect", "--format", "{{.Os}}/{{.Architecture}}/{{.Variant}}", image ], undefined, {
                encoding: "utf-8",
                timeout: 15000,
            });
            const out = res.stdout?.toString().trim();
            if (out) {
                platforms.push(normalizePlatform(out.replace(/\/$/, "")));
            }
        } catch (e) {
            // not available locally either
        }
    }

    platforms = [ ...new Set(platforms) ];
    if (platforms.length > 0) {
        imagePlatformCache.set(image, { platforms,
            time: Date.now() });
    }
    return platforms;
}

/** Order of platforms to try in auto mode, host first. */
export function fallbackOrder(hostPlatform: string): string[] {
    const host = normalizePlatform(hostPlatform);
    const arch = archOf(host);
    if (arch === "amd64") {
        return [ host, "linux/386", "linux/arm64", "linux/arm/v7" ];
    }
    if (arch === "arm64") {
        return [ host, "linux/amd64", "linux/arm/v7" ];
    }
    if (arch === "arm") {
        return [ host, "linux/amd64", "linux/arm64" ];
    }
    return [ host, "linux/amd64", "linux/arm64" ];
}

/** Read `x-dockge.platform` from a compose document. */
export function getStackPlatformMode(composeYAML: string): PlatformMode | undefined {
    try {
        const doc = yaml.parse(composeYAML);
        const mode = doc?.["x-dockge"]?.platform;
        return isPlatformMode(mode) ? mode : undefined;
    } catch (e) {
        return undefined;
    }
}

/**
 * Work out which services need a platform override.
 * @param services resolved services from `docker compose config --format json`
 */
export async function resolvePlatforms(server: DockgeServer, services: Record<string, { image?: string, build?: unknown, platform?: string }>, mode: PlatformMode, userPlatforms: Set<string>): Promise<PlatformDecision[]> {
    const decisions: PlatformDecision[] = [];
    if (mode === "native") {
        return decisions;
    }

    const host = await getHostPlatform(server);

    for (const [ name, service ] of Object.entries(services || {})) {
        if (userPlatforms.has(name)) {
            // The user set platform: in their own compose file, respect it.
            continue;
        }

        if (mode !== "auto") {
            decisions.push({
                service: name,
                image: service.image,
                platform: mode,
                reason: `forced to ${mode} by stack setting`,
            });
            continue;
        }

        // auto
        if (!service.image || service.build) {
            continue; // built locally -> native build
        }

        const available = await getImagePlatforms(server, service.image);
        if (available.length === 0) {
            log.info("platform", `${name}: could not read platforms of ${service.image}, leaving native`);
            continue;
        }

        const chosen = fallbackOrder(host).find((want) => available.some((have) => platformMatches(have, want)))
            || available.find((p) => p.startsWith("linux/"));

        if (!chosen || platformMatches(chosen, host)) {
            continue; // native image exists, nothing to do
        }

        decisions.push({
            service: name,
            image: service.image,
            platform: normalizePlatform(chosen),
            reason: `${service.image} has no ${host} image (has: ${available.join(", ")}), using ${chosen} via emulation`,
        });
    }

    return decisions;
}

export function buildOverrideYAML(mode: PlatformMode, host: string, decisions: PlatformDecision[]) {
    const services: Record<string, { platform: string }> = {};
    for (const d of decisions) {
        services[d.service] = { platform: d.platform };
    }
    const header = [
        "# Generated by Dockge - per-service platform overrides. Do not edit.",
        `# Stack platform mode: ${mode} | Docker host: ${host}`,
        "# Change it in the stack editor (Extra > Platform) or Settings > Docker.",
        ...decisions.map((d) => `#  - ${d.service}: ${d.reason}`),
        "",
    ].join("\n");
    return header + yaml.stringify({ services });
}

export async function writeOverride(stackDir: string, content: string | null) {
    const file = path.join(stackDir, PLATFORM_OVERRIDE_FILE);
    if (content === null) {
        if (fs.existsSync(file)) {
            await fsAsync.rm(file, { force: true });
        }
        return;
    }
    await fsAsync.writeFile(file, content);
}
