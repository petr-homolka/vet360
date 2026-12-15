# Vet360 – Průběh vývoje po modulárních větvích

Větev `main` je ponechána čistě s dokumentací (`vetdokumentace.md` v2.8) a lokální zálohou ÚSKVBL dat (`data/usvkbl-vetmeds/`). Veškerý vývoj probíhá v samostatných modulových větvích slučovaných do `dev`.

## Stav modulů a větví

- [x] **`feat/core` → sloučeno do `dev`** (Jádro systému + 4 samostatné PWA aplikace + Webglobe PHP/MySQL schéma)
  - `@vet360/shared-domain`: typy (multi-tenant `practiceId`), neměnné `UID` + QR URL, DPH/ceník, ochranné lhůty vč. off-label kaskády (28/7/7), SPAYD QR, česká typografie, 5 kategorií zvířat + ITIS taxonomie.
  - `@vet360/module-sdk`: `EventBus` a `ModuleRegistry` pro striktní nezávislost modulů.
  - `@vet360/offline-sync`: `OutboxQueue`, detekce konfliktů, AES-GCM šifrované koncepty.
  - `@vet360/ui`: přepínatelné Design Tokeny (`brevo` výchozí vzdušný / `stripe` kompaktní), sdílené tabulky, QR karty, layouty.
  - `@vet360/api` (Node 26 `node:sqlite`) + `backend-php/` (Webglobe PHP 8.3 + `schema.mysql.sql`): auth, vzdálené odhlášení ztraceného zařízení, ARES 2 lookup, 2 269 přípravků ÚSKVBL, 8vrstvý kalendář, export zálohy včetně samostatného `prohlizec.html`.
  - 4 samostatné PWA aplikace: `apps/desktop` (5171), `apps/mobile` (5172), `apps/tablet` (5173), `apps/portal` (5174).
