<template>
    <div class="docker-admin">
        <div class="toolbar-card shadow-box big-padding mb-4">
            <div class="toolbar-header">
                <div>
                    <h3 class="mb-1">Docker Overview</h3>
                    <div class="text-muted">
                        Review images and containers on the selected active node.
                    </div>
                </div>
                <div class="toolbar-actions">
                    <button class="btn btn-normal" @click="loadImages">Refresh Images</button>
                    <button class="btn btn-danger" :disabled="selectedImageIDs.length === 0 || removingSelected" @click="removeSelectedImages">
                        {{ removingSelected ? "Removing..." : `Remove Selected (${selectedImageIDs.length})` }}
                    </button>
                    <button class="btn btn-danger" @click="pruneImages">Prune Unused</button>
                    <button class="btn btn-normal" @click="loadContainers">Refresh Containers</button>
                </div>
            </div>

            <div class="controls-grid docker-node-grid mt-3">
                <div>
                    <label class="form-label">Node</label>
                    <select v-model="selectedEndpoint" class="form-select">
                        <option v-for="option in endpointOptions" :key="option.value" :value="option.value">
                            {{ option.label }}
                        </option>
                    </select>
                </div>
                <div class="summary-card node-card">
                    <div class="summary-label">Selected Node</div>
                    <div class="node-name">{{ selectedEndpointLabel }}</div>
                </div>
            </div>

            <div class="summary-grid">
                <div class="summary-card">
                    <div class="summary-label">Images</div>
                    <div class="summary-value">{{ images.length }}</div>
                </div>
                <div class="summary-card">
                    <div class="summary-label">Used</div>
                    <div class="summary-value">{{ usedImageCount }}</div>
                </div>
                <div class="summary-card">
                    <div class="summary-label">Unused</div>
                    <div class="summary-value">{{ unusedImageCount }}</div>
                </div>
                <div class="summary-card">
                    <div class="summary-label">Containers</div>
                    <div class="summary-value">{{ containers.length }}</div>
                </div>
            </div>
        </div>

        <div class="section-card shadow-box big-padding mb-4">
            <div class="section-header">
                <div>
                    <h4 class="mb-1">Architecture &amp; Emulation</h4>
                    <div class="text-muted small">
                        Run AMD64 images on ARM64 (and the other way round) with QEMU when an image has no native build.
                    </div>
                </div>
                <div class="toolbar-actions">
                    <button class="btn btn-normal btn-sm" :disabled="platformBusy" @click="loadPlatform">
                        {{ platformBusy ? "Working..." : "Refresh" }}
                    </button>
                </div>
            </div>

            <div class="summary-grid mt-0 mb-3">
                <div class="summary-card">
                    <div class="summary-label">Docker Host</div>
                    <div class="summary-value small-value">{{ platformStatus?.hostPlatform || "..." }}</div>
                </div>
                <div class="summary-card">
                    <div class="summary-label">Can Run</div>
                    <div class="small-value">
                        <span v-for="p in platformStatus?.supported || []" :key="p" class="badge bg-secondary me-1 mb-1">{{ p }}</span>
                        <span v-if="platformStatus && platformStatus.supported.length === 0" class="text-muted">unknown</span>
                    </div>
                </div>
                <div class="summary-card">
                    <div class="summary-label">Emulators (binfmt)</div>
                    <div class="small-value">
                        <span v-for="e in platformStatus?.emulators || []" :key="e" class="badge me-1 mb-1" :class="e.startsWith('qemu-') ? 'bg-info text-dark' : 'bg-warning text-dark'">{{ e }}</span>
                        <span v-if="platformStatus && platformStatus.emulators.length === 0" class="text-muted">none</span>
                    </div>
                </div>
            </div>

            <div v-if="platformStatus && platformStatus.foreignHandlers.length > 0" class="alert alert-warning small">
                Non-QEMU binfmt handlers are registered on this host ({{ platformStatus.foreignHandlers.join(", ") }}), e.g. Box64/FEX.
                Dockge will not auto-install QEMU over them. Installing QEMU manually can change which handler runs x86_64 programs on the host.
            </div>

            <div class="controls-grid mb-3">
                <div>
                    <label class="form-label">Default stack platform</label>
                    <select v-model="platformSettings.defaultMode" class="form-select" @change="savePlatformSettings">
                        <option value="auto">Auto - native, emulate if no native image</option>
                        <option value="native">Native only (upstream Dockge behaviour)</option>
                        <option value="linux/amd64">Force AMD64 (linux/amd64)</option>
                        <option value="linux/arm64">Force ARM64 (linux/arm64)</option>
                        <option value="linux/arm/v7">Force ARMv7 (linux/arm/v7)</option>
                    </select>
                    <div class="form-text">Used by stacks that don't pick their own platform.</div>
                </div>
                <div>
                    <label class="form-label">Auto-install emulation</label>
                    <div class="form-check form-switch mt-2">
                        <input id="autoInstallEmulation" v-model="platformSettings.autoInstallEmulation" class="form-check-input" type="checkbox" @change="savePlatformSettings">
                        <label class="form-check-label" for="autoInstallEmulation">Install QEMU on deploy when a stack needs it</label>
                    </div>
                    <div class="form-text">QEMU registration is lost on reboot; Dockge re-installs it on the next deploy/start.</div>
                </div>
            </div>

            <div class="toolbar-actions">
                <button v-for="arch in emulationTargets" :key="'i' + arch" class="btn btn-primary btn-sm" :disabled="platformBusy" @click="installEmulation([arch])">
                    Install {{ arch.toUpperCase() }} emulation
                </button>
                <button v-for="p in testTargets" :key="'t' + p" class="btn btn-normal btn-sm" :disabled="platformBusy" @click="testPlatform(p)">
                    Test {{ p }}
                </button>
                <button v-if="qemuEmulators.length > 0" class="btn btn-danger btn-sm" :disabled="platformBusy" @click="uninstallEmulation">
                    Remove QEMU emulators
                </button>
            </div>

            <pre v-if="platformOutput" class="platform-output mt-3 mb-0">{{ platformOutput }}</pre>
        </div>

        <div class="section-card shadow-box big-padding mb-4">
            <div class="section-header">
                <div>
                    <h4 class="mb-1">Images</h4>
                    <div class="text-muted small">
                        Search by repository, tag, size, digest, or status.
                    </div>
                </div>
                <div class="section-count">
                    {{ filteredImages.length }} shown
                </div>
            </div>

            <div class="controls-grid mb-3">
                <div>
                    <label class="form-label">Search Images</label>
                    <input
                        v-model.trim="imageSearch"
                        type="text"
                        class="form-control"
                        placeholder="Search images"
                    >
                </div>
                <div>
                    <label class="form-label">Usage</label>
                    <select v-model="imageUsageFilter" class="form-select">
                        <option value="all">All images</option>
                        <option value="used">Used only</option>
                        <option value="unused">Unused only</option>
                    </select>
                </div>
                <div>
                    <label class="form-label">Per Page</label>
                    <select v-model.number="imagePerPage" class="form-select">
                        <option :value="8">8</option>
                        <option :value="12">12</option>
                        <option :value="20">20</option>
                        <option :value="30">30</option>
                    </select>
                </div>
            </div>

            <div v-if="filteredImages.length > 0" class="bulk-row mb-3">
                <label class="bulk-check">
                    <input
                        :checked="allVisibleImagesSelected"
                        type="checkbox"
                        @change="toggleVisibleImages($event.target.checked)"
                    >
                    <span>Select all visible</span>
                </label>
                <div class="bulk-meta">
                    {{ selectedImageIDs.length }} selected
                </div>
            </div>

            <div v-if="pagedImages.length === 0" class="empty-state">
                No images matched this filter.
            </div>

            <div v-else class="item-grid">
                <div v-for="image in pagedImages" :key="image.id" class="item-card">
                    <div class="item-top">
                        <label class="card-check">
                            <input v-model="selectedImageIDs" type="checkbox" :value="image.id">
                        </label>
                        <div class="item-title-group">
                            <div class="item-title">{{ image.repository }}</div>
                            <div class="item-subtitle">:{{ image.tag }}</div>
                        </div>
                        <span class="status-pill" :class="image.used ? 'status-used' : 'status-unused'">
                            {{ image.used ? "used" : "unused" }}
                        </span>
                    </div>

                    <div class="meta-list">
                        <div><strong>ID</strong> <span>{{ shortID(image.id) }}</span></div>
                        <div><strong>Size</strong> <span>{{ image.size }}</span></div>
                        <div><strong>Created</strong> <span>{{ image.createdSince }}</span></div>
                        <div><strong>Digest</strong> <span>{{ shortDigest(image.digest) }}</span></div>
                    </div>

                    <div class="item-actions">
                        <button class="btn btn-sm btn-outline-danger" @click="removeImage(image.id)">Remove</button>
                    </div>
                </div>
            </div>

            <div v-if="imageTotalPages > 1" class="pagination-row">
                <button class="btn btn-outline-secondary" :disabled="imagePage === 1" @click="imagePage -= 1">Previous</button>
                <button
                    v-for="pageNumber in imageTotalPages"
                    :key="`image-page-${pageNumber}`"
                    class="btn"
                    :class="imagePage === pageNumber ? 'btn-primary' : 'btn-outline-secondary'"
                    @click="imagePage = pageNumber"
                >
                    {{ pageNumber }}
                </button>
                <button class="btn btn-outline-secondary" :disabled="imagePage === imageTotalPages" @click="imagePage += 1">Next</button>
            </div>
        </div>

        <div class="section-card shadow-box big-padding">
            <div class="section-header">
                <div>
                    <h4 class="mb-1">Containers</h4>
                    <div class="text-muted small">
                        Search by name, image, or status, then control containers without a long list.
                    </div>
                </div>
                <div class="section-count">
                    {{ filteredContainers.length }} shown
                </div>
            </div>

            <div class="controls-grid mb-3">
                <div>
                    <label class="form-label">Search Containers</label>
                    <input
                        v-model.trim="containerSearch"
                        type="text"
                        class="form-control"
                        placeholder="Search containers"
                    >
                </div>
                <div>
                    <label class="form-label">Status</label>
                    <select v-model="containerStatusFilter" class="form-select">
                        <option value="all">All containers</option>
                        <option value="running">Running only</option>
                        <option value="stopped">Stopped only</option>
                    </select>
                </div>
                <div>
                    <label class="form-label">Per Page</label>
                    <select v-model.number="containerPerPage" class="form-select">
                        <option :value="6">6</option>
                        <option :value="10">10</option>
                        <option :value="16">16</option>
                        <option :value="24">24</option>
                    </select>
                </div>
            </div>

            <div v-if="pagedContainers.length === 0" class="empty-state">
                No containers matched this filter.
            </div>

            <div v-else class="item-grid">
                <div v-for="container in pagedContainers" :key="container.ID" class="item-card">
                    <div class="item-top">
                        <div class="item-title-group">
                            <div class="item-title">{{ container.Names }}</div>
                            <div class="item-subtitle">{{ container.Image }}</div>
                        </div>
                        <span class="status-pill" :class="isRunningContainer(container) ? 'status-used' : 'status-unused'">
                            {{ isRunningContainer(container) ? "running" : "stopped" }}
                        </span>
                    </div>

                    <div class="meta-list">
                        <div><strong>ID</strong> <span>{{ shortID(container.ID) }}</span></div>
                        <div><strong>State</strong> <span>{{ container.State || container.Status }}</span></div>
                        <div><strong>Status</strong> <span>{{ container.Status }}</span></div>
                        <div><strong>Ports</strong> <span>{{ container.Ports || "None" }}</span></div>
                    </div>

                    <div class="container-buttons">
                        <button class="btn btn-sm btn-outline-secondary" @click="containerAction(container.ID, 'start')">Start</button>
                        <button class="btn btn-sm btn-outline-secondary" @click="containerAction(container.ID, 'stop')">Stop</button>
                        <button class="btn btn-sm btn-outline-secondary" @click="containerAction(container.ID, 'restart')">Restart</button>
                        <button class="btn btn-sm btn-outline-danger" @click="containerAction(container.ID, 'rm')">Remove</button>
                    </div>
                </div>
            </div>

            <div v-if="containerTotalPages > 1" class="pagination-row">
                <button class="btn btn-outline-secondary" :disabled="containerPage === 1" @click="containerPage -= 1">Previous</button>
                <button
                    v-for="pageNumber in containerTotalPages"
                    :key="`container-page-${pageNumber}`"
                    class="btn"
                    :class="containerPage === pageNumber ? 'btn-primary' : 'btn-outline-secondary'"
                    @click="containerPage = pageNumber"
                >
                    {{ pageNumber }}
                </button>
                <button class="btn btn-outline-secondary" :disabled="containerPage === containerTotalPages" @click="containerPage += 1">Next</button>
            </div>
        </div>
    </div>
