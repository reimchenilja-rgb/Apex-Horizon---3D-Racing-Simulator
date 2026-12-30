# Apex Horizon — Project Vision & Realism Standard

## Ziel
Apex Horizon wird schrittweise zu einer hochrealistischen 3D-Web-Rennsimulation auf dem Niveau von **Assetto Corsa** und **Gran Turismo** entwickelt — maximaler Realismus im Rahmen einer WebGL/Three.js-Engine bei dauerhaft stabiler Performance.

---

## Die 4 Säulen des maximalen Sim-Racing-Realismus

### 1. Simulations-Fahrphysik
- **Gewichtsverlagerung (Weight Transfer)**: Spürbares und sichtbares Eintauchen der Front beim Bremsen (Pitch/Dive), Neigen in Kurven (Roll), Einsinken beim Beschleunigen (Squat) und Absenken unter aerodynamischem Abtrieb — korrektes Vorzeichen für Lasttransfer auf Außenräder, Anti-Roll-Bar-Verteilung (LLTD) aus den Fahrzeugspezifikationen (`rollStiffness`, `pitchStiffness`), sowie individuelle Bodenwellen-/Curb-Radlaststörungen.
- **Reifenphysik & Grip**: Realistische Haftungsgrenzen (Untersteuern bei zu hohem Tempo, Übersteuern bei zu viel Gas in Kurven), Reifenlastsensitivität, Relaxationslänge, symmetrischer Kamm'scher Kreis (kombinierter Längs-/Querschlupf), unterschiedlicher Grip pro Rad auf Asphalt, Curbs, Kies und Gras (Split-μ).
- **Antrieb & Getriebe**: Realistische Drehmomentkurve, spürbare Schaltvorgänge mit Zugkraftunterbrechung, Rev-Matching/Blip, Sperrdifferenzial (LSD), ABS beim Vollbremsen und Traktionskontrolle (TCS).
- **Lenkung & Kamera**: Geschwindigkeitsabhängige Lenkübersetzung, Ackermann-Geometrie, realistische Trägheits-Kamera (gedämpftes Nicken, Wanken, Höhenfederung, Kurvenlag und dynamisches FOV statt starr am Fahrzeug zu kleben).

### 2. Fotorealistische Grafik & Atmosphäre
- **PBR-Materialien & Licht**: Realistische Lichtreflexionen auf Autolack (Clearcoat/Metallic mit Micro-Flakes), getöntem Glas, mattem Gummi, gebürsteten Felgen, Carbon-Gewebe und rauem Asphalt (PBR-Shader mit Normal-, Roughness- und Detail-Maps) sowie scharfe PMREM/IBL-Umgebungsreflexionen.
- **Beleuchtung & Schatten**: Hochauflösende, weiche Echtzeit-Schatten (`2048×2048`, `PCFSoftShadowMap`, texel-snapped) inklusive selektiver Streckenobjekte (Brücken, Tribünen, Boxengebäude, Gantries, Leitplanken, Bäume), realistischer Sonnenstand (insbesondere Sunset Chase mit langen Schatten, warmem Gegenlicht, anamorphotischem Flare und Bloom) sowie kräftige Umgebungsverdeckung / Contact-AO unter Fahrzeugen.
- **Strecken-Details**: Detaillierte 3D-Curbs, Abriebspuren/Gummi auf der Ideallinie, Leitplanken, Fangzäune, Start-/Zielbogen, realistische Vegetation — keine schwebenden oder sterilen Objekte.
- **Partikel & Effekte**: Feiner Reifenrauch (auch bei blockierenden Vorderrädern), kontinuierliche radgenaue Bremsspuren auf Asphalt, Kies-/Grasspritzer, gerichtete Funken, Bremsscheibenglühen, Hitzeflimmern/Bremslicht-Reflexionen.

### 3. Immersives Web Audio
- Drehzahlabhängiger Motorsound mit deutlichen Lastwechsel-Unterschieden zwischen Vollgas und Schubbetrieb (Overrun), echter Zündunterbrechung beim Hochschalten, gangabhängigem Getriebeheulen, Reifenquietschen nahe der Haftungsgrenze sowie eigenständigen Fahrgeräuschen auf Curbs, Kies und Gras.

### 4. Performance & technische Perfektion
- Durchgehend **≥ 60 FPS** in allen Kamera-Modi (`Day Chase` & `Sunset Chase`).
- **0 Fehler und 0 Warnungen** in der Browser-Konsole.
- Fehlerfreie Checks: `npm run lint`, `npx tsc --noEmit`, `npm run build` und `npx tsx --test src/sim/physics.test.ts`.

---

