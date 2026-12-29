<!-- Zeichnet ein Sternbild so, wie es von der Sonne aus steht. -->
<script>
  import { figure } from "../lib/constellations";

  export let segments;
  export let width;
  export let height;
  export let stroke = 1.25;
  export let radius = 1.4;
  export let padding = 2;

  $: shape = figure(segments, width, height, padding);
</script>

<svg {width} {height} viewBox="0 0 {width} {height}" aria-hidden="true" focusable="false">
  {#each shape.lines as [a, b]}
    <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke-width={stroke} />
  {/each}
  {#each shape.dots as dot}
    <circle cx={dot[0]} cy={dot[1]} r={radius} />
  {/each}
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }
  line {
    stroke: var(--accent);
    stroke-opacity: 0.55;
  }
  circle {
    fill: var(--text-main);
  }
</style>
