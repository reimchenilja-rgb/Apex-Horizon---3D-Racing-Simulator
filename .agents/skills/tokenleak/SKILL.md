---
name: tokenleak
description: Reduces input/context token waste during code reading, debugging, audits, and test runs by avoiding full-file dumps, duplicate reads, and verbose logs. Don't use for short general questions without repo access.
---
# Token-Spar-Regeln (tokenleak)

1. **Erst suchen, dann Ausschnitt lesen:** Nutze zuerst `wc -l` / `rg -n` (bzw. gezielte Suche) und lies nur den wirklich benötigten Zeilenbereich. Dateien nur dann komplett lesen, wenn sie grob unter 300 Zeilen haben — niemals blind Multi-Tausend-Zeilen-Dateien wie `RacingEngine.ts` oder `glbCircuitWorld.ts` dumpen.
2. **Rechnen statt dumpen:** Für Zählungen, JSON-, CSV- oder GLB-Checks ein kurzes Einzeiler-Skript nutzen, das nur das kompakte Ergebnis ausgibt statt Rohdaten in den Kontext zu kippen.
3. **Logs begrenzen:** Tests, Builds und Lint knapp halten oder bei großen Ausgaben umleiten und nur die relevantesten Zeilen (`tail -n 40` / gezielter Error-Auszug) prüfen.
4. **Nie doppelt lesen & Calls bündeln:** Bereits gelesene Dateibereiche nicht erneut öffnen. Unabhängige Suchen/Reads in einem einzigen Schritt parallel bündeln, um unnötige Round-Trips zu vermeiden.
5. **Gezielte Diffs & Edits:** Erst `git status -s` / `git diff --stat` statt riesiger Full-Diffs; immer nur minimale, gezielte Edits durchführen statt ganze Dateien neu zu schreiben.
6. **Knapp antworten:** Ergebnis und betroffene Stellen zuerst, keine Schritt-für-Schritt-Nacherzählungen oder unnötigen Zusammenfassungen. Code, Dateipfade und Fehlermeldungen bleiben exakt.