## Blender Headless 3D-Asset-Pipeline (Dauerhafte Vorgabe)
Für hochwertige 3D-Grafik und Streckendetails wird **Blender im Hintergrundmodus** eingesetzt:

```bash
blender --background --python scripts/blender/<skript>.py
```

### Vorgaben für alle Blender-Assets
1. **Format & Speicherort**: Export als optimierte `.glb`-Dateien in `public/models/`.
2. **PBR-Materialien & Texturen**: Alle Materialien nutzen `Principled BSDF` mit korrekten Metallic-, Roughness- und Normal-Maps. Prozedurale/generierte Bildtexturen müssen vor dem glTF-Export mit `img.pack()` in die `.glb` eingebettet werden.
3. **Blender 4.x Socket-Kompatibilität**: Socket-Namen versionssicher über eine Hilfsfunktion setzen (`Coat Weight`, `Coat Roughness`, `Specular IOR Level`, `Emission Color`, `Emission Strength` mit Fallback auf 3.x-Namen).
4. **Koordinatensystem**: glTF exportiert Y-up; Fahrzeuge müssen in Three.js/glTF nach **`+Z`** zeigen und mit den Reifen exakt auf **`Y = 0`** stehen (in Blender Z-up: Front nach `-Y`, Boden bei `Z = 0`).
## Erstellte Blender-4.0.2-Assets (Stand Runde 8)
- **Hero-Rennwagen** (`scripts/blender/build_apex_gt3_car.py` → `public/models/apex_x1000_gt3.glb`): **20.402 Tris**, **1,18 MB**, **11 eingebettete PBR-PNGs** (`Paint`, `Carbon Twill`, `Rotor`, `Tire`), separate Räder `WHEEL_LF/RF/LR/RR`, Bremssättel `Caliper_FL..RR`, Lenkrad `STEER_HR`, hohle Titan-Endrohre, FIA-Regenleuchte, clipfreies LED-Band.
- **Strecken-Assets** (`scripts/blender/build_track_props.py` → `public/models/track/`):
  - `fia_curb_segment.glb` (104 Tris, 180,0 KB, 3 PBR-PNGs)
  - `armco_barrier.glb` (124 Tris, 82,6 KB, 3 PBR-PNGs)
  - `catch_fence.glb` (122 Tris, 11,9 KB, 1 Alpha-Cutout-PNG)
  - `start_gantry.glb` (2.360 Tris, 158,8 KB, `24,4 m` Spannweite, `"APEX HORIZON  GT3"`-Carbon-Banner, 5 fest verschraubte FIA-Startampeln mit Blendenhauben)
  - `vegetation_pack.glb` (164 Tris, 30,6 KB, `Tree_Conifer`, `Tree_Deciduous`, `Shrub_Cluster`, 2 Alpha-PNGs)
  - **`track_props_pack.glb`** (**2.874 Tris**, **462,6 KB**, **10/10 eingebettete PBR-PNGs**) — gebündeltes Einzelpaket für 1-Request-T=0-Preload in `glbCircuitWorld.ts`.
- **Blender-4.0.2-Export-Regel (VM)**: Ubuntu Blender 4.0.2 benötigt `python3-numpy` und verwirft `img.pixels.foreach_set()` + `img.pack()` ohne Disk-Zwischenspeicherung; daher Bilddaten stets per `write_png_rgba()` in ein `TemporaryDirectory` schreiben, mit `bpy.data.images.load()` laden und `img.pack()` aufrufen.

---

## Arbeitszyklus (mindestens 8 Verbesserungsrunden — abgeschlossen)
Jede Runde folgt strikt diesem Ablauf:
1. **Analyse**: Code und aktuelle Screenshots prüfen — größte verbleibende „Arcade"- oder „unfertige Grafik"-Schwäche identifizieren.
2. **Umsetzung**: Tiefgreifende, realistische Verbesserung (abwechselnd Physik, Grafik/Shader, Blender 3D-Assets/Streckendetails, Kamera/Effekte, Audio, Performance).
3. **Technischer Check**: `npm run lint && npx tsc --noEmit && npm run build && npx tsx --test src/sim/physics.test.ts` — jeden Fehler sofort beheben (**71/71 PASS**).
4. **Browser-Test (Sub-Agent)**: Live-Test im Browser, Screenshots aus **Day Chase** und **Sunset Chase**, Prüfung von Metriken (`window.__APEX_PROFILE__`) und Browser-Konsole.
5. **Kritik-Schleife**: Ehrlicher Vorher/Nachher-Vergleich der Screenshots (Licht, Schatten, Asphalt, Fahrzeuglage, Reflexionen, GPU-Budget) und Dokumentation in `IMPROVEMENT_LOG.md`.
