# APEX HORIZON — Agent Ticket-Board

## Basis-Steckbrief
- **Stack:** Three.js + TypeScript + React
- **Physik:** 120-Hz-Physik
- **Performance-Ziel:** ~75 FPS Desktop / ~60 FPS M1-iPad
- **Kollision:** Echte 3D-Leitplanken statt Spline-Wände
- **Asset-Limit:** Cloudflare-Limit < 25 MB pro Datei (Original-`.glb` immer sichern)

## Status-Legende
- `[OFFEN]` — Bereit zur Umsetzung
- `[IN ARBEIT]` — Wird aktuell bearbeitet
- `[ZU PRÜFEN]` — Umgesetzt, bereit für Review/Test
- `[ERLEDIGT]` — Geprüft und abgeschlossen

## Agents (Übersicht)
| Nr. | Rolle | Aufruf |
| :--- | :--- | :--- |
| 1 | Grafik & 3D-Assets (einziger Agent für Blender/`.glb`) | `/agent-1-grafik` |
| 2 | Performance & Speicher | `/agent-2-performance` |
| 3 | QA-Feedback-Lead (nur lesend, max. 5 Tickets) | `/agent-3-qa-lead` |
| 4 | Strecken-Tester & Bug-Dispatcher (nur lesend) | `/agent-4-strecken-tester` |
| 5 | Strecken- & Map-Bugfixer | `/agent-5-strecken-fixer` |
| 6 | Fahrphysik & Kollision | `/agent-6-physik` |
| 7 | Beleuchtung & Atmosphäre | `/agent-7-beleuchtung` |
| 8 | Orchestrator (Projekt-Lead & Router) | `/agent-8-orchestrator` |

## Ticket-Vorlage
```markdown
- [OFFEN] **#T-001** | Prio: Hoch/Mittel/Niedrig | Agent: X | Datei: `src/...`
  - **Problem:** Kurze Beschreibung / Repro-Schritte.
  - **Erwartetes Ergebnis:** Konkretes Abnahmekriterium.
```

## Aktive Tickets
_Derzeit keine offenen Tickets._

## Erledigte Tickets
- [ERLEDIGT] **#T-001** | Prio: Hoch | Agent: 6 | Datei: `src/scene/imolaTracksideDetails.ts`, `src/scene/glbCircuitWorld.ts`
  - **Problem:** `loadImolaTracksideDetails()` platziert in Imola neue 3D-Streckenbarrieren (`ArmcoSection`, `TireStack`, `CatchFenceSection`, `MarshalPost`) direkt zwischen Asphaltrand und bestehenden Wänden (u. a. Start/Ziel S00, Tamburello, Tosa, S10-Bergab, Rivazza), wird aber erst asynchron nach dem Pass-2-Kollisionsaufbau (`registerBarrierMesh`) geladen. Keines dieser Props wird in `wallSegs`/`wallGrid` registriert — Fahrzeuge fahren ungehindert hindurch („Ghost-Props“).
  - **Erwartetes Ergebnis:** Alle kollisionsrelevanten Imola-Props (`ArmcoSection`, `TireStack`, `CatchFenceSection`, `MarshalPost`) registrieren ihre platzierten Welt-Kollisionssegmente im `wallSegs`/`wallGrid`-Raster (im bestehenden Fahrzeughöhen-Band `slabLo..slabHi`, ohne `BrakeBoard*`/Vegetation zu blockieren und ohne den Fahrkorridor zu schneiden), sodass 4-Corner-OBB und 6-Ray-Bumper-Kollision physisch mit Funken und Schaden reagieren.

