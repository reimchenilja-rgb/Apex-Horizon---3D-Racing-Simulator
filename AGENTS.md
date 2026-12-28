# Apex Horizon — Blender MCP Workflow Rules

For **graphics, materials/PBR lookdev, lighting previews, and 3D track assets** in this repository:

- Prefer the **`blender-mcp`** MCP server (`status`, `scene`, `prim`, `mat`, `tex`, `proc`, `blueprint`, `sculpt`, `opt`, `bake`, `gentex`, `preview`, `render`, `export`, `run`) to build, refine, preview, and export GLB assets.
- Always call `status` first to verify whether Blender's live MCP server (`ws://127.0.0.1:9876`) is running.
  - If Blender is not open or the MCP server is stopped, remind the user to start it in Blender's `N`-sidebar (**MCP** tab → **Start Server**), or fall back cleanly to Blender CLI (`/Applications/Blender.app/Contents/MacOS/Blender --background --python ...`) for headless tasks.
  - Note: both `blender-mcp` and the built-in `blender` plugin target port `9876`, so run only one Blender MCP addon server on that port at a time.
- **Asset & Safety Rules:**
  - Never overwrite original car or circuit GLBs — export updated models as separate files (e.g. `*_realism.glb` or dedicated prop kits like `imola_trackside_props.glb`).
  - Do not change driving physics, track splines, or collision geometry unless explicitly requested.
  - After importing or editing assets/lighting, verify visually in the browser (Before/After, same angle/resolution, `0` console errors), confirm the 60 FPS target, and run `npm run lint`, `npx tsx --test src/sim/physics.test.ts`, and `npm run build`.
  - When reviewing finished changes, use `/apex-qa-reviewer` for an independent QA check.
