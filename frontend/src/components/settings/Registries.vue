<template>
    <div>
        <div class="shadow-box big-padding mb-4">
            <h4 class="mb-1">Private Registries</h4>
            <div class="text-muted small mb-3">
                Log the selected node's Docker into a registry (Docker Hub, GHCR, GitLab, self-hosted...) so stacks can pull private images.
                Credentials are stored by Docker itself, the same as running <code>docker login</code> on the host.
            </div>

            <div class="mb-3">
                <label class="form-label">Node</label>
                <select v-model="endpoint" class="form-select">
                    <option v-for="option in endpointOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                </select>
            </div>

            <form autocomplete="on" @submit.prevent="login">
                <div class="row g-2">
                    <div class="col-md-4">
                        <label class="form-label" for="registry-server">Registry</label>
                        <input id="registry-server" v-model.trim="form.server" type="text" class="form-control" placeholder="ghcr.io (empty = Docker Hub)" autocomplete="url">
                    </div>
                    <div class="col-md-4">
                        <label class="form-label" for="registry-username">Username</label>
                        <input id="registry-username" v-model.trim="form.username" type="text" class="form-control" autocomplete="username" required>
                    </div>
                    <div class="col-md-4">
                        <label class="form-label" for="registry-password">Password / Access token</label>
                        <input id="registry-password" v-model="form.password" type="password" class="form-control" autocomplete="current-password" required>
                    </div>
                </div>
                <button class="btn btn-primary mt-3" type="submit" :disabled="busy">
                    {{ busy ? "Logging in..." : "Login" }}
                </button>
            </form>
        </div>

        <div class="shadow-box big-padding">
            <div class="d-flex justify-content-between align-items-center mb-2">
                <h5 class="mb-0">Logged in</h5>
                <button class="btn btn-normal btn-sm" :disabled="busy" @click="load">Refresh</button>
            </div>
            <div v-if="note" class="alert alert-info small">{{ note }}</div>
            <div v-if="entries.length === 0" class="text-muted">No registry logins on this node.</div>
            <ul v-else class="list-group">
                <li v-for="entry in entries" :key="entry.server" class="list-group-item d-flex justify-content-between align-items-center">
                    <div>
                        <strong>{{ entry.server }}</strong>
                        <span v-if="entry.username" class="text-muted ms-2">{{ entry.username }}</span>
                        <span v-if="entry.credsStore" class="badge bg-secondary ms-2">{{ entry.credsStore }}</span>
                    </div>
                    <button class="btn btn-danger btn-sm" :disabled="busy" @click="logout(entry.server)">Logout</button>
                </li>
            </ul>
        </div>
    </div>
</template>

<script>
export default {
    data() {
        return {
            endpoint: "",
            entries: [],
            note: "",
            busy: false,
            form: {
                server: "",
                username: "",
                password: "",
            },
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
    },
    watch: {
        endpoint() {
            this.load();
        },
    },
    mounted() {
        this.endpoint = this.endpointOptions[0]?.value ?? "";
        this.load();
    },
    methods: {
        apply(res) {
            if (res.ok) {
                this.entries = res.entries || [];
                this.note = res.note || "";
            }
        },
        load() {
            this.$root.emitAgent(this.endpoint, "registryList", (res) => {
                if (!res.ok) {
                    this.$root.toastRes(res);
                }
                this.apply(res);
            });
        },
        login() {
            this.busy = true;
            this.$root.emitAgent(this.endpoint, "registryLogin", { ...this.form }, (res) => {
                this.busy = false;
                this.$root.toastRes(res);
                if (res.ok) {
                    this.form.password = "";
                }
                this.apply(res);
            });
        },
        logout(server) {
            if (!confirm(`Log out of ${server}?`)) {
                return;
            }
            this.busy = true;
            this.$root.emitAgent(this.endpoint, "registryLogout", server, (res) => {
                this.busy = false;
                this.$root.toastRes(res);
                this.apply(res);
            });
        },
    },
};
</script>
