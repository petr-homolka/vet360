---
trigger: always_on
---

# Vet360 Permanent Brevo Design System Rule

**NIKDY nevycházej z jiného designového systému než z níže uzamčeného Brevo Design Systému (`app.brevo.com`).**
Při vytváření jakékoli nové obrazovky, modulu, formuláře, tabulky nebo komponenty ve Vet360 vždy znovupoužij existující komponenty v `@vet360/ui` (`packages/ui/src/`) a tokeny v `packages/ui/src/tokens.css` (`[data-theme='brevo']`). Nikdy nevymýšlej nové rozteče, barvy, zaoblení ani menší písmo.

---

## 1. Závazná typografie (`1rem = 16px`, `letter-spacing: 0`)

- **Základní písmo (`body`, ovládací prvky, tlačítka, vstupy, záložky, buňky tabulek, položky menu nastavení)**:
  - `--vet-font-size-base: 16px`, `line-height: 1.5` (`24px`), `letter-spacing: 0`
  - Písmo: `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif` (`--vet-font-sans`)
- **Nadpisy (`letter-spacing: 0`)**:
  - `H1` (`.vet-brevo-page-h1`): `32px / 40px`, `font-weight: 600`
  - `H2` (`.vet-brevo-section-divider-header h2`): `24px / 32px`, `font-weight: 600`
  - Názvy sekcí profilu (`.vet-brevo-profile-section-title`): `20px / 24px`, `font-weight: 600`
  - Štítky skupin menu (`.vet-brevo-settings-group-label`): `12px / 16px`, `font-weight: 400`, `opacity: 0.5`
  - Popisky formulářových polí (`Field`): `16px / 24px`, `font-weight: 600`, mezera nad vstupem `4px`

---

## 2. Závazné barvy a povrchy (`[data-theme='brevo']`)

- **Plátno a neutrální tóny**:
  - Pozadí a karty: `#ffffff` (`--vet-bg`, `--vet-surface`)
  - Primární text: `#1b1b1b` (`--vet-text`)
  - Sekundární / tlumený text: `#696969` (`--vet-text-muted`)
  - Ohraničení: `#e3e3e3` (`--vet-border`), jemné `#f0f0f0` (`--vet-border-subtle`), hover řádku `#f0f0f0` (`--vet-row-hover`)
- **Značková mátová a zelená**:
  - Levý sidebar: `#f9fff6` (`--vet-sidebar-bg`), hover `#e8fedf`, aktivní `#c7f9b8`
  - Primární zelená: `#0b996f` / `#02835c`, linkové ikony v hub kartách `#009260`
- **Interaktivní Iris fialová**:
  - Fokus, aktivní linky a indikátory: `#6358de` (`--vet-iris`)
  - Aktivní pill pozadí / info bannery: `#efeefc` (`--vet-iris-soft`), stisk / hover aktivního prvku `#dbd9f7`
- **Akční tlačítka**:
  - Primární CTA (`.vet-btn-primary`): `linear-gradient(0deg, #1b1b1b 0%, #2c2c2c 100%)`, bílý text, výška `40px`, `padding: 7px 15px`, `border-radius: 16px`
  - Nebezpečná / destruktivní akce: `#b51d37` / `#cf1a3b`

---

## 3. Závazné šablony rozvržení (Archetypy)

1. **Sekundární menu Nastavení (`.vet-brevo-settings-nav`)**:
   - Při vstupu do `Nastavení` se hlavní levý mátový sidebar automaticky sbalí na úzkou lištu ikon (`forceCollapsed`, `flushContent`).
   - Sekundární menu: šířka `300px`, `border-top` & `border-right: 1px solid #e3e3e3`, `border-top-right-radius: 32px`, `box-shadow: 0 1px 2px rgba(28, 28, 28, 0.08)`.
   - Nadpis `Nastavení`: `16px / 24px`, `font-weight: 600`, `padding: 32px` (výška `88px`).
   - Tělo navigace (`.vet-brevo-settings-nav-body`): `padding: 0 32px 120px 32px`; skupiny `.vet-brevo-settings-group` mají `margin-top: 20px` (první `0`), štítek skupiny `margin-bottom: 8px`.
   - Položky menu (`.vet-brevo-settings-item`): výška `32px`, `padding: 4px 8px`, `margin-bottom: 4px`, `border-radius: 8px`, aktivní `#efeefc` / `#6358de` / `font-weight: 600`.

