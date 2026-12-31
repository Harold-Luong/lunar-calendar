<script setup lang="ts">
import { computed } from 'vue'
import { specs } from './systemData'
import { physicalProperties } from './physicalProperties'

const props = defineProps<{ bodyId: number; part?: "basic" | "more" }>()
const values = computed(() => {
    const id = props.bodyId
    const p = physicalProperties(id, specs[id].radius)
    const [coefficient, exponent] = p.mass.toExponential(3).split('e')
    const fmt = (value: number) => value.toLocaleString('vi-VN', { maximumSignificantDigits: 4 })
    return {
        coefficient: coefficient.replace('.', ','),
        exponent: Number(exponent),
        density: Math.round(p.density).toLocaleString('vi-VN'),
        radius: p.meanKm.toLocaleString('vi-VN', { maximumSignificantDigits: 6 }),
        gravity: fmt(p.gravity),
        escape: p.escape < 1000 ? fmt(p.escape) + ' m/s' : fmt(p.escape / 1000) + ' km/s',
    }
})
</script>

<template>
    <dl class="body-physics" aria-label="Thông số vật lý">
        <div v-if="part !== 'more'">
            <dt>Khối lượng</dt>
            <dd>{{ values.coefficient }} × 10<sup>{{ values.exponent }}</sup> kg</dd>
        </div>
        <div v-if="part !== 'more'"><dt>Bán kính trung bình</dt><dd>{{ values.radius }} km</dd></div>
        <div v-if="part !== 'basic'"><dt>Khối lượng riêng</dt><dd>{{ values.density }} kg/m³</dd></div>
        <div v-if="part !== 'basic'">
            <dt>{{ bodyId <= 8 ? 'Gia tốc ở xích đạo' : 'Gia tốc hấp dẫn' }}</dt>
            <dd>{{ values.gravity }} m/s²</dd>
        </div>
        <div v-if="part !== 'basic'"><dt>Vận tốc thoát</dt><dd>{{ values.escape }}</dd></div>
    </dl>
</template>

<style scoped>
.body-physics { display: grid; grid-area: auto; gap: 8px; margin: 10px 0 0; font-size: inherit; color: var(--ink) }
.body-physics div { display: flex; align-items: baseline; justify-content: space-between; gap: 8px }
.body-physics dt { color: var(--secondary) }
.body-physics dd { margin: 0; font-variant-numeric: tabular-nums; font-weight: 600; white-space: nowrap }
.body-physics sup { line-height: 0 }
.body-physics div:first-child dd { color: var(--green) }
#body-panel .body-physics { color: inherit; gap: 10px }
#body-panel .body-physics dt { color: #d0dfef }
#body-panel .body-physics div:first-child dd { color: #a4e9d7 }
</style>
