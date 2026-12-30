<script setup lang="ts">
import type { Display } from './scene'
import type { Projection } from './projection'

const props = defineProps<{ display: Display; orbiting: boolean }>()
function changeProjection(event: Event) {
    const value = (event.target as HTMLSelectElement).value as Projection
    if (props.orbiting) props.display.projection = value
    else if (value !== 'orthographic') props.display.skyProjection = value
}
</script>

<template>
    <div class="camera-options">
        <label>Kiểu phép chiếu
            <select :value="orbiting ? display.projection : display.skyProjection" @change="changeProjection">
                <option value="perspective">Phối cảnh</option>
                <option value="stereographic">Lập thể</option>
                <option v-if="orbiting" value="orthographic">Trực giao</option>
            </select>
        </label>
        <label>Quán tính camera<input v-model="display.inertia" type="checkbox" /></label>
    </div>
</template>

<style scoped>
.camera-options {
    display: grid; gap: 6px; grid-column: 1 / -1; padding-bottom: 10px;
    border-bottom: 1px solid var(--fov-line, var(--line));
}
label { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 26px; font-size: 12px; cursor: pointer }
select {
    font-size: 12px; min-width: 114px; padding: 5px 8px; border-radius: 8px;
    background: var(--fov-bg, var(--field)); border-color: var(--fov-line, var(--border));
}
input { margin: 0; accent-color: var(--green) }
</style>
