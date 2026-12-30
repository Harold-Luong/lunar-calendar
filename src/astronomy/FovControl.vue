<script setup lang="ts">
import { orbitFov } from './cameraPointer'

const degrees = defineModel<number>({ required: true })
const presets = [30, orbitFov.initial, 60, 90]
</script>

<template>
    <div class="fov-control">
        <div class="fov-heading">
            <label for="orbit-fov">Góc nhìn (FOV)</label>
            <small>Ctrl + cuộn</small>
            <strong>{{ degrees }}°</strong>
        </div>
        <input id="orbit-fov" type="range" v-model.number="degrees" :min="orbitFov.min" :max="orbitFov.max"
            :aria-valuetext="degrees + ' độ'" />
        <div class="presets">
            <button v-for="angle in presets" :key="angle" type="button" :aria-pressed="degrees === angle"
                @click="degrees = angle">{{ angle }}°</button>
        </div>
    </div>
</template>

<style scoped>
.fov-control {
    grid-column: 1 / -1;
    display: grid;
    gap: 4px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--fov-line, var(--line));
}
.fov-heading { display: flex; align-items: center; gap: 9px }
small { font-size: 11px; color: var(--fov-secondary, var(--secondary)) }
strong { margin-left: auto; color: var(--fov-accent, var(--green)) }
.fov-control input[type=range] {
    width: 100%;
    min-width: 0;
    margin: 0;
    padding: 0;
    height: 20px;
    background: transparent;
    border: 0;
    accent-color: var(--fov-accent, var(--green));
    cursor: pointer;
}
.presets { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px }
.presets button { padding: 5px 0; background: var(--fov-bg, var(--subtle)); border-radius: 7px }
.presets button:hover { box-shadow: inset 0 0 0 1px var(--fov-accent, var(--green)) }
.presets button[aria-pressed=true] {
    color: var(--fov-active, var(--on-green));
    background: var(--fov-accent, var(--green));
    font-weight: 600;
}
</style>
