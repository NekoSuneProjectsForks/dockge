<div align="center" width="100%">
    <img src="./frontend/public/icon.svg" width="128" alt="" />
</div>

# Dockge

A fancy, easy-to-use and reactive self-hosted docker compose.yaml stack-oriented manager.

This repository is a fork of [louislam/dockge](https://github.com/louislam/dockge).

This fork includes many extra integrations, requested features, UI changes, and active layout updates. NekoSuneVR intends to keep this branch updated, but it is best treated as an early-access branch because a lot of changes happen here first.

[![GitHub Repo stars](https://img.shields.io/github/stars/louislam/dockge?logo=github&style=flat)](https://github.com/louislam/dockge) [![Docker Pulls](https://img.shields.io/docker/pulls/louislam/dockge?logo=docker)](https://hub.docker.com/r/louislam/dockge/tags) [![Docker Image Version (latest semver)](https://img.shields.io/docker/v/louislam/dockge/latest?label=docker%20image%20ver.)](https://hub.docker.com/r/louislam/dockge/tags) [![GitHub last commit (branch)](https://img.shields.io/github/last-commit/louislam/dockge/master?logo=github)](https://github.com/louislam/dockge/commits/master/)

<img src="https://github.com/louislam/dockge/assets/1336778/26a583e1-ecb1-4a8d-aedf-76157d714ad7" width="900" alt="" />

View Video: https://youtu.be/AWAlOQeNpgU?t=48

## ⭐ Features

- 🧑‍💼 Manage your `compose.yaml` files
  - Create/Edit/Start/Stop/Restart/Delete
  - Update Docker Images
- ⌨️ Interactive Editor for `compose.yaml`
- 🦦 Interactive Web Terminal
- 🕷️ (1.4.0 🆕) Multiple agents support - You can manage multiple stacks from different Docker hosts in one single interface
- 🏪 Convert `docker run ...` commands into `compose.yaml`
- 📙 File based structure - Dockge won't kidnap your compose files, they are stored on your drive as usual. You can interact with them using normal `docker compose` commands

<img src="https://github.com/louislam/dockge/assets/1336778/cc071864-592e-4909-b73a-343a57494002" width=300 />

- 🚄 Reactive - Everything is just responsive. Progress (Pull/Up/Down) and terminal output are in real-time
- 🐣 Easy-to-use & fancy UI - If you love Uptime Kuma's UI/UX, you will love this one too

![](https://github.com/louislam/dockge/assets/1336778/89fc1023-b069-42c0-a01c-918c495f1a6a)

## 🔧 How to Install

Requirements:
- [Docker](https://docs.docker.com/engine/install/) 20+ / Podman
- (Podman only) podman-docker (Debian: `apt install podman-docker`)
- OS:
  - Major Linux distros that can run Docker/Podman such as:
     - ✅ Ubuntu
     - ✅ Debian (Bullseye or newer)
     - ✅ Raspbian (Bullseye or newer)
     - ✅ CentOS
     - ✅ Fedora
     - ✅ ArchLinux
  - ❌ Debian/Raspbian Buster or lower is not supported
  - ✅ Windows 10 / 11 / Server 2022+ (native, with Docker Desktop or Docker in WSL2) - see [Windows](#-windows)
- Arch: armv7, arm64, amd64 (a.k.a x86_64)

### Basic

- Default Stacks Directory: `/opt/stacks`
- Default Port: 5001

```
# Create directories that store your stacks and stores Dockge's stack
mkdir -p /opt/stacks /opt/dockge
cd /opt/dockge

# Download the compose.yaml
curl https://raw.githubusercontent.com/louislam/dockge/master/compose.yaml --output compose.yaml

# Start the server
docker compose up -d

# If you are using docker-compose V1 or Podman
# docker-compose up -d
```

Dockge is now running on http://localhost:5001

### GPU Detection In Docker

If Dockge itself runs in a container, GPU detection only works when the Dockge container can see the host GPU information.

For Linux hosts:

- Intel / AMD: share `/dev/dri` and `/sys/class/drm`
- NVIDIA: share `nvidia-smi` if present, and mount `/proc/driver/nvidia` to a normal container path, not into `/proc`

Example additions for the `dockge` service:

```yaml
services:
  dockge:
    volumes:
      - /sys/class/drm:/sys/class/drm:ro
      - /proc/driver/nvidia:/run/dockge-host/proc-driver-nvidia:ro
      - /usr/bin/nvidia-smi:/usr/bin/nvidia-smi:ro
    devices:
      - /dev/dri:/dev/dri
```

Notes:

- `/dev/dri` is mainly useful for Intel and AMD GPUs, and some integrated GPUs.
- `/proc/driver/nvidia` and `nvidia-smi` are mainly useful for NVIDIA GPUs.
- Do not bind-mount host `/proc/driver/nvidia` into container `/proc/driver/nvidia`; Docker rejects mounts inside container `/proc`.
- Uncomment only the mounts that exist on your host. If a path does not exist, Docker may fail to start the container.

### Advanced

If you want to store your stacks in another directory, you can generate your compose.yaml file by using the following URL with custom query strings.

```
# Download your compose.yaml
curl "https://dockge.kuma.pet/compose.yaml?port=5001&stacksPath=/opt/stacks" --output compose.yaml
```

- port=`5001`
- stacksPath=`/opt/stacks`

Interactive compose.yaml generator is available on: 
https://dockge.kuma.pet

## 🪟 Windows

Dockge runs natively on Windows (no Linux VM for Dockge itself). It drives Docker through either:

- **Docker Desktop** (Linux containers mode) - default, or
- **Docker Engine inside a WSL2 distro** - pick *Settings → General → Docker Runtime Mode → Windows WSL2 docker* (and optionally the distro name).

Requirements: [Node.js 22 LTS](https://nodejs.org) (22.14+), [Git](https://git-scm.com/download/win), and Docker Desktop or Docker in WSL2.

```powershell
git clone https://github.com/NekoSuneProjectsForks/dockge.git
cd dockge

# First run installs dependencies and builds the UI, then starts Dockge on http://localhost:5001
powershell -ExecutionPolicy Bypass -File .\extra\windows\dockge.ps1

# Custom stacks folder / port
powershell -ExecutionPolicy Bypass -File .\extra\windows\dockge.ps1 -StacksDir D:\stacks -Port 5001

# After git pull
powershell -ExecutionPolicy Bypass -File .\extra\windows\dockge.ps1 -Rebuild
```

Or just double-click `extra\windows\dockge.cmd`.

Notes:

- Default stacks folder on Windows is `.\stacks` inside the Dockge folder. Set `-StacksDir` (or the `DOCKGE_STACKS_DIR` env var) to use another one.
- The **Console** page opens PowerShell (or a bash shell inside your WSL distro in WSL2 mode).
- If `npm ci` fails building `node-pty`, install *Visual Studio Build Tools* with the *Desktop development with C++* workload and run again with `-Rebuild`.
- To run Dockge at boot, register the script as a scheduled task (*Task Scheduler → At startup*) or wrap `npx tsx ./backend/index.ts` with a service manager such as [NSSM](https://nssm.cc/).
- Running the Dockge **container** on Docker Desktop also works, but relative bind mounts in your stacks need the stacks path to be identical inside and outside the container, which is awkward with Windows paths. The native install above avoids that.
- AMD64-only images run on Windows on ARM through Docker Desktop's built-in emulation (see the multi-arch section above).

## 🧩 AMD64 / ARM64 (multi-arch) stacks

Dockge itself is published for `linux/amd64`, `linux/arm64` and `linux/arm/v7`. On top of that, every stack can choose which CPU platform its containers run as, so AMD64-only images work on ARM64 hosts (Raspberry Pi, Oracle Ampere, etc.) through QEMU emulation:

| Mode | What happens |
|------|--------------|
| **Auto-detect** (default) | Nothing to configure. Dockge reads each image's manifest; it runs natively when it has a build for the host. If it doesn't (e.g. AMD64-only on ARM64), Dockge runs it as `linux/amd64` under emulation. |
| **Native only** | Upstream behaviour, Docker picks the host platform. |
| **Force AMD64 / ARM64 / ARMv7** | Every service in the stack uses that platform. |

- **No compose changes are needed.** Stacks without a setting use auto-detect, so an AMD64-only image just works on an ARM64 host.
- Overriding is optional: pick a mode in **Edit → Extra → Platform** (saved as `x-dockge:` → `platform:` in that stack's compose file), or change the default for the whole node in **Settings → Docker → Architecture & Emulation**.
- Dockge never rewrites your compose file for this. It writes `.dockge.platform.yaml` next to it and adds it with `-f`. Services that set `platform:` themselves are left alone.
- Emulation is provided by QEMU via the [`tonistiigi/binfmt`](https://github.com/tonistiigi/binfmt) helper container. With **Auto-install emulation** on, Dockge installs it the first time a stack needs it (and again after a reboot). You can also install/test/remove it from the settings page.
- If another binfmt handler such as Box64 or FEX is registered, Dockge won't auto-install QEMU over it. Install it manually from the settings page if you want QEMU to handle container binaries.
- Emulated containers are noticeably slower than native ones. Use a native image when one exists.

## How to Update

```bash
cd /opt/dockge
docker compose pull && docker compose up -d
```

## Local Changelog

This repo includes a local feature changelog at [CHANGELOG.md](./CHANGELOG.md) for the custom additions made here.

## Screenshots

![](https://github.com/louislam/dockge/assets/1336778/e7ff0222-af2e-405c-b533-4eab04791b40)


![](https://github.com/louislam/dockge/assets/1336778/7139e88c-77ed-4d45-96e3-00b66d36d871)

![](https://github.com/louislam/dockge/assets/1336778/f019944c-0e87-405b-a1b8-625b35de1eeb)

![](https://github.com/louislam/dockge/assets/1336778/a4478d23-b1c4-4991-8768-1a7cad3472e3)


## Motivations

- I have been using Portainer for some time, but for the stack management, I am sometimes not satisfied with it. For example, sometimes when I try to deploy a stack, the loading icon keeps spinning for a few minutes without progress. And sometimes error messages are not clear.
- Try to develop with ES Module + TypeScript

If you love this project, please consider giving it a ⭐.


## 🗣️ Community and Contribution

### Bug Report
https://github.com/louislam/dockge/issues

### Ask for Help / Discussions
https://github.com/louislam/dockge/discussions

### Translation
If you want to translate Dockge into your language, please read [Translation Guide](https://github.com/louislam/dockge/blob/master/frontend/src/lang/README.md)

### Create a Pull Request

Be sure to read the [guide](https://github.com/louislam/dockge/blob/master/CONTRIBUTING.md), as we don't accept all types of pull requests and don't want to waste your time.

## FAQ

#### "Dockge"?

"Dockge" is a coinage word which is created by myself. I originally hoped it sounds like `Dodge`, but apparently many people called it `Dockage`, it is also acceptable.

The naming idea came from Twitch emotes like `sadge`, `bedge` or `wokege`. They all end in `-ge`.

#### Can I manage a single container without `compose.yaml`?

The main objective of Dockge is to try to use the docker `compose.yaml` for everything. If you want to manage a single container, you can just use Portainer or Docker CLI.

#### Can I manage existing stacks?

Yes, you can. However, you need to move your compose file into the stacks directory:

1. Stop your stack
2. Move your compose file into `/opt/stacks/<stackName>/compose.yaml`
3. In Dockge, click the " Scan Stacks Folder" button in the top-right corner's dropdown menu
4. Now you should see your stack in the list

#### Is Dockge a Portainer replacement?

Yes or no. Portainer provides a lot of Docker features. While Dockge is currently only focusing on docker-compose with a better user interface and better user experience.

If you want to manage your container with docker-compose only, the answer may be yes.

If you still need to manage something like docker networks, single containers, the answer may be no.

#### Can I install both Dockge and Portainer?

Yes, you can.

## Others

Dockge is built on top of [Compose V2](https://docs.docker.com/compose/migrate/). `compose.yaml`  also known as `docker-compose.yml`.