</template>

<script>
export default {
    data() {
        return {
            images: [],
            containers: [],
            selectedImageIDs: [],
            removingSelected: false,
            selectedEndpoint: "",
            imageSearch: "",
            imageUsageFilter: "all",
            imagePage: 1,
            imagePerPage: 12,
            containerSearch: "",
            containerStatusFilter: "all",
            containerPage: 1,
            containerPerPage: 10,
            platformStatus: null,
            platformSettings: {
                defaultMode: "auto",
                autoInstallEmulation: true,
            },
            platformBusy: false,
            platformOutput: "",
        };
    },
    computed: {
        endpointOptions() {
            return Object.keys(this.$root.agentList)
                .filter((endpoint) => this.$root.agentStatusList[endpoint] === "online")
                .map((endpoint) => ({
                    value: endpoint,
                    label: this.$root.endpointDisplayFunction(endpoint),
                }));
        },

        selectedEndpointLabel() {
            return this.$root.endpointDisplayFunction(this.selectedEndpoint);
        },

        usedImageCount() {
            return this.images.filter((image) => image.used).length;
        },

        unusedImageCount() {
            return this.images.filter((image) => !image.used).length;
        },

        filteredImages() {
            const query = this.imageSearch.toLowerCase();

            return this.images.filter((image) => {
                if (this.imageUsageFilter === "used" && !image.used) {
                    return false;
                }
                if (this.imageUsageFilter === "unused" && image.used) {
                    return false;
                }

                if (!query) {
                    return true;
                }

                const haystack = [
                    image.repository,
                    image.tag,
                    image.id,
                    image.size,
                    image.createdSince,
                    image.digest,
                    image.used ? "used" : "unused",
                ].join(" ").toLowerCase();

                return haystack.includes(query);
            });
        },

        imageTotalPages() {
            return Math.max(1, Math.ceil(this.filteredImages.length / this.imagePerPage));
        },

        pagedImages() {
            const start = (this.imagePage - 1) * this.imagePerPage;
            return this.filteredImages.slice(start, start + this.imagePerPage);
        },

        allVisibleImagesSelected() {
            if (this.pagedImages.length === 0) {
                return false;
            }
            return this.pagedImages.every((image) => this.selectedImageIDs.includes(image.id));
        },

        filteredContainers() {
            const query = this.containerSearch.toLowerCase();

            return this.containers.filter((container) => {
                const running = this.isRunningContainer(container);

                if (this.containerStatusFilter === "running" && !running) {
                    return false;
                }
                if (this.containerStatusFilter === "stopped" && running) {
                    return false;
                }

                if (!query) {
                    return true;
                }

                const haystack = [
                    container.Names,
                    container.Image,
                    container.Status,
                    container.State,
                    container.Ports,
                    container.ID,
                ].join(" ").toLowerCase();

                return haystack.includes(query);
            });
        },

        containerTotalPages() {
            return Math.max(1, Math.ceil(this.filteredContainers.length / this.containerPerPage));
        },

        hostArch() {
            return (this.platformStatus?.hostPlatform || "").split("/")[1] || "";
        },

        /** Foreign archs worth offering, host arch excluded. */
        emulationTargets() {
            return [ "amd64", "arm64", "arm" ].filter((arch) => arch !== this.hostArch);
        },

        testTargets() {
            return [ "linux/amd64", "linux/arm64" ];
        },

        qemuEmulators() {
            return (this.platformStatus?.emulators || []).filter((e) => e.startsWith("qemu-"));
        },

        pagedContainers() {
            const start = (this.containerPage - 1) * this.containerPerPage;
            return this.filteredContainers.slice(start, start + this.containerPerPage);
        },
    },
    watch: {
        selectedEndpoint() {
            this.selectedImageIDs = [];
            this.loadImages();
            this.loadContainers();
            this.loadPlatform();
        },
        imageSearch() {
            this.imagePage = 1;
        },
        imageUsageFilter() {
            this.imagePage = 1;
        },
        imagePerPage() {
            this.imagePage = 1;
        },
        imageTotalPages(newValue) {
            if (this.imagePage > newValue) {
                this.imagePage = newValue;
            }
        },
        containerSearch() {
            this.containerPage = 1;
        },
        containerStatusFilter() {
            this.containerPage = 1;
        },
        containerPerPage() {
            this.containerPage = 1;
        },
        containerTotalPages(newValue) {
            if (this.containerPage > newValue) {
                this.containerPage = newValue;
            }
        },
        "$root.agentStatusList": {
            handler() {
                if (!this.endpointOptions.some((option) => option.value === this.selectedEndpoint)) {
                    this.selectedEndpoint = this.endpointOptions[0]?.value ?? "";
                }
            },
            deep: true,
        },
    },
    mounted() {
        this.selectedEndpoint = this.endpointOptions[0]?.value ?? "";
        this.loadImages();
        this.loadContainers();
        this.loadPlatform();
    },
    methods: {
        loadPlatform() {
            this.platformBusy = true;
            this.$root.emitAgent(this.selectedEndpoint, "platformEmulationStatus", (res) => {
                this.platformBusy = false;
                if (res.ok) {
                    this.platformStatus = res.status;
                    this.platformSettings = { ...res.settings };
                } else {
                    this.$root.toastRes(res);
                }
            });
        },

        savePlatformSettings() {
            this.$root.emitAgent(this.selectedEndpoint, "platformSetSettings", this.platformSettings, (res) => {
                this.$root.toastRes(res);
                if (res.ok) {
                    this.platformSettings = { ...res.settings };
                }
            });
        },

        installEmulation(archs) {
            if (this.platformStatus?.foreignHandlers?.length > 0) {
                if (!confirm(`Other binfmt handlers are registered (${this.platformStatus.foreignHandlers.join(", ")}). Installing QEMU may take over running these binaries on the host. Continue?`)) {
                    return;
                }
            }
            this.platformBusy = true;
            this.platformOutput = `Installing ${archs.join(", ")} emulation...`;
            this.$root.emitAgent(this.selectedEndpoint, "platformInstallEmulation", archs, (res) => {
                this.platformBusy = false;
                this.$root.toastRes(res);
                this.platformOutput = res.output || res.msg || "";
                if (res.ok) {
                    this.platformStatus = res.status;
                }
            });
        },

        uninstallEmulation() {
            if (!confirm(`Remove ${this.qemuEmulators.join(", ")} from the host? Stacks running emulated images will stop working until it is installed again.`)) {
                return;
            }
            this.platformBusy = true;
            this.$root.emitAgent(this.selectedEndpoint, "platformUninstallEmulation", this.qemuEmulators, (res) => {
                this.platformBusy = false;
                this.$root.toastRes(res);
                this.platformOutput = res.output || res.msg || "";
                if (res.ok) {
                    this.platformStatus = res.status;
                }
            });
        },

        testPlatform(platform) {
            this.platformBusy = true;
            this.platformOutput = `Starting a ${platform} test container...`;
            this.$root.emitAgent(this.selectedEndpoint, "platformTest", platform, (res) => {
                this.platformBusy = false;
                if (!res.ok) {
                    this.$root.toastRes(res);
                    this.platformOutput = res.msg || "";
                    return;
                }
                const r = res.result;
                this.platformOutput = r.ok
                    ? `${platform}: OK - container reports CPU "${r.machine}"`
                    : `${platform}: FAILED\n${r.error}`;
            });
        },

        loadImages() {
            this.$root.emitAgent(this.selectedEndpoint, "dockerImageList", (res) => {
                if (res.ok) {
                    this.images = res.images;
                    this.selectedImageIDs = this.selectedImageIDs.filter((id) => this.images.some((image) => image.id === id));
                } else {
                    this.$root.toastRes(res);
                }
            });
        },
        pruneImages() {
            this.$root.emitAgent(this.selectedEndpoint, "pruneUnusedImages", (res) => {
                this.$root.toastRes(res);
                if (res.ok) {
                    this.loadImages();
                }
            });
        },
        removeImage(imageID) {
            this.$root.emitAgent(this.selectedEndpoint, "removeDockerImage", imageID, (res) => {
                this.$root.toastRes(res);
                if (res.ok) {
                    this.selectedImageIDs = this.selectedImageIDs.filter((id) => id !== imageID);
                    this.loadImages();
                }
            });
        },
        async removeSelectedImages() {
            if (this.selectedImageIDs.length === 0 || this.removingSelected) {
                return;
            }

            this.removingSelected = true;
            const imageIDs = [ ...this.selectedImageIDs ];
            let removed = 0;
            let failed = 0;

            for (const imageID of imageIDs) {
                const res = await new Promise((resolve) => {
                    this.$root.emitAgent(this.selectedEndpoint, "removeDockerImage", imageID, (response) => {
                        resolve(response);
                    });
                });

                this.$root.toastRes(res);

                if (res.ok) {
                    removed += 1;
                    this.selectedImageIDs = this.selectedImageIDs.filter((id) => id !== imageID);
                } else {
                    failed += 1;
                }
            }

            this.removingSelected = false;
            this.loadImages();

            if (failed === 0) {
                this.$root.toastRes({
                    ok: true,
                    msg: `Removed ${removed} image(s).`,
                });
            }
        },
        toggleVisibleImages(checked) {
            const visibleIDs = this.pagedImages.map((image) => image.id);

            if (checked) {
                this.selectedImageIDs = Array.from(new Set([ ...this.selectedImageIDs, ...visibleIDs ]));
                return;
            }

            this.selectedImageIDs = this.selectedImageIDs.filter((id) => !visibleIDs.includes(id));
        },
        loadContainers() {
            this.$root.emitAgent(this.selectedEndpoint, "dockerContainerList", (res) => {
                if (res.ok) {
                    this.containers = res.containers;
                } else {
                    this.$root.toastRes(res);
                }
            });
        },
        containerAction(containerID, action) {
            this.$root.emitAgent(this.selectedEndpoint, "dockerContainerAction", containerID, action, (res) => {
                this.$root.toastRes(res);
                if (res.ok) {
                    this.loadContainers();
                }
            });
        },
        shortID(value) {
            if (!value) {
                return "Unknown";
            }
            return value.length > 18 ? `${value.slice(0, 18)}...` : value;
        },
        shortDigest(value) {
            if (!value || value === "<none>") {
                return "No digest";
            }
            return value.length > 24 ? `${value.slice(0, 24)}...` : value;
        },
        isRunningContainer(container) {
            const state = String(container.State || container.Status || "").toLowerCase();
            return state.includes("running") || state.includes("healthy") || state.includes("up");
        },
    },
};
</script>