2. **Plnostránkový profil entity a čtvrtinový Bento přehled (`PatientProfilePage`, `ClientProfilePage`)**:
   - **Nikde nepoužívej žádné kulaté avatary ani odznaky s ikonou v záhlaví profilů** (žádné `.vet-profile-avatar` ani `.vet-species-icon-badge` v hlavičkách `ClientProfilePage`, `PatientProfilePage` či uživatelů). Pouze uvnitř dílčích seznamových položek pacientů (např. karty `Pacienti klienta` nebo souhrnný panel trasy) lze zobrazit drobnou jednobarevnou čárovou ikonu druhu zvířete (`SpeciesIcon`).
   - Záložka `Přehled` používá 4sloupcovou čtvrtinovou Bento mřížku (`ProfileBlockBoard`: šířky bloků `1/4`, `2/4`, `3/4`, `4/4` na jemně tónovaném plátně `#f4f5f7` s bílými kartami `#ffffff`) s plynulým plovoucím přetahováním bloků a volitelnými KPI kartami přidávanými přes `+ Přidat kartu`.
   - Součástí hlavičky profilu je název entity, stavové pilulky, `UnderlineTabs` a rychlé akce vpravo; pod přehledem nebo v samostatných záložkách jsou detailní seznamy, faktury, historie a poznámky.

3. **Tabulky (`DataTable`) a přepínač `Karty | Seznam` (`BrevoKanbanBoard`)**:
   - Hlavička `th` výška `64px`, řádky `td` výška `56px`, horizontální `padding: 0 24px`.
   - Podpora lepkavého levého sloupce, checkboxů s plovoucí spodní lištou hromadných akcí, řazení, správy viditelných sloupců v `localStorage` a stránkování.

4. **Záložky (`UnderlineTabs`)**:
   - Výška `48px`, `16px / 24px`, spodní `2px` linka `#6358de`, jednořádkový horizontální posuv s `<` / `>` a `▾` výběrem při větším počtu záložek.

5. **Boční panely (`SlideoutDrawer`)**:
   - Vždy roztahovatelné myší za levou hranu (uloženo v `localStorage`), zavírané výhradně přes `ESC` / `×` / `Zrušit` / uložení (nikdy kliknutím mimo).
   - Každý detailní nebo importní panel musí mít čistý horní štítek typu záznamu (`eyebrow`, např. `LÉČIVO`, `KLIENT`, `SKLAD A CENÍK`) a nesmí mít useknutý podtitulek.
   - Importní a prázdné stavy používají vzdušnou vycentrovanou dropzónu (`border: 1.5px dashed var(--vet-iris-border)`, `background: var(--vet-iris-tint)`, ikona `52–60px` a jasné CTA tlačítko) místo namačkaných řádkových boxů.
   - Pole ve formulářích jsou zásadně pod sebou na plnou šířku (vedle sebe pouze úzce související páry jako `IČO + DIČ`, `PSČ + Město`, `Datum + Čas`, `Dávka + Jednotka`).

6. **Hub stránky nastavení (`Klienti a kartotéka`, `Návštěvy a Kanban`)**:
   - Jednosloupcový seznam bílých karet (`max-width: 460px`, `border-radius: 16px`, `1px solid #e3e3e3`) se zelenými linkovými ikonami `#009260` a rozkliknutím na detailní editor s tlačítkem `← Zpět na nastavení`.

---

## 4. Trvalá doménová UX pravidla Vet360

- Zvířata jsou vždy segmentována do 5 kategorií (`COMPANION` / `EQUINE` / `LIVESTOCK` / `EXOTIC` / `WILDLIFE`).
- Všude pro známé číselníky používej `AutocompleteInput` nebo vyhledávatelný `Select` s `×` vymazáním a `+ Přidat`.
- Každé dlouhé textové pole (`Textarea`) i editor (`RichTextSlashEditor`) má diktování přes ikonu mikrofonu v pravém záhlaví pole.