- [ERLEDIGT] **#T-002** | Prio: Hoch | Agent: 2 | Datei: `src/scene/glbCircuitWorld.ts`, `src/scene/imolaTracksideDetails.ts`
  - **Problem:** Konkrete Speicher- und Shader-/Frame-Time-Lecks in der GLB-/Imola-Pipeline: (1) `createGlbCircuitWorld` legt pro Strecke einen eigenen `DRACOLoader` (4 Worker-Pools beim Boot) an, ruft aber nie `draco.dispose()` auf. (2) Bei `dispose()` während eines laufenden asynchronen Loads (`glbCircuitWorld.ts:1511`, `imolaTracksideDetails.ts:465`) kehrt `if (disposed) return;` zurück, ohne Geometrien, Materialien und Texturen von `gltf.scene` freizugeben. (3) `attachWorldSpaceAsphaltDetail` und `attachWorldSpaceGrassDetail` erzeugen pro Materialnamen einen eigenen `customProgramCacheKey` (`${circuitId}-${mName}`), obwohl der GLSL-Code identisch ist (Dutzende unnötiger Shader-Kompilierungen). (4) Alle 33 `InstancedMesh`-Objekte in `imolaTracksideDetails.ts` setzen `frustumCulled = false` und laden erst nach `onReady`, sodass der Boot-Warm-up in `RacingEngine.ts` sie verpasst.
  - **Erwartetes Ergebnis:** `DRACOLoader` wird deterministisch geteilt/freigegeben (`draco.dispose()`), abgebrochene async-Loads disposen `gltf.scene` vollständig, Asphalt- und Gras-Detail-Shader nutzen jeweils genau einen gemeinsamen `customProgramCacheKey`, und Imola-Props nutzen korrektes Frustum-Culling (mit berechneter Instanz-BoundingSphere) sowie Synchronisation mit dem Boot-Warm-up (stabil ~60 FPS M1-iPad / ~75 FPS Desktop, kein VRAM-Wachstum nach Streckenwechseln).

- [ERLEDIGT] **#T-003** | Prio: Hoch | Agent: 7 | Datei: `src/scene/glbCircuitWorld.ts`, `src/scene/imolaTracksideDetails.ts`
  - **Problem:** Imola Nacht- und Golden-Hour-Beleuchtung weist drei konkrete Defekte in den letzten Änderungen auf: (1) In `glbCircuitWorld.ts` liegt `buildingWindowMats.push(m)` nur im `else`-Zweig von `isImolaPitGlass` — die neuen Boxengassen-Fenster (`imola_pit_glass`) bleiben bei Nacht und Golden Hour komplett dunkel. (2) Die Floodlight-Regex `/flood|lamp|light|spot|tower_light|gantry.*light/i` erfasst in `imola_2024_realism.glb` auch `red_light.001` und `green_light.001`, deren `emissive`-Farbe in `applyTimeOfDay` pauschal mit kaltweißem `0xdcecff` überschrieben wird. (3) In `imolaTracksideDetails.ts` erhalten `prop_amber_beacon` (Marshal-Warnleuchten) und `prop_brake_50/100/150` (FIA-Bremstafeln) im `MeshLambertMaterial` keinerlei Nacht-/Golden-Hour-Emissive.
  - **Erwartetes Ergebnis:** `imola_pit_glass` erhält bei Golden Hour/Nacht einen dezenten warmen Innen-Glow analog `windows.001`; `red_light.001`/`green_light.001` behalten ihre Signalfarben statt kaltweiß überschrieben zu werden; `prop_amber_beacon` leuchtet bei Nacht/Dämmerung bernsteinfarben und `prop_brake_*` bleiben bei Nacht dezent retroreflektiv lesbar (verifiziert per Vorher/Nachher-Screenshot auf Imola Start/Ziel & Tamburello).

- [ERLEDIGT] **#T-004** | Prio: Mittel | Agent: 1 | Datei: `public/models/imola_trackside_props.glb`, `public/models/imola_2024_realism.glb`
  - **Problem:** Asset- und Draw-Call-Mängel in den neuen Imola-GLBs: (1) In `imola_trackside_props.glb` sind 14 von 18 Materialien texturlose Flachfarben (u. a. `CypressTree`, `BroadleafTree`, `ScrubCluster` mit je 400–480 Tris als einfarbige Blöcke direkt neben den texturierten Imola-Bäumen `trees_new2.001`/`it_pines.001`; `TireStack_1` verbraucht 1.320 Tris pro Instanz ohne Profiltextur), und die 10 Prop-Templates sind in 33 Submeshes zerlegt (z. B. 8 Meshes für `MarshalPost`). (2) In `imola_2024_realism.glb` existieren noch das untexturierte Platzhalter-Material `WorldGridMaterial.001` (`Object_61`) und rein schwarzes `display01.001` (`Object_72`), während `gstand.001` (35.964 Tris) `alphaMode: BLEND` trägt und im Renderer in den Transparent-Pass gerät.
  - **Erwartetes Ergebnis:** `imola_trackside_props.glb` (weiterhin << 25 MB) nutzt texturierte/atlas-gebündelte PBR-Materialien, senkt `TireStack_1` auf < 400 Tris und fasst Submeshes pro Prop-Template materialbasiert zusammen (Ziel ≤ 16 InstancedMeshes statt 33). In `imola_2024_realism.glb` (Original `imola_2024.glb` unverändert) werden `WorldGridMaterial.001`/`display01.001` realistisch texturiert und `gstand.001` sauber als `OPAQUE`/`MASK` statt `BLEND` exportiert.