<style scoped lang="scss">
.small-value {
    font-size: 0.95rem;
    font-weight: 600;
}

.platform-output {
    white-space: pre-wrap;
    font-size: 0.8rem;
    padding: 10px;
    border-radius: 8px;
    background: rgba(0, 0, 0, 0.25);
    max-height: 240px;
    overflow: auto;
}
.docker-admin {
    display: grid;
    gap: 1.25rem;
}

.toolbar-card,
.section-card {
    border-radius: 1.2rem;
}

.toolbar-header,
.section-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
    margin-bottom: 1rem;
}

.toolbar-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
}

.summary-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 0.9rem;
}

.summary-card {
    padding: 1rem 1.1rem;
    border-radius: 1rem;
    background: rgba(255, 255, 255, 0.04);
}

.summary-label {
    font-size: 0.8rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    opacity: 0.7;
}

.summary-value {
    font-size: 1.9rem;
    font-weight: 700;
    line-height: 1.1;
    margin-top: 0.35rem;
}

.node-card {
    display: grid;
    align-content: center;
}

.node-name {
    font-size: 1rem;
    font-weight: 700;
    margin-top: 0.35rem;
    overflow-wrap: anywhere;
}

.docker-node-grid {
    grid-template-columns: minmax(220px, 1fr) minmax(220px, 1fr) minmax(140px, 0.8fr);
}

