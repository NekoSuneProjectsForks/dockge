<template>
    <div>
        <form class="my-4" autocomplete="off" @submit.prevent="saveGeneral">
            <!-- Client side Timezone -->
            <div v-if="false" class="mb-4">
                <label for="timezone" class="form-label">
                    {{ $t("Display Timezone") }}
                </label>
                <select id="timezone" v-model="$root.userTimezone" class="form-select">
                    <option value="auto">
                        {{ $t("Auto") }}: {{ guessTimezone }}
                    </option>
                    <option
                        v-for="(timezone, index) in timezoneList"
                        :key="index"
                        :value="timezone.value"
                    >
                        {{ timezone.name }}
                    </option>
                </select>
            </div>

            <!-- Server Timezone -->
            <div v-if="false" class="mb-4">
                <label for="timezone" class="form-label">
                    {{ $t("Server Timezone") }}
                </label>
                <select id="timezone" v-model="settings.serverTimezone" class="form-select">
                    <option value="UTC">UTC</option>
                    <option
                        v-for="(timezone, index) in timezoneList"
                        :key="index"
                        :value="timezone.value"
                    >
                        {{ timezone.name }}
                    </option>
                </select>
            </div>

            <!-- Primary Hostname -->
            <div class="mb-4">
                <label class="form-label" for="primaryBaseURL">
                    {{ $t("primaryHostname") }}
                </label>

                <div class="input-group mb-3">
                    <input
                        v-model="settings.primaryHostname"
                        class="form-control"
                        :placeholder="$t(`CurrentHostname`)"
                    />
                    <button class="btn btn-outline-primary" type="button" @click="autoGetPrimaryHostname">
                        {{ $t("autoGet") }}
                    </button>
                </div>

                <div class="form-text"></div>
            </div>

            <div class="mb-4">
                <label class="form-label" for="dockerExecutionMode">
                    Docker Runtime Mode
                </label>
                <select id="dockerExecutionMode" v-model="settings.dockerExecutionMode" class="form-select">
                    <option value="native">Native Docker / Docker Desktop</option>
                    <option value="wsl">Windows WSL2 docker</option>
                </select>
                <div class="form-text">
                    Use `native` for Docker Desktop on Windows. Use `wsl` if Docker/Compose is only available inside a WSL2 distro.
                </div>
            </div>

            <div v-if="settings.dockerExecutionMode === 'wsl'" class="mb-4">
                <label class="form-label" for="dockerWslDistro">
                    WSL2 Distro
                </label>
                <input id="dockerWslDistro" v-model="settings.dockerWslDistro" class="form-control" placeholder="Ubuntu-24.04" />
                <div class="form-text">
                    Leave blank to use the default WSL distro.
                </div>
            </div>

            <div class="mb-4">
                <label class="form-label" for="defaultComposeTemplate">
                    {{ $t("defaultComposeTemplate", "Default compose template for new stacks") }}
                </label>
                <textarea id="defaultComposeTemplate" v-model="settings.defaultComposeTemplate" class="form-control font-monospace" rows="8" spellcheck="false" placeholder="services:&#10;  app:&#10;    image: nginx:latest&#10;    restart: unless-stopped"></textarea>
                <div class="form-text">
                    Pre-filled in the editor when you click "+ Compose". Leave empty for the built-in nginx example.
                </div>
            </div>

            <!-- Save Button -->
            <div>
                <button class="btn btn-primary" type="submit">
                    {{ $t("Save") }}
                </button>
            </div>
        </form>
    </div>
</template>

<script>

import dayjs from "dayjs";
import { timezoneList } from "../../util-frontend";

export default {
    components: {

    },

    data() {
        return {
            timezoneList: timezoneList(),
        };
    },

    computed: {
        settings() {
            return this.$parent.$parent.$parent.settings;
        },
        saveSettings() {
            return this.$parent.$parent.$parent.saveSettings;
        },
        settingsLoaded() {
            return this.$parent.$parent.$parent.settingsLoaded;
        },
        guessTimezone() {
            return dayjs.tz.guess();
        }
    },

    methods: {
        /** Save the settings */
        saveGeneral() {
            localStorage.timezone = this.$root.userTimezone;
            this.saveSettings();
        },
        /** Get the base URL of the application */
        autoGetPrimaryHostname() {
            this.settings.primaryHostname = location.hostname;
        },
    },
};
</script>

