<div align="center">

# Gridfinity Layout Tool

[![CI](https://github.com/andymai/gridfinity-layout-tool/actions/workflows/ci.yml/badge.svg)](https://github.com/andymai/gridfinity-layout-tool/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/andymai/gridfinity-layout-tool)](https://github.com/andymai/gridfinity-layout-tool/releases)
[![Last release](https://img.shields.io/github/release-date/andymai/gridfinity-layout-tool?label=last%20release)](https://github.com/andymai/gridfinity-layout-tool/releases)
[![Commit activity](https://img.shields.io/github/commit-activity/m/andymai/gridfinity-layout-tool?label=commits%2Fmonth)](https://github.com/andymai/gridfinity-layout-tool/commits/main)
[![License: AGPL-3.0](https://img.shields.io/github/license/andymai/gridfinity-layout-tool)](./LICENSE)

Plan drawer layouts in your browser with [Gridfinity](https://www.youtube.com/c/ZackFreedman), a modular storage system that you 3D print. You can design bins and export baseplates as STL, STEP, or 3MF.

### → [**gridfinitylayouttool.com**](https://gridfinitylayouttool.com)

https://github.com/user-attachments/assets/eb7a7b68-07f0-45b3-9273-ecf1dfcf6a7c

</div>

The video plans an IKEA Alex drawer, from its measured size to the 3MF export of its baseplate. [Watch it on YouTube](https://www.youtube.com/watch?v=X85QnDIGCJc).

<img width="1436" height="847" alt="The Layout tab: a 7 by 12 drawer grid filled with 23 color-coded bins for electronics parts, a 3D preview of the drawer, and the inspector for the selected 2x3 bin." src="https://github.com/user-attachments/assets/17dba424-3a01-4064-b3e9-7742687fc2d5" />

---

<img width="1436" height="844" alt="The Bins tab: a 3x3x5u storage bin with honeycomb walls and a funnel cutout on the front, with its lid lifted off in the 3D preview." src="https://github.com/user-attachments/assets/30230ac3-bdac-4dcc-83ab-c13b0f40739d" />

---

<img width="1232" height="848" alt="The Baseplate tab: a 15 by 11 baseplate split into nine pieces that each fit a 256 mm print bed, shown exploded from the top." src="https://github.com/user-attachments/assets/51db8aaa-8598-4b82-94ce-04f5289a9106" />

## Features

- **Layout Planner.** Place bins with drag and drop, in stacked layers. Each category has its own color.
- **3D Preview.** See your drawer layout in an isometric 3D view.
- **Bin Designer.** A parametric generator makes 3D bins and exports them as STL.
- **Baseplate Generator.** It makes Gridfinity baseplates that you can 3D print. It splits them automatically and exports them as STL, STEP, or 3MF.
- **Print List.** Get a print list with estimates of filament, time, and cost.
- **Inspiration Gallery.** Browse curated example layouts in five themes: workshop, kitchen, office, hobby, and personal.
- **Cloud Sharing.** Share a layout with a link. Real-time collaboration is optional.
- **Cloud Sync.** Sign in with Google or GitHub to sync your layouts and bin designs across devices.
- **PWA.** You can install the app, and it works offline.

## Scope

To set expectations, this tool deliberately does not:

- **Slice models for printing.** Export STL, STEP, or 3MF. Then slice the file in Bambu Studio, PrusaSlicer, OrcaSlicer, or a different slicer.
- **Replace general-purpose CAD.** The Bin Designer is parametric, but it stays within the Gridfinity spec. For other shapes, use Fusion, OpenSCAD, or a different CAD tool.
- **Require accounts.** By default, your layouts stay in your browser. The sign-in for Cloud Sync is opt-in, and Cloud Sharing is opt-in too.
- **Support legacy browsers.** The app needs a browser with WebGL support.

## Built With

- **[brepjs](https://github.com/andymai/brepjs)** makes the parametric 3D geometry and the STL export, with OpenCascade compiled to WebAssembly (WASM).
- **[Three.js](https://threejs.org)** draws the 3D view.

## Local Development

You need **Node.js 26+** and **pnpm 11+**. Run `nvm use` to switch to the correct Node.js version. This command needs [nvm](https://github.com/nvm-sh/nvm).

```bash
git clone https://github.com/andymai/gridfinity-layout-tool.git
cd gridfinity-layout-tool
nvm use
pnpm install
pnpm run dev           # Development server at localhost:5173
pnpm run build         # Production build
pnpm run test:coverage # Unit tests with coverage
pnpm run test:e2e      # Playwright end-to-end tests
```

## Self-Hosting

```bash
docker run -d -p 8080:8080 ghcr.io/andymai/gridfinity-layout-tool:latest
```

The image serves the full planner, the designer, and every exporter from your own machine. The features that need the cloud backend stay off: share links, sign-in, and community. See [docs/self-hosting.md](./docs/self-hosting.md) for Compose, reverse proxies, updates, and builds from source.

## Supporters

Thank you to everyone who has supported this tool on [Ko-fi](https://ko-fi.com/andyaragon). You keep it free and ad-free.

**Members at The Baseplate tier and above:** Ann · CJ Futurenaught 1846 · Craig · Kevin Hilderbrand · S. Mack

**Everyone else who has chipped in:** 3DPrintedAtty · ab · adb · Airland · Ajrarn-El · Alex · Alexander Pfister · Allen · Allison Lee · Andrei · Andrew B · Angela Milanovic · Axel B · Axiom · Bandit 6 · Beate Streif · Beverly Sullivan · Borys Olegovych Bardysh · Brad · Bram · Brendan · Brent · Brian · Bryan · Buggydee · C · CAD Engineering Inc - John Short · Carl · Chad C · Chelsea · Chi-Dad · Chris · ChrisV · Chuck Labow · cinipod · Colin L · Corey R · creeker · Crowbahr · Dan Deibert · Daniel Martinez Olivas · DanZ · Dave · Davvi · Dawid · DCPDad · dgh · Dickface · diedrichg · Diegacho · Diego Silva · Digga · DoogieWall · Dulph · Eknkc · Enno · Equinox · ErnieVee · ethrin · FilmCan · FountainPenKarl · Francis · Fruitbat · g3eraldk · Gary42 · Gas Daddy · Glenn Dahl · Graïme · Grant · Greg L. · gsf · Guitar Geek · Gus@3DW · Gustavo Barrera · Haakon Hestness · Haempy · haliphax · Hard-Yakka · Havvoc · hburn7 · HDC · Heiko Andreas · HK · HMB · Jakub · James Russo · Jaymer · Jerome Istin · JFM · Joe · Joe M · John · JP · JSGtheBFG · juliana · Julien · jumpol damrongpong · Jürgen · Justin · K3MRK · Kalle · Kane Charles · karel.works · KB · Kemit · knockdough · Kocer · KT · Lance · Larry Clark · Layerguru · Manne · Mario · Markus Rath · Martin · Martyn · Mason Barney · Mawi · Max · Max P. · mc1brew · McYoda · Megan · MelvinMASV · MG · MidnightW · MJ · MythosN64 · NancyM · Nick42 · Noah · Norman · Oliver G · Oxo · PaKarate · Paul · PDP · PO · Psi · PummeledLeftNut · R Ring · Rad · Raimis · Rebecca Fryer · reed · resch.cloud · Rich B · Rich Waswrick · RickMN66 · Rob · Robert · Roger · Roger Huston · rsid · Ryan · Ryan G · Scott · Seb · Serhii · Shep Casey · Sherflect McDiddlefart · Sivert · SpAdam · Spob · Stanislav Brúder · Stefan Werner · Striker_oh · Stu · Takao · Taus · TB · TC · TeeKay · Thiru Siva · Thomas · Thoriana · Tigo · Tim · Timo · Tobias Loeser · tobsn · Toko · Tom Morel · Tom Schaefer · Tomazpog · Tony H · Torsten Stascheit · Trey · Tropisch · Ulrich · Uncle Dave · unpossible · user1 · vallequalle · Vic · Visionary · WrenchYeeter · YRJ · Zapan · 顾赫

The full credits roll at [gridfinitylayouttool.com/supporters](https://gridfinitylayouttool.com/supporters). This list is updated by hand, so a new supporter can take a few days to show up here. Names match the credits page, so anyone who is anonymous there is left off here too.

## Contributing

This project is open source but not open contribution. See [CONTRIBUTING.md](./CONTRIBUTING.md) for bug reports, feature requests, and the pull request policy.

## License

The license is the [GNU Affero General Public License v3.0](./LICENSE).