- [x] **`feat/m01-visits` → sloučeno do `dev`** (Klinická dokumentace a návštěvy: SOAP, případy, dávkování, fronta zmeškaných kontrol, marný výjezd, dvouvrstvé šablony rad, soukromé poznámky skryté v portálu, emituje `visit.confirmed`)
- [x] **`feat/m03-inventory` → sloučeno do `dev`** (Sklad léčiv, šarže, Auto & ÚSKVBL: blokace prošlých šarží a otevřených lahviček, ochranné lhůty vč. off-label kaskády 28/7/7, převodky do Auta, léková kniha, automatický odečet přes EventBus při potvrzení návštěvy)
- [x] **`feat/m04-billing` → sloučeno do `dev`** (Účtenky, faktury, SPAYD QR, EET 2.0 vč. offline fronty a EET OFF, párování banky dle VS, export CSV a Pohoda XML)
- [x] **`feat/m02-calendars-routes` → sloučeno do `dev`** (8vrstvý kalendář, blokace volna, schvalování žádostí o výjezd z portálu s prioritami, OSRM/Haversine optimalizace tras, dělení výjezdného ve stáji, `.ics` export)
- [x] **`feat/m11-ai-assistant` → sloučeno do `dev`** (Vypínatelný AI asistent: diktování, AI příjem léků vyfocením krabičky/dodáku s napojením na ÚSKVBL, AI import cizích zpráv, klinická doporučení se zdroji; výchozí stav OFF)
- [x] **`feat/ui-brevo-redesign` → sloučeno do `dev`** (Kompletní Brevo UI/UX redesign: autentický design systém podle `app.brevo.com`, mátový postranní panel `#f9fff6`, čisté bílé plátno, `PageHeader` + `UnderlineTabs` + vyhledávací `TableToolbar` + pravé vysouvací `SlideoutDrawer` panely pro formuláře a detaily bez mačkání prvků nad tabulkami, dvousloupcové Nastavení a sjednocený vzhled Desktop / Mobil / Tablet / Portál)
- [x] **`feat/ui-brevo-polish` → sloučeno do `dev`** (Vlastní naskinované komponenty `Select`, český kalendář `DatePicker`, `checkbox`, tenké posuvníky, pevné šířky filtrů a vyhledávání, vyšší víceřádková pole, jednoznačné popisky dávkování a kompletní počeštění stavů, vrstev a typů položek)
- [x] **`feat/ui-brevo-exact` → sloučeno do `dev`** (Přesná shoda pravého panelu s Brevo `Create a task`: čisté bílé tělo bez šedých podboxů a nápověd, `10px` zaoblení vstupů, 68px zelená hlavička bez rámečku kolem křížku, zavírání výhradně přes `ESC` / `Zrušit` / `×` / uložení – nikdy klikem vedle, vyhledávání bez diakritiky uvnitř výběru pacientů/klientů/položek, Brevo `Switch` přepínače pro anestezii a medikaci a strukturované dávkování s jednotkovým dropdownem místo ručního psaní)
- [x] **`feat/ui-autocomplete-prefill` → sloučeno do `dev`** (Univerzální komponenta `AutocompleteInput` pro diagnózy, léčiva z ÚSKVBL, skladový příjem, obce a blokaci volna + automatické předvyplnění dávky, frekvence, délky, termínu kontroly, šablony i pokynů podle druhu zvířete a léčiva)
- [x] **`feat/ui-extensible-lists` → sloučeno do `dev`** (Okamžitý křížek `×` pro vymazání a změnu volby v každém našeptávači a volitelných výběrech + ukotvené tlačítko `+ Přidat` na spodku všech číselníků a výběrů s trvalým uložením vlastních položek, aby měla veterinární lékařka vždy plnou rozhodovací pravomoc)
- [x] **`feat/ui-voice-dictation` → sloučeno do `dev`** (Integrované české hlasové diktování `cs-CZ` i lokální úprava textu bez AI v každém dlouhém poli `Textarea` + volitelný přepínač `Bez AI` / `S AI` napojený na `/api/v1/m11/polish-text` při zapnutém modulu M11)
- [x] **`feat/ui-patient-segmentation` → sloučeno do `dev`** (Segmentované založení pacienta podle 5 veterinárních kategorií `Domácí zvířata`, `Koně`, `Hospodářská`, `Exotická`, `Divoká`, rozšířená taxonomie 46 druhů + našeptávač plemen a kontextová evidenční pole pro Desktop i Klientský portál)
- [x] **`feat/taxonomy-full-import` → sloučeno do `dev`** (Lokální offline databáze `data/taxonomy/` z Wikidat CC0 + ITIS TSN: **2 191 druhů** rozdělených do 5 kategorií a **864 českých plemen** vč. 343 plemen psů, 61 koček, 97 koní a 64 skotu + API `/api/v1/taxonomy/species` s online GBIF fallbackem napojené na našeptávače Desktopu i Portálu)
- [x] **`feat/patient-notes-history` → sloučeno do `dev`** (`Poznámka ke zvířeti` s diktováním při založení i úpravě v *Kartě pacienta* + záložka `Historie` s chronologickým přehledem klinických návštěv M01, preskripcí i termínů z kalendáře + rychlé přidávání klinických upozornění a alergií přes `PATCH /api/v1/patients/:id`)
- [x] **`feat/ui-single-col-fields` → sloučeno do `dev`** (Sjednocení formuláře *Nový pacient* na jedno-sloupcové řazení na plnou šířku bez nesouvisejících polí vedle sebe)
- [x] **`feat/patient-custom-tabs-editor` → sloučeno do `dev`** (Samostatné záložky v *Kartě pacienta*: `Přehled | Poznámky | Historie | Vlastní… | + Přidat`, pojmenovatelné vlastní záložky s libovolným počtem pojmenovaných polí a bohatý editor `RichTextSlashEditor` s panelem ikon, diktováním i Notion `/` slash příkazy uložený v SQLite)
- [x] **`feat/ui-drawer-resize-tabs` → sloučeno do `dev`** (Roztahovatelná šířka všech bočních panelů myší za levou hranu s uložením v `localStorage`, jednořádková posuvná lišta záložek `UnderlineTabs` s šipkami `<` / `>` a stálým výběrem `▾` pro neomezené množství záložek + zjednodušení na vždy jedno čisté pole `RichTextSlashEditor` s jednořádkovou nástrojovou lištou na jednu záložku)
- [x] **`feat/ui-brevo-profiles-tables` → sloučeno do `dev`** (Plnostránkový Brevo 3sloupcový profil zvířete i majitele s finanční bilancí — celková útrata, zaplaceno, čekající, po splatnosti — kompletní tabulkové funkce jako výběr řádků, řazení sloupců, vlastní úprava a pořadí sloupců, lepkavý levý sloupec, stránkování, plovoucí lišta hromadného exportu i přepínač Karty / Kanban ↔ Seznam v Desktopu)
- [x] **`feat/ui-brevo-settings-suite` → sloučeno do `dev`** (Kompletní 3úrovňové Nastavení a Profil podle Brevo: sbalená ikona lišta vlevo + sekundární levé menu, 2sloupcový `Můj profil` vč. změny hesla a právních dokumentů, úzké `Obecné` s Danger Zone, `Jazyk a lokalizace`, správa týmu a provozoven, `SMTP, API klíče & ÚSKVBL/EET`, `AI asistent (M11)`, `Zabezpečení, aktivní relace & auditní log`, 5kartový hub `Návštěvy a Kanban` se zelenými ikonami a rozklikávacími editory fází/notifikací/měny i hub `Klienti a kartotéka` s plným uložením v SQLite)
- [x] **`feat/m02-google-calendar-suite` → sloučeno do `dev`** (Kompletní Google Kalendář rozhraní ve stylu Brevo: pohledy `Den / Týden / Měsíc / Agenda`, levý mini-kalendář + 10 barevně odlišených vrstev vč. soukromých událostí a úkolů, vyhrazený filtr & `.ics` / Webcal kanál pro konkrétní zvíře, zobrazení druhu zvířete a přejezdu u každé události, započtení soukromých zastávek do optimalizace tras, RFC 5545 `.ics` import/export s deduplikací i příprava na živou obousměrnou synchronizaci Google Calendar API)
- [x] **`feat/m02-calendar-map-ux` → sloučeno do `dev`** (Vlastní přejmenovatelné/barevné/sdílené kalendáře + checkboxy vpravo, automatický seznam `Kalendáře zvířat` s ikonami druhů pouze pro zvířata se záznamem, kalendáře na celou výšku okna, interaktivní Leaflet mapa s automatickým výpočtem trasy po otevření záložky, šedými body mimo trasu ke kliknutí, alternativami i přetahovatelnými průjezdními body a odhadem provozu, 2sloupcové číselníky `Klient`/`Pacient`, odstranění zkratky „OSRM“ a týdenní rozvrh provozní doby v záložce `Nedostupnost` přebitý nedostupností dne)

