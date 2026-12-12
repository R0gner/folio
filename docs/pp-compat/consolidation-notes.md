# Konsolidierung: offene Fragen und unsichere Einstufungen

Stand: PP 0.91.0 / Folio v0.2.10, 2026-12-12. Matrix: `matrix.yaml` (180 Zeilen, 19 Bereiche). Datenmodell: `datamodel.yaml`.

## Offene Schnittfragen für Max (mit Empfehlung)

1. **Was bedeutet desktop_only + Status?** 5 Zeilen (DAT-08, EIN-04 bis EIN-07) haben die Markierung desktop_only und in der Notiz den Vorschlag "n/a". Der Status ist dort entweder faktisch "open" oder "n/a", wenn die Funktion im Web gar nicht existieren kann. Empfehlung: Du setzt "nicht geplant", danach fallen diese Zeilen aus dem Paritäts-Nenner.
2. **Lesen über die API ohne UI.** api steht nur für Bearbeiten. Viele reine Berichte (Zeitmaschine, Volatilität, Sparplanliste, ttwror je Bestand) lassen sich zwar über die API lesen, haben aber view=open. Das steht nur in der Notiz. Empfehlung: so lassen. Falls gewünscht, einen vierten Aspekt `read_api` ergänzen.
3. **Folio-Backups (DAT-07) als "done" werten?** Der Mechanismus ist ein anderer, kann aber mehr als PP. Empfehlung: done lassen.
4. **Granularität der Buchungstypen (BUC-03 bis BUC-10, 8 Zeilen).** Empfehlung: so lassen. Sobald Buchungsmasken in die UI kommen, wird es wahrscheinlich typweise ausgeliefert.
5. **Kursquellen in 4 Familien (KUR-08 bis KUR-11).** Krypto-Börsen, EZB, Eurostat und Indien stecken in der Zeile "schlüssellos" (KUR-09). Empfehlung: so lassen.
6. **Dashboard (DSH-02 bis DSH-04) auf "partial", weil die feste Übersichtsseite einen Teil der Kennzahlen zeigt.** Streng genommen kann man Widgets weder auswählen noch konfigurieren, also wäre "open" ebenso vertretbar. Empfehlung: partial lassen und DSH-01 als eigentlichen Blocker sehen.
7. **Kapitalmaßnahmen-Workflows (Spin-off, Fusion, Wahldividende, Insolvenz)** haben wie vereinbart keine eigene Zeile. Nur BUC-18 Aktiensplit ist drin. Empfehlung: bestätigen.
8. **Ausgelassene Kleinfunktionen** ohne eigene Zeile: Portfolio-Report-Migration, Debug-Serverantwort, Kurse runden (steckt in KUR-12), Buchungszeit-Voreinstellung, Doppelklick-Editieren, Info-Tooltips, Beispieldatei, experimentelle Funktionen. Empfehlung: weglassen.
9. **EIN-03 REST-API/MCP:** Das ist eine (experimentelle) PP-Funktion seit 0.89, also eine echte Paritätszeile, obwohl MCP sonst als Folio-only gilt. Empfehlung: drinlassen, mit weight 1.
10. **Gewichte:** 34 Zeilen haben weight 3. Davon sind 20 im Anzeigen-Aspekt "done", aber nur 16 vollständig (Anzeigen und Bearbeiten done/n/a). In 11 Zeilen mit weight 3 ist die Bearbeitung in der UI open oder partial: WP-03, KUR-06, KON-02, BUC-03 bis BUC-06, BUC-12, BUC-13, KLA-07 und DSH-01. Das ist der Hauptblocker für einen Umstieg. Empfehlung: Gewichte so übernehmen und als Roadmap-Priorität nutzen.

## Zeilen mit unsicherem Folio-Status (nicht per Code/UI verifiziert)

- WP-05 / WP-06 (api partial): Krypto und HICP lassen sich vermutlich über `instrument.create` mit dem passenden Feed anlegen. Nicht getestet.
- WP-09 (view open): Ob der Status "inaktiv" irgendwo in der UI angezeigt wird, ist nicht geprüft.
- WAT-02 (edit done): Ob sich die Reihenfolge der Watchlists ändern lässt, ist nicht geprüft.
- KUR-05 (view partial): Die Hinweise (Notices) als Ersatz für die Statusansicht pro Wertpapier sind nicht im Detail geprüft.
- KUR-09 / KUR-11 (view done ab 0.1.0): Angenommen, weil Folio die PP-Core-Feeds nutzt. Nicht jede Feed-Familie ist getestet.
- KUR-10 (done ab 0.2.8): Es ist offen, ob Feeds mit API-Key vor 0.2.8 über die Umgebung schon teilweise liefen. Dann wäre ein Verlaufseintrag (history) 0.1.0 partial nötig.
- KUR-15 (partial): Zeitraum-Presets und Log-Skala im Kursdiagramm sind nicht einzeln geprüft.
- KON-03 (view done 0.2.7): Ob Referenzkonto und Notiz im Depot- bzw. Kontoauszug sichtbar sind, ist nicht geprüft.
- BUC-16 (partial): Ob das `source`-Feld in `TransactionItem` die Importquelle (Dateiname) oder nur den Besitzer (Konto/Depot) meint, ist unklar. Ich habe "Quelle nicht exponiert" angenommen.
- BUC-07 / BUC-08 (api-Verlauf 0.2.0 partial → 0.2.8 done): In welcher Version Zinsbelastung und Erstattungen dazukamen, ist aus den Notizen nicht eindeutig.
- IMP-02 / IMP-03 (partial): Im Import-Dialog gibt es keine Einzelauswahl. Ob es Optionen wie Kauf→Einlieferung gibt, ist nicht abschließend geprüft.
- KLA-02 (done): Ob die Treemap nach TTWROR einfärbt, ist nicht geprüft.
- KLA-03 (partial): Ob es eine %/absolut-Umschaltung im Zeitverlauf gibt, ist nicht geprüft.
- KLA-05 (api partial): Kopieren und Sortieren von Klassifizierungen fehlen in der Op-Liste (`taxonomy.create/update/delete`).
- FIL-10 (api done): Ob Folios ExchangeRateService Wertpapiere mit Zielwährung für die Umrechnung nutzt, ist ungeprüft.
- ANS-03 (partial): Ob es Zoom oder eine Legendenkonfiguration in Folio-Diagrammen gibt, ist nicht geprüft.
- ANS-05 (done): Die Schriftgröße läuft nur über den Browser-Zoom. Das ist bewusst großzügig gewertet.
- Allgemein zu `since` für v0.1.0 bis v0.2.7: Die Git-Historie ist gegraftet. Die Versionen stammen aus den Tag-Checks und Release-Notes von 5-folio.md.
