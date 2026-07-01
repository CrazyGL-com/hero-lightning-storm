<sub>*Hero made by [@ybouane](https://x.com/ybouane).*</sub>
<p align="center">
  <img src="https://crazygl.com/heroes/hero-lightning-storm/banner-full.png" alt="Lightning Storm" width="640">
</p>

# @crazygl/hero-lightning-storm

Branching procedural arcs jag across animated stormclouds. Each strike pulses a bright halo across the sky, dimming back into the dark in a few hundred ms.

## Demo
[Lightning Storm](https://crazygl.com/hero/lightning-storm)

## Install

```bash
npm install @crazygl/hero-lightning-storm
```

## Usage

```tsx
import LightningStorm from '@crazygl/hero-lightning-storm';

export default function Page() {
  return (
    <LightningStorm
      heading="Strike."
      frequency={1}
      branchiness={1}
      bloom={1}
    />
  );
}
```

## Customise

- **Sky** — `skyTop` / `skyBottom` gradient, `cloudColor`, `cloudDensity`, `cloudSpeed` (the drifting FBM stormfront).
- **Lightning** — `boltColor`, `flashColor`, `frequency` (≈ strikes per second), `branchiness` (single spear vs full vein system), `thickness`, `bloom` (the scattering halo).
- **Content** — `contentType` (`heading` / `two-columns` / `custom`) with `heading`, `subheading`, `column1` / `column2`, plus `headingFontFamily`.

## Best for

- Energy companies and fintech with a "power" angle
- Gaming and esports launches
- Dramatic product reveals and bold statement pages



This hero is part of [CrazyGL](https://crazygl.com), a collection of production-ready WebGL, canvas, 3D, and typography effects. Every CrazyGL hero ships with an agent-ready `SKILL.md` file that helps developers and coding agents adapt the effect into custom landing pages and interactive experiences.
