<template>
    <transition name="slide-fade" appear>
        <div>
            <h1 v-if="isAdd" class="mb-3">{{ $t("compose") }}</h1>
            <h1 v-else class="mb-3">
                <Uptime :stack="globalStack" :pill="true" /> {{ stack.name }}
                <span v-if="$root.agentCount > 1" class="agent-name">
                    ({{ endpointDisplay }})
                </span>
            </h1>

            <div v-if="stack.isManagedByDockge" class="mb-3">
                <div class="btn-group me-2" role="group">
                    <button v-if="isEditMode" class="btn btn-primary" :disabled="processing" @click="deployStack">
                        <font-awesome-icon icon="rocket" class="me-1" />
                        {{ $t("deployStack") }}
                    </button>

                    <button v-if="isEditMode" class="btn btn-normal" :disabled="processing" @click="saveStack">
                        <font-awesome-icon icon="save" class="me-1" />
                        {{ $t("saveStackDraft") }}
                    </button>

                    <button v-if="!isEditMode" class="btn btn-secondary" :disabled="processing" @click="enableEditMode">
                        <font-awesome-icon icon="pen" class="me-1" />
                        {{ $t("editStack") }}
                    </button>

                    <button v-if="!isEditMode && !active" class="btn btn-primary" :disabled="processing" @click="startStack">
                        <font-awesome-icon icon="play" class="me-1" />
                        {{ $t("startStack") }}
                    </button>

                    <button v-if="!isEditMode && active" class="btn btn-normal " :disabled="processing" @click="restartStack">
                        <font-awesome-icon icon="rotate" class="me-1" />
                        {{ $t("restartStack") }}
                    </button>

                    <button v-if="!isEditMode" class="btn btn-normal" :disabled="processing" @click="updateStack">
                        <font-awesome-icon icon="cloud-arrow-down" class="me-1" />
                        {{ $t("updateStack") }}
                    </button>

                    <button v-if="!isEditMode && active" class="btn btn-normal" :disabled="processing" @click="stopStack">
                        <font-awesome-icon icon="stop" class="me-1" />
                        {{ $t("stopStack") }}
                    </button>

                    <button v-if="!isEditMode && active" class="btn btn-normal" :disabled="processing" @click="pauseStack">
                        <font-awesome-icon icon="pause" class="me-1" />
                        {{ $t("pauseStack", "Pause") }}
                    </button>

                    <button v-if="!isEditMode && paused" class="btn btn-primary" :disabled="processing" @click="unpauseStack">
                        <font-awesome-icon icon="play" class="me-1" />
                        {{ $t("unpauseStack", "Resume") }}
                    </button>

                    <BDropdown right text="" variant="normal">
                        <BDropdownItem @click="downStack">
                            <font-awesome-icon icon="stop" class="me-1" />
                            {{ $t("downStack") }}
                        </BDropdownItem>
                    </BDropdown>
                </div>

                <button v-if="processing && showProgressTerminal && stack.name" class="btn btn-warning" @click="cancelStackOperation">
                    <font-awesome-icon icon="times" class="me-1" />
                    Cancel Running Operation
                </button>

                <button v-if="isEditMode && !isAdd" class="btn btn-normal" :disabled="processing" @click="discardStack">{{ $t("discardStack") }}</button>

                <button v-if="!isEditMode && $root.isAdmin && transferTargets.length > 0" class="btn btn-normal" :disabled="processing || transferring" @click="openTransferDialog">
                    <font-awesome-icon icon="right-left" class="me-1" />
                    {{ $t("transferStack", "Transfer to Node") }}
                </button>

                <button v-if="!isEditMode" class="btn btn-danger" :disabled="processing" @click="showDeleteDialog = !showDeleteDialog">
                    <font-awesome-icon icon="trash" class="me-1" />
                    {{ $t("deleteStack") }}
                </button>
            </div>

            <!-- URLs -->
            <div v-if="urls.length > 0" class="mb-3">
                <a v-for="(link, index) in urls" :key="index" target="_blank" :href="link.url">
                    <span class="badge bg-secondary me-2">{{ link.display }}</span>
                </a>
            </div>

            <!-- Platform / CPU architecture -->
            <div v-if="stack.isManagedByDockge && !isAdd && !isEditMode" class="mb-3 platform-row">
                <span class="badge bg-secondary me-2" :title="'Set in Edit > Extra > Platform'">
                    <font-awesome-icon icon="microchip" class="me-1" />
                    {{ !stackPlatform && effectivePlatformMode === "auto" ? "Platform: auto-detect" : platformModeLabel(effectivePlatformMode) }}<span v-if="!stackPlatform && effectivePlatformMode !== 'auto'"> (node default)</span>
                </span>
                <span v-if="hostPlatform" class="badge bg-dark me-2">Host: {{ hostPlatform }}</span>
                <button class="btn btn-sm btn-normal" :disabled="platformPreviewLoading" @click="previewPlatform">
                    {{ platformPreviewLoading ? "Checking..." : "Check image architectures" }}
                </button>
                <div v-if="platformPreview" class="small mt-2">
                    <div v-if="platformPreview.mode === 'native'" class="text-muted">
                        Native mode: Docker picks the host architecture. Images without a {{ hostPlatform }} build will fail to pull.
                    </div>
                    <div v-else-if="platformPreview.decisions.length === 0" class="text-success">
                        All services run natively on {{ hostPlatform }}.
                    </div>
                    <ul v-else class="mb-0 ps-3">
                        <li v-for="d in platformPreview.decisions" :key="d.service">
                            <strong>{{ d.service }}</strong> &rarr; {{ d.platform }}
                            <span v-if="isForeignPlatform(d.platform)" class="badge bg-warning text-dark ms-1">emulated</span>
                            <div class="text-muted">{{ d.reason }}</div>
                        </li>
                    </ul>
                </div>
            </div>

            <!-- Progress Terminal -->
            <transition name="slide-fade" appear>
                <Terminal
                    v-show="showProgressTerminal"
                    ref="progressTerminal"
                    class="mb-3 terminal"
                    mode="progress"
                    :name="terminalName"
                    :endpoint="endpoint"
                    :rows="progressTerminalRows"
                    @has-data="showProgressTerminal = true; submitted = true;"
                ></Terminal>
            </transition>

            <div v-if="stack.isManagedByDockge" class="row">
                <div class="col-lg-6">
                    <!-- General -->
                    <div v-if="isAdd">
                        <h4 class="mb-3">{{ $t("general") }}</h4>
                        <div class="shadow-box big-padding mb-3">
                            <!-- Stack Name -->
                            <div>
                                <label for="name" class="form-label">{{ $t("stackName") }}</label>
                                <input id="name" v-model="stack.name" type="text" class="form-control" required @blur="stackNameToLowercase">
                                <div class="form-text">{{ $t("Lowercase only") }}</div>
                            </div>

                            <!-- Endpoint -->
                            <div class="mt-3">
                                <label for="name" class="form-label">{{ $t("dockgeAgent") }}</label>
                                <select v-model="stack.endpoint" class="form-select">
                                    <option v-for="(agent, agentEndpoint) in $root.agentList" :key="agentEndpoint" :value="agentEndpoint" :disabled="$root.agentStatusList[agentEndpoint] != 'online'">
                                        ({{ $root.agentStatusList[agentEndpoint] }}) {{ $root.endpointDisplayFunction(agentEndpoint) }}
                                    </option>
                                </select>
                            </div>
                        </div>
                    </div>

                    <!-- Containers -->
                    <h4 class="mb-3">{{ $tc("container", 2) }}</h4>

                    <div v-if="isEditMode" class="input-group mb-3">
                        <input
                            v-model="newContainerName"
                            :placeholder="$t(`New Container Name...`)"
                            class="form-control"
                            @keyup.enter="addContainer"
                        />
                        <button class="btn btn-primary" @click="addContainer">
                            {{ $t("addContainer") }}
                        </button>
                    </div>

                    <div ref="containerList">
                        <Container
                            v-for="(service, name) in jsonConfig.services"
                            :key="name"
                            :name="name"
                            :is-edit-mode="isEditMode"
                            :first="name === Object.keys(jsonConfig.services)[0]"
                            :status="serviceStatusList[name]?.state"
                            :ports="serviceStatusList[name]?.ports"
                            :stats="resourceStatsList[name]"
                        />
                    </div>

                    <button v-if="false && isEditMode && jsonConfig.services && Object.keys(jsonConfig.services).length > 0" class="btn btn-normal mb-3" @click="addContainer">{{ $t("addContainer") }}</button>

                    <!-- General -->
                    <div v-if="isEditMode">
                        <h4 class="mb-3">{{ $t("extra") }}</h4>
                        <div class="shadow-box big-padding mb-3">
                            <!-- URLs -->
                            <div class="mb-4">
                                <label class="form-label">
                                    {{ $tc("url", 2) }}
                                </label>
                                <ArrayInput name="urls" :display-name="$t('url')" placeholder="https://" object-type="x-dockge" />
                            </div>

                            <!-- Platform -->
                            <div class="mb-2">
                                <label class="form-label">Platform (CPU architecture)</label>
                                <select v-model="stackPlatform" class="form-select">
                                    <option value="">{{ platformDefaultMode === "auto" ? "Auto-detect from image (default)" : `Node default: ${platformModeLabel(platformDefaultMode)}` }}</option>
                                    <option v-for="mode in platformOverrideModes" :key="mode" :value="mode">{{ platformModeLabel(mode) }}</option>
                                </select>
                                <div class="form-text">
                                    <span v-if="hostPlatform">Docker host is <strong>{{ hostPlatform }}</strong>. </span>
                                    Nothing to add to your compose file: Dockge reads each image's manifest and runs the ARM64 or AMD64 build
                                    that fits this host, using QEMU emulation only when the image has no native build (e.g. AMD64-only on ARM64).
                                    Pick another option only to override it; that choice is saved as <code>x-dockge.platform</code>.
                                    Services with their own <code>platform:</code> are left alone.
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Combined Terminal Output -->
                    <div v-show="!isEditMode">
                        <h4 class="mb-3">{{ $t("terminal") }}</h4>
                        <Terminal
                            ref="combinedTerminal"
                            class="mb-3 terminal"
                            filterable
                            :name="combinedTerminalName"
                            :endpoint="endpoint"
                            :rows="combinedTerminalRows"
                            :cols="combinedTerminalCols"
                            style="height: 360px;"
                        ></Terminal>
                    </div>
                </div>
                <div class="col-lg-6">
                    <div class="d-flex align-items-center justify-content-between mb-3">
                        <h4 class="mb-0">{{ stack.composeFileName }}</h4>
                        <div class="btn-group btn-group-sm">
                            <button class="btn btn-normal" :title="$t('copyToClipboard', 'Copy to clipboard')" @click="copyComposeYAML">
                                <font-awesome-icon :icon="yamlCopied ? 'check' : 'copy'" />
                            </button>
                            <button class="btn btn-normal" :title="editorFullscreen ? $t('exitFullscreen', 'Exit fullscreen (Esc)') : $t('fullscreen', 'Fullscreen')" @click="toggleEditorFullscreen">
                                <font-awesome-icon :icon="editorFullscreen ? 'compress' : 'expand'" />
                            </button>
                        </div>
                    </div>

                    <!-- YAML editor -->
                    <div class="shadow-box mb-3 editor-box" :class="{'edit-mode' : isEditMode, 'editor-fullscreen': editorFullscreen}">
                        <button v-if="editorFullscreen" class="btn btn-normal btn-sm editor-fullscreen-close" @click="toggleEditorFullscreen">
                            <font-awesome-icon icon="compress" class="me-1" /> {{ $t("exitFullscreen", "Exit fullscreen (Esc)") }}
                        </button>
                        <code-mirror
                            ref="editor"
                            v-model="stack.composeYAML"
                            :extensions="extensions"
                            minimal
                            wrap="true"
                            dark="true"
                            tab="true"
                            :disabled="!isEditMode"
                            :hasFocus="editorFocus"
                            @change="yamlCodeChange"
                        />
                    </div>
                    <div v-if="isEditMode" class="mb-3">
                        {{ yamlError }}
                    </div>

                    <!-- ENV editor -->
                    <div v-if="isEditMode">
                        <h4 class="mb-3">.env</h4>
                        <div class="shadow-box mb-3 editor-box" :class="{'edit-mode' : isEditMode}">
                            <code-mirror
                                ref="editor"
                                v-model="stack.composeENV"
                                :extensions="extensionsEnv"
                                minimal
                                wrap="true"
                                dark="true"
                                tab="true"
                                :disabled="!isEditMode"
                                :hasFocus="editorFocus"
                                @change="yamlCodeChange"
                            />
                        </div>
                    </div>

                    <div v-if="isEditMode">
                        <!-- Volumes -->
                        <div v-if="false">
                            <h4 class="mb-3">{{ $tc("volume", 2) }}</h4>
                            <div class="shadow-box big-padding mb-3">
                            </div>
                        </div>

                        <!-- Networks -->
                        <h4 class="mb-3">{{ $tc("network", 2) }}</h4>
                        <div class="shadow-box big-padding mb-3">
                            <NetworkInput />
                        </div>
                    </div>

                    <!-- <div class="shadow-box big-padding mb-3">
                        <div class="mb-3">
                            <label for="name" class="form-label"> Search Templates</label>
                            <input id="name" v-model="name" type="text" class="form-control" placeholder="Search..." required>
                        </div>

                        <prism-editor v-if="false" v-model="yamlConfig" class="yaml-editor" :highlight="highlighter" line-numbers @input="yamlCodeChange"></prism-editor>
                    </div>-->
                </div>
            </div>

            <div v-if="!stack.isManagedByDockge && !processing">
                {{ $t("stackNotManagedByDockgeMsg") }}
            </div>

            <!-- Delete Dialog -->
            <BModal v-model="showDeleteDialog" :cancelTitle="$t('cancel')" :okTitle="$t('deleteStack')" okVariant="danger" @ok="deleteDialog">
                {{ $t("deleteStackMsg") }}
                <div class="form-check mt-3">
                    <input id="keepStackFiles" v-model="keepStackFiles" class="form-check-input" type="checkbox">
                    <label class="form-check-label" for="keepStackFiles">
                        {{ $t("keepStackFiles", "Keep stack files (compose.yaml, .env and data folders stay on disk, only containers are removed)") }}
                    </label>
                </div>
            </BModal>

            <!-- Transfer Dialog -->
            <BModal v-model="showTransferDialog" :cancelTitle="$t('cancel')" :okTitle="$t('transferStack', 'Transfer')" okVariant="primary" :okDisabled="transferTarget === null || transferring" @ok.prevent="confirmTransfer">
                <p>{{ $t("transferStackMsg", "Copy this stack to another node and deploy it there: the stack folder, its named volumes and bind-mounted folders outside the stack folder, with file ownership and permissions kept. The stack is stopped during the copy, and removed from this node after a successful deploy on the target (named volumes stay on this node until you remove them).") }}</p>

                <label class="form-label">{{ $t("targetNode", "Target Node") }}</label>
                <select v-model="transferTarget" class="form-select">
                    <option :value="null" disabled>{{ $t("selectNode", "Select a node...") }}</option>
                    <option v-for="endpoint in transferTargets" :key="endpoint" :value="endpoint">
                        {{ $root.endpointDisplayFunction(endpoint) }}
                    </option>
                </select>

                <div v-if="transferring" class="mt-3">
                    <div class="d-flex justify-content-between small text-muted mb-1">
                        <span>
                            <font-awesome-icon icon="spinner" spin class="me-1" />
                            {{ transferStageLabel }}
                        </span>
                        <span>{{ transferPercent }}%</span>
                    </div>
                    <div class="progress" style="height: 18px;">
                        <div
                            class="progress-bar progress-bar-striped progress-bar-animated"
                            role="progressbar"
                            :style="{ width: transferPercent + '%' }"
                            :aria-valuenow="transferPercent"
                            aria-valuemin="0"
                            aria-valuemax="100"
                        ></div>
                    </div>
                    <div class="small text-muted mt-1">
                        {{ $t("transferKeepOpen", "Keep this page open until the transfer finishes.") }}
                    </div>
                </div>
            </BModal>
        </div>
    </transition>