.controls-grid {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(180px, 1fr) minmax(140px, 0.8fr);
    gap: 0.9rem;
}

.bulk-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    padding: 0.8rem 1rem;
    border-radius: 0.9rem;
    background: rgba(255, 255, 255, 0.03);
}

.bulk-check,
.card-check {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
}

.bulk-check {
    font-weight: 600;
}

.bulk-meta {
    font-size: 0.9rem;
    opacity: 0.7;
}

.section-count {
    font-size: 0.9rem;
    opacity: 0.7;
    padding-top: 0.3rem;
}

.item-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    gap: 1rem;
}

.item-card {
    border-radius: 1rem;
    padding: 1rem;
    border: 1px solid rgba(255, 255, 255, 0.06);
    background: rgba(255, 255, 255, 0.02);
    display: grid;
    gap: 0.9rem;
}

.item-top {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
}

.card-check {
    margin-top: 0.2rem;
}

.item-title-group {
    min-width: 0;
}

.item-title {
    font-weight: 700;
    font-size: 1rem;
    word-break: break-word;
}

.item-subtitle {
    opacity: 0.72;
    font-size: 0.9rem;
    margin-top: 0.15rem;
    word-break: break-word;
}

.status-pill {
    border-radius: 999px;
    padding: 0.28rem 0.65rem;
    font-size: 0.74rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    white-space: nowrap;
}

.status-used {
    background: rgba(25, 135, 84, 0.22);
    color: #5fe0a2;
}

.status-unused {
    background: rgba(108, 117, 125, 0.28);
    color: #d4d8dd;
}

.meta-list {
    display: grid;
    gap: 0.45rem;
    font-size: 0.9rem;
}

.meta-list div {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
    gap: 0.65rem;
}

.meta-list span {
    overflow-wrap: anywhere;
    opacity: 0.82;
}

.item-actions,
.container-buttons,
.pagination-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
}

.pagination-row {
    justify-content: center;
    margin-top: 1.25rem;
}

.empty-state {
    padding: 1rem;
    border-radius: 0.9rem;
    background: rgba(255, 255, 255, 0.03);
    color: rgba(255, 255, 255, 0.7);
}

@media (max-width: 900px) {
    .toolbar-header,
    .section-header {
        flex-direction: column;
    }

    .controls-grid {
        grid-template-columns: 1fr;
    }

    .item-grid {
        grid-template-columns: 1fr;
    }
}
</style>