- [ERLEDIGT] **#T-005** | Prio: Mittel | Agent: 7 | Datei: `src/scene/RacingEngine.ts`
  - **Problem:** `glbCircuitWorld.ts` stellt pro 1:1-Strecke 5 Flutlicht-Anker entlang der gesamten Runde bereit (`poolFracs = [0.0, 0.035, 0.25, 0.55, 0.85]`), aber `RacingEngine.ts` allokiert nur 3 `venueNightLights`-PointLights und weist in `syncVenueNightLights()` statisch die ersten 3 Indizes (`0..2`) zu, ohne sie während der Fahrt nach Spielerdistanz nachzuführen. Die hinteren Streckensektoren (`0.55` und `0.85`, z. B. Acque Minerali / Rivazza auf Imola) bleiben bei Nacht ohne Strecken-Flutlicht.
  - **Erwartetes Ergebnis:** Die 3 permanenten `venueNightLights` (konstante `NUM_POINT_LIGHTS`-Topologie ohne Shader-Recompile) werden während der Fahrt ohne GC-Allokationen (z. B. im Telemetrie-Intervall) dynamisch den 3 nächstgelegenen `nightLightAnchors` rund um das Spielerfahrzeug zugewiesen, sodass alle 5 Flutlicht-Zonen der Runde bei Nacht/Golden Hour sichtbar ausgeleuchtet sind.

- [ERLEDIGT] **#T-006** | Prio: Hoch | Agent: 6 | Datei: `src/sim/vehiclePhysics.ts`
  - **Problem:** 1,10 m breite Kollisions-Lücke in der Front- und Heckmitte bei den 3D-Wand-Raycasts (`stepSubstep`, Zeilen 1277–1286). Die 4 OBB-Ecken liegen bei `±1,06 m` und die 6 horizontalen Bumper-Raycasts feuern nur diagonal nach außen ab `±0,55 m` (`FL/FR`, `RL/RR`) sowie seitlich (`Left/Right`). Repro: Ein Fahrzeug mit 144 km/h frontal auf ein 0,8 m breites Hindernis (`x ∈ [-0.4, 0.4]`, z. B. Boxengassen-Teilerkopf oder Barrieren-Stirnseite) tunnelt ungebremst hindurch (`collided: false`, 0 Funken/Schaden).
  - **Erwartetes Ergebnis:** Zusätzliche gerade Front-Center- und Rear-Center-Bumper-Raycasts auf `WALL_RAYCAST_HEIGHT_M` (ohne Curb-Fehltrigger) schließen die zentrale Lücke; ein Unit-Test in `src/sim/physics.test.ts` bestätigt den physischen Abprall an einem 0,8 m breiten Zentralhindernis.