## Trvalé UX pravidlo (Brevo design systém, našeptávač, segmentace a diktování)
- **Závazný Brevo Design Systém (`always_on` pravidlo v `.agents/rules/brevo-design-system.md`)** – veškerý budoucí vývoj UI musí vycházet výhradně z uzamčeného Brevo design systému v `packages/ui/src/tokens.css` (`16px / 24px` typografie, `300px` sekundární menu nastavení, `#e3e3e3` / `#1b1b1b` / `#6358de` / `#0b996f` tokeny, 3sloupcové profily, `DataTable` a `SlideoutDrawer`), nikdy z jiného designu.
- **Nesouvisející pole v panelech nikdy nejsou vedle sebe** – pole jsou standardně pod sebou na plnou šířku s jednotným rozestupem; vedle sebe smí být jen těsně související páry (např. Datum + Čas, Dávka + Jednotka).
- **Zvířata a druhy se vždy segmentují podle veterinárních kategorií** (`COMPANION` / `EQUINE` / `LIVESTOCK` / `EXOTIC` / `WILDLIFE`) – formulář nového pacienta nejprve vybírá segment a následně nabízí jen druhy, plemena a evidenční pole (mikročip vs. UELN + pas koně vs. ušní známka + skupina vs. CITES vs. místo nálezu) příslušné danému segmentu.
- **Kdekoli v celém systému Vet360 je možné vybírat ze známého seznamu** (registr ÚSKVBL, seznam diagnóz, seznam klientů, pacientů, druhů zvířat, ceník, šablony rad, obce, časté důvody), **vždy se použije `AutocompleteInput` (našeptávač s možností vlastního textu) nebo `Select` s vyhledáváním (`searchable`)** – nikdy holé textové pole nebo dlouhý nevyhledávatelný dropdown.
- **Všechny našeptávače a vybrané seznamy musí mít vpravo křížek (`×`) pro rychlé zrušení volby** a **na konci každého seznamu musí být `+ Přidat`**, protože číselníky nesmějí být konečné a veterinární lékařka musí mít vždy poslední slovo.
- **Všechna dlouhá textová pole (`Textarea`) mají minimalistickou ikonu mikrofonu v pravém horním rohu** (český hlasový přepis přes Web Speech API `cs-CZ`, přehledná fallback hláška v embedded prohlížečích pro `Win + H` / Chrome / Edge + ikona pro lokální či AI úpravu textu).
- [ ] **Další připravené moduly pro příští iteraci:** `feat/m05-mailorder` (zásilkový výdej), `feat/m06-comms` (SMS/E-mail připomínky), `feat/m08-labs` (laboratoře), `feat/m09-registries` (CEP/ÚEHz/CITES), `feat/m10-hospitalization`, `feat/m12-analytics`, `feat/m13-team`

## Rychlé spuštění lokálně (po přepnutí na větev `dev`)
1. `npm install` (pokud ještě neproběhlo)
2. V jednom terminálu: `npm run dev:api` (REST API na `http://localhost:3001`)
3. V dalším terminálu podle aplikace:
   - Desktop: `npm run dev:desktop` (`http://localhost:5171`)
   - Mobil: `npm run dev:mobile` (`http://localhost:5172`)
   - Tablet: `npm run dev:tablet` (`http://localhost:5173`)
   - Klientský portál: `npm run dev:portal` (`http://localhost:5174`)
4. Demo účty (heslo pro všechny: `vet360-demo`):
   - Veterinářka: `jana@vet360.cz`
   - Asistentka: `sestra@vet360.cz`
   - Účetní: `ucetni@vet360.cz`
   - Klientský portál (majitelka): `klient@vet360.cz`
   - Superadmin: `superadmin@vet360.cz`