</template>

<script>
import CodeMirror from "vue-codemirror6";
import { yaml } from "@codemirror/lang-yaml";
import { python } from "@codemirror/lang-python";
import { dracula as editorTheme } from "thememirror";
import { lineNumbers, EditorView } from "@codemirror/view";
import { parseDocument, Document } from "yaml";

import { FontAwesomeIcon } from "@fortawesome/vue-fontawesome";
import {
    COMBINED_TERMINAL_COLS,
    COMBINED_TERMINAL_ROWS,
    copyYAMLComments, envsubstYAML,
    getCombinedTerminalName,
    getComposeTerminalName,
    PROGRESS_TERMINAL_ROWS,
    RUNNING,
    PAUSED,
} from "../../../common/util-common";
import { BModal } from "bootstrap-vue-next";
import NetworkInput from "../components/NetworkInput.vue";
import dotenv from "dotenv";
import { ref } from "vue";

const template = `
services:
  nginx:
    image: nginx:latest
    restart: unless-stopped
    ports:
      - "8080:80"
`;
const envDefault = "# VARIABLE=value #comment";

let yamlErrorTimeout = null;

let serviceStatusTimeout = null;

export default {
    components: {
        NetworkInput,
        FontAwesomeIcon,
        CodeMirror,
        BModal,
    },
    beforeRouteUpdate(to, from, next) {
        this.exitConfirm(next);
    },
    beforeRouteLeave(to, from, next) {
        this.exitConfirm(next);
    },
    setup() {
        const editorFocus = ref(false);

        const focusEffectHandler = (state, focusing) => {
            editorFocus.value = focusing;
            return null;
        };

        const extensions = [
            editorTheme,
            yaml(),
            lineNumbers(),
            EditorView.focusChangeEffect.of(focusEffectHandler)
        ];

        const extensionsEnv = [
            editorTheme,
            python(),
            lineNumbers(),
            EditorView.focusChangeEffect.of(focusEffectHandler)
        ];

        return { extensions,
            extensionsEnv,
            editorFocus };
    },
    yamlDoc: null,  // For keeping the yaml comments
    data() {
        return {
            jsonConfig: {},
            envsubstJSONConfig: {},
            hostPlatform: "",
            platformDefaultMode: "auto",
            platformModes: [ "auto", "native", "linux/amd64", "linux/arm64", "linux/arm/v7" ],
            platformPreview: null,
            platformPreviewLoading: false,
            yamlError: "",
            processing: true,
            showProgressTerminal: false,
            progressTerminalRows: PROGRESS_TERMINAL_ROWS,
            combinedTerminalRows: COMBINED_TERMINAL_ROWS,
            combinedTerminalCols: COMBINED_TERMINAL_COLS,
            stack: {

            },
            serviceStatusList: {},
            resourceStatsList: {},
            isEditMode: false,
            submitted: false,
            showDeleteDialog: false,
            keepStackFiles: false,
            isUnmounted: false,
            yamlCopied: false,
            editorFullscreen: false,
            showTransferDialog: false,
            transferTarget: null,
            transferring: false,
            activeTransferId: null,
            newContainerName: "",
            stopServiceStatusTimeout: false,
        };
    },
    computed: {
        endpointDisplay() {
            return this.$root.endpointDisplayFunction(this.endpoint);
        },

        /**
         * Other connected (online) nodes this stack can be transferred to.
         * Only real agents addressed by ip:port are offered - the empty ""
         * endpoint (the local/main node) is excluded so transfers always go to
         * an already-connected node, never the null/local endpoint.
         * Also excludes the node the stack currently lives on.
         * @returns {string[]} List of target endpoints (ip:port)
         */
        transferTargets() {
            return Object.keys(this.$root.agentList)
                .filter(endpoint => endpoint !== ""
                    && endpoint !== this.endpoint
                    && this.$root.agentStatusList[endpoint] === "online");
        },

        /**
         * Live progress for the active transfer, pushed by the server.
         * @returns {object|null} { stage, percent } or null
         */
        transferProgress() {
            if (!this.activeTransferId) {
                return null;
            }
            return this.$root.transferProgressMap[this.activeTransferId] || null;
        },

        transferPercent() {
            return Math.round(this.transferProgress?.percent || 0);
        },

        transferStageLabel() {
            const labels = {
                stop: this.$t("transferStageStop", "Stopping stack on source node for a consistent copy..."),
                volumes: this.$t("transferStageVolumes", "Copying volumes and outside folders on source node..."),
                zip: this.$t("transferStageZip", "Packing on source node..."),
                transfer: this.$t("transferStageTransfer", "Transferring..."),
                unzip: this.$t("transferStageUnzip", "Unpacking on target node..."),
                restore: this.$t("transferStageRestore", "Restoring volumes and outside folders on target node..."),
                deploy: this.$t("transferStageDeploy", "Deploying on target node..."),
                done: this.$t("transferStageDone", "Finishing up..."),
            };
            return labels[this.transferProgress?.stage] || this.$t("transferStagePreparing", "Preparing...");
        },

        urls() {
            if (!this.envsubstJSONConfig["x-dockge"] || !this.envsubstJSONConfig["x-dockge"].urls || !Array.isArray(this.envsubstJSONConfig["x-dockge"].urls)) {
                return [];
            }

            let urls = [];
            for (const url of this.envsubstJSONConfig["x-dockge"].urls) {
                let display;
                try {
                    let obj = new URL(url);
                    let pathname = obj.pathname;
                    if (pathname === "/") {
                        pathname = "";
                    }
                    display = obj.host + pathname + obj.search;
                } catch (e) {
                    display = url;
                }

                urls.push({
                    display,
                    url,
                });
            }
            return urls;
        },

        isAdd() {
            return this.$route.path === "/compose" && !this.submitted;
        },

        /**
         * Get the stack from the global stack list, because it may contain more real-time data like status
         * @return {*}
         */
        globalStack() {
            return this.$root.completeStackList[this.stack.name + "_" + this.endpoint];
        },

        status() {
            return this.globalStack?.status;
        },

        active() {
            return this.status === RUNNING;
        },

        paused() {
            return this.status === PAUSED;
        },

        terminalName() {
            if (!this.stack.name) {
                return "";
            }
            return getComposeTerminalName(this.endpoint, this.stack.name);
        },

        combinedTerminalName() {
            if (!this.stack.name) {
                return "";
            }
            return getCombinedTerminalName(this.endpoint, this.stack.name);
        },

        networks() {
            return this.jsonConfig.networks;
        },

        stackPlatform: {
            get() {
                return this.jsonConfig?.["x-dockge"]?.platform || "";
            },
            set(value) {
                if (value) {
                    if (!this.jsonConfig["x-dockge"] || typeof this.jsonConfig["x-dockge"] !== "object") {
                        this.jsonConfig["x-dockge"] = {};
                    }
                    this.jsonConfig["x-dockge"].platform = value;
                } else if (this.jsonConfig["x-dockge"]) {
                    delete this.jsonConfig["x-dockge"].platform;
                    if (Object.keys(this.jsonConfig["x-dockge"]).length === 0) {
                        delete this.jsonConfig["x-dockge"];
                    }
                }
            },
        },

        // Options offered besides the default; "auto" is only listed when the node default is something else.
        platformOverrideModes() {
            return this.platformModes.filter((mode) => mode !== this.platformDefaultMode);
        },

        effectivePlatformMode() {
            return this.stackPlatform || this.platformDefaultMode;
        },

        endpoint() {
            return this.stack.endpoint || this.$route.params.endpoint || "";
        },

        url() {
            if (this.stack.endpoint) {
                return `/compose/${this.stack.name}/${this.stack.endpoint}`;
            } else {
                return `/compose/${this.stack.name}`;
            }
        },
    },
    watch: {
        "stack.composeYAML": {
            handler() {
                if (this.editorFocus) {
                    console.debug("yaml code changed");
                    this.yamlCodeChange();
                }
            },
            deep: true,
        },

        "stack.composeENV": {
            handler() {
                if (this.editorFocus) {
                    console.debug("env code changed");
                    this.yamlCodeChange();
                }
            },
            deep: true,
        },

        jsonConfig: {
            handler() {
                if (!this.editorFocus) {
                    console.debug("jsonConfig changed");

                    let doc = new Document(this.jsonConfig);

                    // Stick back the yaml comments
                    if (this.yamlDoc) {
                        copyYAMLComments(doc, this.yamlDoc);
                    }

                    this.stack.composeYAML = doc.toString();
                    this.yamlDoc = doc;
                }
            },
            deep: true,
        },

        endpoint() {
            this.loadPlatformInfo();
        },

        $route(to, from) {

        }
    },
    mounted() {
        this.loadPlatformInfo();
        window.addEventListener("keydown", this.onEditorKeydown);

        if (this.isAdd) {
            this.processing = false;
            this.isEditMode = true;

            let composeYAML;
            let composeENV;

            if (this.$root.composeTemplate) {
                composeYAML = this.$root.composeTemplate;
                this.$root.composeTemplate = "";
            } else if (this.$root.info?.defaultComposeTemplate?.trim()) {
                composeYAML = this.$root.info.defaultComposeTemplate;
            } else {
                composeYAML = template;
            }
            if (this.$root.envTemplate) {
                composeENV = this.$root.envTemplate;
                this.$root.envTemplate = "";
            } else {
                composeENV = envDefault;
            }

            // Default Values
            this.stack = {
                name: "",
                composeYAML,
                composeENV,
                isManagedByDockge: true,
                endpoint: "",
            };

            this.yamlCodeChange();

        } else {
            this.stack.name = this.$route.params.stackName;
            this.loadStack();
        }

        this.requestServiceStatus();
    },
    unmounted() {
        this.isUnmounted = true;
        window.removeEventListener("keydown", this.onEditorKeydown);
        if (this.editorFullscreen) {
            document.body.style.overflow = "";
        }
    },
    methods: {
        loadPlatformInfo() {
            this.$root.emitAgent(this.endpoint, "platformInfo", (res) => {
                if (res.ok) {
                    this.hostPlatform = res.hostPlatform;
                    this.platformDefaultMode = res.settings?.defaultMode || "auto";
                }
            });
        },

        platformModeLabel(mode) {
            switch (mode) {
                case "auto": return "Auto-detect from image";
                case "native": return "Native only";
                case "linux/amd64": return "Force AMD64 (linux/amd64)";
                case "linux/arm64": return "Force ARM64 (linux/arm64)";
                case "linux/arm/v7": return "Force ARMv7 (linux/arm/v7)";
                default: return mode;
            }
        },

        isForeignPlatform(platform) {
            if (!this.hostPlatform) {
                return false;
            }
            return platform.split("/")[1] !== this.hostPlatform.split("/")[1];
        },

        previewPlatform() {
            this.platformPreviewLoading = true;
            this.$root.emitAgent(this.endpoint, "stackPlatformPreview", this.stack.name, (res) => {
                this.platformPreviewLoading = false;
                if (res.ok) {
                    this.hostPlatform = res.hostPlatform;
                    this.platformPreview = res.preview;
                } else {
                    this.$root.toastRes(res);
                }
            });
        },

        startServiceStatusTimeout() {
            clearTimeout(serviceStatusTimeout);
            serviceStatusTimeout = setTimeout(async () => {
                this.requestServiceStatus();
            }, 5000);
        },

        requestServiceStatus() {
            // Do not request if it is add mode
            if (this.isAdd) {
                return;
            }

            this.$root.emitAgent(this.endpoint, "serviceStatusList", this.stack.name, (res) => {
                if (res.ok) {
                    this.serviceStatusList = res.serviceStatusList;
                }
                this.requestResourceStats();
                if (!this.stopServiceStatusTimeout) {
                    this.startServiceStatusTimeout();
                }
            });
        },

        requestResourceStats() {
            this.$root.emitAgent(this.endpoint, "stackResourceStats", this.stack.name, (res) => {
                if (res.ok) {
                    this.resourceStatsList = res.stats;
                }
            });
        },

        exitConfirm(next) {
            if (this.isEditMode) {
                if (confirm(this.$t("confirmLeaveStack"))) {
                    this.exitAction();
                    next();
                } else {
                    next(false);
                }
            } else {
                this.exitAction();
                next();
            }
        },

        exitAction() {
            console.log("exitAction");
            this.stopServiceStatusTimeout = true;
            clearTimeout(serviceStatusTimeout);
            this.resourceStatsList = {};

            // Leave Combined Terminal
            console.debug("leaveCombinedTerminal", this.endpoint, this.stack.name);
            this.$root.emitAgent(this.endpoint, "leaveCombinedTerminal", this.stack.name, () => {});
        },

        bindTerminal() {
            this.$refs.progressTerminal?.bind(this.endpoint, this.terminalName);
        },

        loadStack(attempt = 0) {
            this.processing = true;
            const stackName = this.stack.name;
            this.$root.emitAgent(this.endpoint, "getStack", stackName, (res) => {
                if (res.ok) {
                    this.stack = res.stack;
                    this.yamlCodeChange();
                    this.requestResourceStats();
                    this.processing = false;
                    this.bindTerminal();
                } else {
                    // Don't leave every button disabled after one failed load
                    // (e.g. node reconnecting). Retry a few times, then give up.
                    this.processing = false;
                    if (attempt < 3 && !this.isUnmounted && this.stack.name === stackName) {
                        setTimeout(() => {
                            if (!this.isUnmounted && this.stack.name === stackName) {
                                this.loadStack(attempt + 1);
                            }
                        }, 3000);
                    } else {
                        this.$root.toastRes(res);
                    }
                }
            });
        },

        deployStack() {
            this.processing = true;

            if (!this.jsonConfig.services) {
                this.$root.toastError("No services found in compose.yaml");
                this.processing = false;
                return;
            }

            // Check if services is object
            if (typeof this.jsonConfig.services !== "object") {
                this.$root.toastError("Services must be an object");
                this.processing = false;
                return;
            }

            let serviceNameList = Object.keys(this.jsonConfig.services);

            // Set the stack name if empty, use the first container name
            if (!this.stack.name && serviceNameList.length > 0) {
                let serviceName = serviceNameList[0];
                let service = this.jsonConfig.services[serviceName];

                if (service && service.container_name) {
                    this.stack.name = service.container_name;
                } else {
                    this.stack.name = serviceName;
                }
            }

            this.bindTerminal();

            this.$root.emitAgent(this.stack.endpoint, "deployStack", this.stack.name, this.stack.composeYAML, this.stack.composeENV, this.isAdd, (res) => {
                this.processing = false;
                this.$root.toastRes(res);

                if (res.ok) {
                    this.isEditMode = false;
                    this.$router.push(this.url);
                }
            });
        },

        saveStack() {
            this.processing = true;

            this.$root.emitAgent(this.stack.endpoint, "saveStack", this.stack.name, this.stack.composeYAML, this.stack.composeENV, this.isAdd, (res) => {
                this.processing = false;
                this.$root.toastRes(res);

                if (res.ok) {
                    this.isEditMode = false;
                    this.$router.push(this.url);
                }
            });
        },

        startStack() {
            this.processing = true;

            this.$root.emitAgent(this.endpoint, "startStack", this.stack.name, (res) => {
                this.processing = false;
                this.$root.toastRes(res);
            });
        },

        pauseStack() {
            this.processing = true;
            this.$root.emitAgent(this.endpoint, "pauseStack", this.stack.name, (res) => {
                this.processing = false;
                this.$root.toastRes(res);
            });
        },

        unpauseStack() {
            this.processing = true;
            this.$root.emitAgent(this.endpoint, "unpauseStack", this.stack.name, (res) => {
                this.processing = false;
                this.$root.toastRes(res);
            });
        },

        async copyComposeYAML() {
            const text = this.stack.composeYAML || "";
            try {
                await navigator.clipboard.writeText(text);
            } catch (e) {
                // navigator.clipboard needs HTTPS / localhost; fall back for plain-HTTP LAN access
                const area = document.createElement("textarea");
                area.value = text;
                area.style.position = "fixed";
                area.style.opacity = "0";
                document.body.appendChild(area);
                area.select();
                document.execCommand("copy");
                document.body.removeChild(area);
            }
            this.yamlCopied = true;
            setTimeout(() => (this.yamlCopied = false), 1500);
        },

        toggleEditorFullscreen() {
            this.editorFullscreen = !this.editorFullscreen;
            document.body.style.overflow = this.editorFullscreen ? "hidden" : "";
        },

        onEditorKeydown(e) {
            if (e.key === "Escape" && this.editorFullscreen) {
                this.toggleEditorFullscreen();
            }
        },

        stopStack() {
            this.processing = true;

            this.$root.emitAgent(this.endpoint, "stopStack", this.stack.name, (res) => {
                this.processing = false;
                this.$root.toastRes(res);
            });
        },

        downStack() {
            this.processing = true;

            this.$root.emitAgent(this.endpoint, "downStack", this.stack.name, (res) => {
                this.processing = false;
                this.$root.toastRes(res);
            });
        },

        restartStack() {
            this.processing = true;

            this.$root.emitAgent(this.endpoint, "restartStack", this.stack.name, (res) => {
                this.processing = false;
                this.$root.toastRes(res);
            });
        },

        updateStack() {
            this.processing = true;

            this.$root.emitAgent(this.endpoint, "updateStack", this.stack.name, (res) => {
                this.processing = false;
                this.$root.toastRes(res);
            });
        },

        deleteDialog() {
            this.$root.emitAgent(this.endpoint, "deleteStack", this.stack.name, { keepFiles: this.keepStackFiles }, (res) => {
                this.$root.toastRes(res);
                if (res.ok) {
                    this.$router.push("/");
                }
            });
        },

        openTransferDialog() {
            // Note: the local/current node's endpoint is "" (empty string), so
            // use null - not a falsy check - to represent "nothing selected".
            this.transferTarget = this.transferTargets.length > 0 ? this.transferTargets[0] : null;
            this.activeTransferId = null;
            this.showTransferDialog = true;
        },

        /**
         * Generate a unique id for a transfer operation.
         * @returns {string} Unique transfer id
         */
        generateTransferId() {
            if (window.crypto && window.crypto.randomUUID) {
                return window.crypto.randomUUID();
            }
            return `t-${Date.now()}-${Math.random().toString(16).slice(2)}`;
        },

        /**
         * Promise wrapper around emitAgent's callback-style API.
         * @param {string} endpoint Target endpoint
         * @param {string} eventName Event name
         * @param {...any} args Event arguments
         * @returns {Promise<object>} The server response
         */
        emitAgentAsync(endpoint, eventName, ...args) {
            return new Promise((resolve) => {
                this.$root.emitAgent(endpoint, eventName, ...args, (res) => {
                    resolve(res || { ok: false });
                });
            });
        },

        /**
         * Move this stack to another node, streaming it in chunks so multi-GB
         * stacks transfer without hitting the socket buffer limit:
         *   1. Zip the stack to a temp file on the source (zip progress).
         *   2. Stream the zip in chunks to the target (transfer progress).
         *   3. Unzip + deploy on the target (unzip/deploy progress).
         *   4. Remove the stack from the source (move).
         * @returns {Promise<void>}
         */
        async confirmTransfer() {
            const target = this.transferTarget;
            const stackName = this.stack.name;
            const source = this.endpoint;

            // target can legitimately be "" (the local node), so compare to null.
            if (target === null || this.transferring) {
                return;
            }

            const transferId = this.generateTransferId();
            this.activeTransferId = transferId;
            this.transferring = true;

            try {
                // 1. Zip on the source node.
                const begin = await this.emitAgentAsync(source, "transferExportBegin", stackName, transferId);
                if (!begin.ok) {
                    throw begin;
                }
                const totalChunks = begin.totalChunks || 1;

                // 2. Prepare the target to receive.
                const importBegin = await this.emitAgentAsync(target, "transferImportBegin", stackName, begin.size, transferId);
                if (!importBegin.ok) {
                    throw importBegin;
                }

                // 3. Stream the zip chunk by chunk: source -> browser -> target.
                for (let i = 0; i < totalChunks; i++) {
                    const chunk = await this.emitAgentAsync(source, "transferExportChunk", transferId, i);
                    if (!chunk.ok) {
                        throw chunk;
                    }
                    const imported = await this.emitAgentAsync(target, "transferImportChunk", transferId, chunk.dataBase64);
                    if (!imported.ok) {
                        throw imported;
                    }
                }

                // 4. Unzip + deploy on the target.
                const end = await this.emitAgentAsync(target, "transferImportEnd", transferId, true);
                if (!end.ok) {
                    throw end;
                }

                // 5. Clean up the source temp archive (success: don't restart the source).
                await this.emitAgentAsync(source, "transferExportEnd", transferId, true);

                // 6. Move: remove the stack from the source node.
                const del = await this.emitAgentAsync(source, "deleteStack", stackName);

                this.transferring = false;
                this.showTransferDialog = false;

                if (!del.ok) {
                    this.$root.toastError(this.$t("transferSourceRemoveFailed", "Deployed on target, but failed to remove the source stack. Please remove it manually."));
                } else {
                    this.$root.toastSuccess(this.$t("transferDone", "Stack transferred successfully."));
                }

                // Things that were skipped or left alone (existing data on target, system paths...)
                const notes = [ ...(end.notes || []) ];
                if (notes.length > 0) {
                    this.$root.toastError(notes.join("\n"));
                }

                this.submitted = true;
                this.$router.push(target ? `/compose/${stackName}/${target}` : `/compose/${stackName}`);
            } catch (err) {
                this.transferring = false;
                // Best-effort cleanup of the source temp archive; restarts the source stack if it was stopped.
                this.emitAgentAsync(source, "transferExportEnd", transferId, false).catch(() => {});
                this.$root.toastRes(err && err.msg ? err : { ok: false,
                    msg: this.$t("transferFailed", "Transfer failed.") });
            }
        },

        cancelStackOperation() {
            if (!this.stack.name) {
                return;
            }
            this.$root.emitAgent(this.endpoint, "cancelStackOperation", this.stack.name, (res) => {
                this.$root.toastRes(res);
                if (res.ok) {
                    this.processing = false;
                }
            });
        },

        discardStack() {
            this.loadStack();
            this.isEditMode = false;
        },

        yamlToJSON(yaml) {
            let doc = parseDocument(yaml);
            if (doc.errors.length > 0) {
                throw doc.errors[0];
            }

            const config = doc.toJS() ?? {};

            // Check data types
            // "services" must be an object
            if (!config.services) {
                config.services = {};
            }

            if (Array.isArray(config.services) || typeof config.services !== "object") {
                throw new Error("Services must be an object");
            }

            return {
                config,
                doc,
            };
        },

        yamlCodeChange() {
            try {
                let { config, doc } = this.yamlToJSON(this.stack.composeYAML);

                this.yamlDoc = doc;
                this.jsonConfig = config;

                let env = dotenv.parse(this.stack.composeENV);
                let envYAML = envsubstYAML(this.stack.composeYAML, env);
                this.envsubstJSONConfig = this.yamlToJSON(envYAML).config;

                clearTimeout(yamlErrorTimeout);
                this.yamlError = "";
            } catch (e) {
                clearTimeout(yamlErrorTimeout);

                if (this.yamlError) {
                    this.yamlError = e.message;

                } else {
                    yamlErrorTimeout = setTimeout(() => {
                        this.yamlError = e.message;
                    }, 3000);
                }
            }
        },

        enableEditMode() {
            this.isEditMode = true;
        },

        checkYAML() {

        },

        addContainer() {
            this.checkYAML();

            if (this.jsonConfig.services[this.newContainerName]) {
                this.$root.toastError("Container name already exists");
                return;
            }

            if (!this.newContainerName) {
                this.$root.toastError("Container name cannot be empty");
                return;
            }

            this.jsonConfig.services[this.newContainerName] = {
                restart: "unless-stopped",
            };
            this.newContainerName = "";
            let element = this.$refs.containerList.lastElementChild;
            element.scrollIntoView({
                block: "start",
                behavior: "smooth"
            });
        },

        stackNameToLowercase() {
            this.stack.name = this.stack?.name?.toLowerCase();
        },

    }
};
</script>

<style scoped lang="scss">
@import "../styles/vars.scss";

.platform-row ul li {
    margin-bottom: 4px;
}

.terminal {
    height: 200px;
}

.editor-box {
    font-family: 'JetBrains Mono', monospace;
    font-size: 14px;
}

.editor-fullscreen {
    position: fixed;
    inset: 0;
    z-index: 1050;
    margin: 0 !important;
    border-radius: 0;
    overflow: auto;
    padding-top: 48px;
}

.editor-fullscreen-close {
    position: fixed;
    top: 8px;
    right: 16px;
    z-index: 1051;
}

.agent-name {
    font-size: 13px;
    color: $dark-font-color3;
}
</style>