- [ERLEDIGT] **#T-007** | Prio: Hoch | Agent: 5 | Datei: `src/scene/RacingEngine.ts`
  - **Problem:** Zwei Track-Synchronisationsfehler auf allen 1:1-GLB-Strecken: (1) `emitTelemetry()` (`RacingEngine.ts:4425`) berechnet Live-Abstände mit `this.track.totalLength` (prozedurales `alpine-gp`, ~1.280 m) statt `this.getActiveTrack().totalLength` (Imola 4.893 m, Silverstone 5.918 m, Spa 6.974 m, Hungaroring 4.308 m) — alle angezeigten Zeitabstände im Standings-HUD sind dadurch 3,4× bis 5,4× zu klein. (2) Beim Boot-Preload wird `onTrackChange` (`RacingEngine.ts:1659`) nur für den initialen `raceMode` (`hungaroring`) ausgelöst; beim späteren Wechsel auf `imola`/`spa`/`silverstone` im Menü + Rennstart feuert `onTrackChange` nie, sodass `App.tsx`/`RacingHud` einen veralteten `track` behalten (Custom-Line-Minimap zeigt dann die falsche Strecke).
  - **Erwartetes Ergebnis:** `emitTelemetry()` nutzt `this.getActiveTrack().totalLength` für `gapMeters`, und bei jedem Wechsel/Start einer GLB-Strecke wird `callbacks.onTrackChange?.(this.getActiveTrack())` emittiert, sodass Standings-Abstände und Minimap (inkl. Custom-Line) auf allen 5 GLB-Strecken korrekt übereinstimmen.

- [ERLEDIGT] **#T-008** | Prio: Hoch | Agent: 5 | Datei: `src/sim/vehiclePhysics.ts`, `src/sim/track.ts`
  - **Problem:** Reproduzierbare KI-Off-Track- und Hard-Reset-Fehler auf GLB-Strecken (3 KI-Autos, Schwierigkeit `pro`, 110 s Simulation mit `enforceSplineBarrier: true`): Auf **Silverstone** (`t ≈ 0.147–0.153` Village/Loop & `t ≈ 0.327` Brooklands) laufen KI-Rivalen 14,0 s off-track, treffen 513 Ticks die Spline-Wand (`lat = 10,80 m`) und lösen 1 Hard-Reset-Teleport bei 34 km/h aus; auf **Imola** (`t ≈ 0.159` Tamburello/Villeneuve & `t ≈ 0.697` Variante Alta) entstehen 5,8 s Off-Track und 16 Barrier-Hit-Ticks (`lat = -10,30 m`). Zudem setzt der KI-Hard-Reset (`vehiclePhysics.ts:1833–1850`) auf GLB-Strecken `ai.y = currSample.y` (Spline-Höhe statt GLB-Boden) ohne `ai.wheelGroundY[0..3]` zurückzusetzen.
  - **Erwartetes Ergebnis:** KI-Bremsprofil/Kurvenlinie werden so korrigiert, dass 3 KI-Rivalen auf Imola, Silverstone, Hungaroring und Spa ohne Hard-Reset und sauber innerhalb des Asphalts/Curbs (`|lateralOffset| ≤ trackHalfWidth + 0.5 m`) fahren; der KI-Hard-Reset nutzt bei aktivem `openWorld` die reale Bodenhöhe und synchronisiert `wheelGroundY[0..3]`.

- [ERLEDIGT] **#T-009** | Prio: Mittel | Agent: 5 | Datei: `src/scene/glbCircuitWorld.ts`
  - **Problem:** Zwei Imola-Konfigurationsfehler in `GLB_CIRCUIT_CONFIGS.imola` (`glbCircuitWorld.ts:308–317`): (1) `getSectorName(x, z)` hat falsche Weltkoordinaten-Boxen — `VARIANTE ALTA` (`x >= 120 && z > 80`) trifft 0 von 699 Kontrollpunkten (real liegt Variante Alta bei `x ≈ 237, z ≈ -20`), Tamburello (`x ≈ -424, z ≈ -387`) wird fälschlich als `TOSA / PIRATELLA` und Piratella (`x ≈ -367, z ≈ 460`) fälschlich als `ACQUE MINERALI` angezeigt. (2) `isExcludedFromBarriers` schließt das Hecken-/Busch-Material `soveny.001` (`Object_58`) und `grilles.001` (`Object_0`, auf Spa bereits ausgeschlossen) nicht aus, wodurch Vegetation/Gitter als harte Wand-Kandidaten verarbeitet werden.
  - **Erwartetes Ergebnis:** `imola.getSectorName` ordnet alle Imola-Sektoren (Start-Ziel/Tamburello, Villeneuve, Tosa/Piratella, Acque Minerali, Variante Alta, Rivazza) anhand der realen Kontrollpunkt-Koordinaten korrekt zu (verifiziert über alle 699 Punkte), und `soveny.001` sowie `grilles.001` sind in `imola.isExcludedFromBarriers` ausgeschlossen.
