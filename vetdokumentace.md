# Vet360 – Projektová dokumentace systému pro veterinární praxi

**Verze dokumentu:** 2.8 (podrobný návrh k připomínkování)  
**Datum:** 4. prosince 2026  
**Určeno pro:** Paní veterinářku (věcné posouzení a schválení) & realizační tým (závazný podklad pro vývoj)  
**Působnost:** Česká republika (česká legislativa, české účetnictví, vše v češtině)

---

> **Úvodní slovo pro paní veterinářku:**  
> Tento dokument je napsán pro vás – bez zbytečného technického žargonu. Popisuje, jak bude fungovat váš budoucí systém **Vet360** v každodenním provozu na výjezdech i doma u počítače. Zatím není nic naprogramováno.  
>
> Prosíme vás, abyste si dokument v klidu prošla a u každé části si řekla: *„Tohle mi ušetří práci“*, *„Tohle dělám v praxi trochu jinak“* nebo *„Tohle mi tu chybí“*. Na úplném konci (sekce 10) je krátký seznam praktických otázek. Jakmile dokument společně doladíme a schválíte ho, stane se pevným plánem, podle kterého systém postavíme.

---

## 1. Proč Vet360 vzniká a co vám přinese

Dnes vedete praxi s papírovým blokem a veškerou administrativu – od zápisu vyšetření přes hledání šarží léků až po vypisování účtenek, faktur a hlídání očkování – děláte ručně. To v praxi znamená:
- hodiny večerní administrativy po návratu z terénu,
- riziko, že se v rychlosti zapomene naúčtovat spotřebovaný materiál, injekce nebo část výjezdného,
- ruční hlídání expirací léků v autě a ochranných lhůt u hospodářských zvířat či koní,
- stres při pomyšlení na kontrolu z KVS, ÚSKVBL nebo finančního úřadu,
- nutnost nosit v hlavě desítky termínů přeočkování, kontrol a telefonátů klientům.

**Cílem Vet360 je vzít vám tuhle zátěž z rukou**, aby systém pracoval pro vás – tiše na pozadí, v autě na mobilu, při vyšetření na tabletu i doma na počítači.

### Jak systém poroste společně s vaší praxí
- **Dnes:** Navrženo přesně pro **jednu terénní veterinářku**, která jezdí za pacienty autem (auto funguje jako mobilní ordinace i příruční sklad).
- **Zítra:** Až otevřete první (nebo více) **kamenných ordinací** a přibudou **kolegové, sestřičky, asistenti nebo zástup za dovolenou**, systém se nebude muset zahazovat ani předělávat. Jen zapnete připravené části (tým, ordinace, hospitalizace).
- **Do budoucna:** Pokud by se systém někdy nabízel i dalším veterinárním praxím, základ s tím počítá, aniž by vás to dnes jakkoliv zatěžovalo.

---

## 2. Jak je systém postaven: Stavebnice z nezávislých modulů

Systém **Vet360** nebude jeden obří neproniknutelný balík, ale **chytrá stavebnice**:

1. **Nejprve vznikne pevné Jádro (základna)** – evidence klientů, katalog zvířat, ceník, základní nastavení, kalendářová osa, přihlášení a bezpečný offline režim.
2. **Vše ostatní jsou samostatné moduly (stavební kostky)**, které se programují a připojují postupně a **nesmí na sobě být závislé**.

### Co to znamená prakticky pro vás?
- **Každý modul lze kdykoliv zapnout nebo vypnout** podle toho, co zrovna potřebujete.
- **Žádný modul nesmí „shodit“ zbytek systému:**
  - Když vypnete **AI asistenta (diktování)**, všechno ostatní – návštěvy, sklad, fakturace i kalendáře – funguje dál na 100 % bez omezení.
  - Když zatím nepotřebujete **Hospitalizaci** (nemáte ordinaci) nebo **Správu zaměstnanců** (pracujete sama), tyto moduly budou vypnuté a vůbec vám nebudou překážet na obrazovce.
  - Když by byl vypnutý **Sklad**, pořád můžete normálně zapisovat návštěvy a vystavovat účtenky (šarži léku prostě jen dopíšete ručně).
- Když jsou ale dva moduly zapnuté současně (např. *Návštěvy* a *Sklad*), **automaticky spolu spolupracují** – zapíšete aplikovanou injekci a systém ji sám odečte z kufru vašeho auta a doplní na účtenku.

```mermaid
flowchart TD
    CORE["JÁDRO SYSTÉMU (Základna)<br/>Klienti · Katalog zvířat & QR karty · Ceník · Kalendářová osa · Lokace/Auto · Offline provoz · Přepínač modulů"]

    CORE --- M01["M01: Návštěvy a zdravotní karta"]
    CORE --- M02["M02: Kalendáře, výjezdy a trasy"]
    CORE --- M03["M03: Sklad léčiv, šarže a auto"]
    CORE --- M04["M04: Účtenky, faktury, EET 2.0 a banka"]
    CORE --- M05["M05: Zásilkový výdej léčiv"]
    CORE --- M06["M06: SMS / E-mail a připomínky"]
    CORE --- M07["M07: Klientský portál pro majitele"]
    CORE --- M08["M08: Laboratoře a výsledky"]
    CORE --- M09["M09: Registry ČR (CEP, ÚEHz, CITES)"]
    CORE --- M10["M10: Hospitalizace (budoucí ordinace)"]
    CORE --- M11["M11: AI asistent (diktování a doporučení)"]
    CORE --- M12["M12: Ekonomika a přehledy praxe"]
    CORE --- M13["M13: Tým, zaměstnanci a směny"]
```

---

## 3. Srdce systému: Spojení kalendářů v čase a přehledných tabulek

Klasické staré veterinární programy vznikly pro recepci v kamenné ordinaci, a proto jsou plné složitých tabulek. Terénní veterinářka ale **žije v čase a na cestě** – ráno řeší, kam jede v 9:00, jestli stihne přejezd do 10:30, komu zítra končí ochranná lhůta a jaká lahvička příští týden vyexpiruje.

**Vet360 proto spojuje to nejlepší z obou světů:**
- **Pro každodenní práci v terénu a plánování (hlavní pohled na mobilu i tabletu):** Systém staví na **propojených kalendářích a časové ose** každého zvířete.
- **Pro sklad, fakturaci, ceníky a vyhledávání (hlavní pracovní nástroj na počítači):** Systém nabízí **čisté, bleskurychlé přehledové tabulky** (inspirované rozhraním Stripe), kde na jedno kliknutí uděláte příjem zboží, inventuru, kontrolu neuhrazených faktur nebo hromadný export pro účetní.

### 3.1 Osm propojených vrstev kalendáře (vše v čase)

Kalendář si představte jako vrstvy na mapě, které si jedním kliknutím zapínáte nebo vypínáte:

| Kalendář (vrstva) | Co přesně zobrazuje a hlídá | Pro koho je určen |
| :--- | :--- | :--- |
| **1. Můj pracovní kalendář** | Naplánované výjezdy, vyšetření, **automaticky spočítané doby přejezdu autem mezi klienty** (aby se vám termíny nikdy nepřekrývaly!), pohotovosti, čas na administrativu i osobní volno/dovolenou. | Paní veterinářka |
| **2. Kalendáře kolegů a týmu** *(do budoucna)* | Přehled více veterinářů / asistentů vedle sebe – kdo je v terénu, kdo v ordinaci, kdo má dovolenou. Snadné přetažení výjezdu na kolegu při nemoci nebo zástupu. | Celý tým |
| **3. Kalendář každého zvířete (časová osa)** | Kompletní vertikální časová osa pacienta: minulé návštěvy, operace a očkování + budoucí termíny (přeočkování, odčervení, kontroly, **automatické hlídání zmeškané kontroly po medikaci**, **aktivní ochranné lhůty od–do**, plán podávání léků). | Veterinářka + (vybrané údaje) majitel |
| **4. Kalendář majitele / chovatele** | Jeden přehledný kalendář pro celou domácnost, stáj nebo farmu: kdy přijede veterinářka, které zvíře potřebuje příští měsíc očkovat, kdy končí ochranné lhůty u jednotlivých krav/koní. Možnost přidání přímo do vlastního mobilu klienta. | Majitel v Klientském portálu |
| **5. Kalendář skladu a expirací** | Automatický „hlídací pes“ zásob: upozorní 30 a 14 dní před vypršením šarže, hlídá **lhůtu spotřeby po otevření vícedávkové lahvičky** (např. 28 dní od propíchnutí), připomíná inventury a pravidelné objednávky léčiv. | Veterinářka / skladník |
| **6. Kalendář legislativy a povinností** | Hlídá zákonné a provozní termíny: platnost certifikátu EET 2.0, **upozornění na zrušené registrace léčiv z Věstníku ÚSKVBL** (pokud je máte skladem), lhůty pro zápisy/hlášení (CEP, ÚEHz, KVS), pravidelné revize a kalibrace přístrojů (RTG, USG), daňové/účetní uzávěrky, ale klidně i STK a servis výjezdového auta. | Veterinářka |
| **7. Kalendář zásilek a opakovaných léků** | Připomíná, kdy stálému pacientovi dochází chronická medikace nebo antiparazitika a kdy je potřeba odeslat další zásilku; sleduje doručení balíků. | Veterinářka |
| **8. Kalendář hospitalizace** *(budoucí ordinace)* | Hodinový rozpis pro hospitalizované pacienty (v 8:00 infuze, ve 12:00 antibiotika, v 16:00 měření teploty a krmení). | Ordinace / sestry |

### 3.2 Jak zůstane kalendář vždy dokonale přehledný
Aby se kalendář u stovek pacientů nikdy nezměnil v nepřehlednou barevnou zeď, dodržuje jasné rozdělení:
- **Hodinová mřížka dne** patří výhradně **výjezdům, přejezdům a ordinačnímu času** – na první pohled vidíte, kdy máte volné okno.
- **Hlídací události** (blížící se expirace šarží, termíny očkování, konce ochranných lhůt, STK, legislativa) se zobrazují přehledně v **horním pruhu „Hlídání a úkoly dne“** a jednotlivé vrstvy lze kdykoliv jedním klikem skrýt či zobrazit.
- **Kde místo kalendáře použijete tabulku:** Příjem léků na sklad a inventura, přehled neuhrazených faktur a párování s bankou, okamžité vyhledání pacienta podle jména/čipu a hromadné rozesílky připomínek běží v přehledných tabulkách s rychlým filtrem.
- **Sdílení s vaším mobilem:** Svůj pracovní kalendář si můžete bezpečně promítnout i do běžného kalendáře v telefonu (Apple / Google), abyste měla přehled i při plánování rodinných věcí.

---

## 4. Podrobný katalog a segmentace zvířat

Protože pečujete o všechny druhy zvířat – od štěněte přes sportovního koně, stádo ovcí a suchozemskou želvu až po zraněného ježka – musí systém každému zvířeti rozumět. Nejde jen o „hezké zaškatulkování“, ale hlavně o to, že **každá skupina má jiná pravidla pro léky, identifikaci, dávkování i zákony**.

### 4.1 Přehled kategorií v katalogu zvířat

#### A. Domácí a zájmová zvířata (Společenská)
- **Zástupci:** Psi, kočky, fretky, drobní savci (morče, křeček, potkan, myš, osmák degu, činčila, pískomil, **zakrslý králík – mazlíček**), okrasní ptáci (andulka, korela, kanár, agapornis, zebřička).
- **Co karta eviduje:** Jméno, plemeno, pohlaví a stav kastrace, barva/znaky, váha (s grafem vývoje), mikročip, číslo Petpasu, stav zápisu v **Centrální evidenci psů (CEP)**, očkovací a odčervovací schéma, alergie, povaha (např. *„bojácný, nutný náhubek“*).

#### B. Koně a lichokopytníci (Zvláštní režim)
- **Zástupci:** Koně (rekreační, sportovní, dostihoví, chovní, hříbata), poníci, osli, mezci, muly.
- **Klíčové specifikum v kartě:**
  - Číslo **Pasu koňovitých (UELN)** a mikročip.
  - **Status v pasu (potravinový vs. nevratně vyloučený z lidské spotřeby):** Systém u každého koně výrazně zobrazuje, v jakém je režimu. U koně, který *není* vyřazen z potravinového řetězce, systém hlídá zakázané látky (např. fenylbutazon) a 6měsíční ochrannou lhůtu u tzv. nezbytných látek pro koňovité.
  - **Sportovní / dopingový režim (volitelný štítek):** Upozornění pro majitele sportovního koně na možné dopingové ochranné lhůty (ČJF / FEI).
  - Umístění: kůň může mít jiného **majitele** (který platí fakturu) a jinou **stáj / ustajovatele** (kam se jezdí a kdo je kontaktní osobou na místě).

#### C. Hospodářská zvířata (Farmy, malochovy, včely, ryby)
- **Zástupci a jejich specifika:**
  - **Skot** (dojnice, masný skot, telata, býci) – ušní známky, číslo hospodářství, ochranné lhůty zvlášť na **maso** a zvlášť na **mléko**.
  - **Prasata** (chovná, výkrm, selata) – pozor: *miniprasátko v bytě* má stejný druh, ale může být v kartě označeno jako nepotravinový mazlíček (přesto podléhá veterinárním pravidlům chovu prasat!).
  - **Ovce a kozy** – ušní známky/bolusy, ochranné lhůty na **maso** a **mléko**.
  - **Drůbež** (nosnice, brojleři, kachny, husy, krůty, křepelky, pštrosi) – nejčastěji **skupinová evidence (hejno / hala)**, ochranné lhůty na **maso** a **vejce**.
  - **Králíci (masní)** – rozlišení od zakrslých králíků, ochranná lhůta na maso, možnost evidence po kotcích/vrzích.
  - **Ryby** (rybníky, sádky, akvakultura) – skupinová evidence, ochranné lhůty počítané ve **stupňodních** (závisí na teplotě vody!).
  - **Včely** (včelstva / stanoviště / úly) – číslo chovatele a stanoviště, léčení varroázy, ochranné lhůty na **med**.
  - **Farmová zvěř a velbloudovití** (daňci, jeleni, mufloni, lamy, alpaky).
- **Evidence jednotlivce vs. skupiny:** Systém bez problémů zvládne jak konkrétní krávu č. `CZ 123456`, tak skupinový záznam typu *„Kotec č. 3 – 14 selat“*, *„Hejno nosnic – výběh sever (40 ks)“* nebo *„Včelnice Sad – 12 úlů“*.

#### D. Exotická a terarijní zvířata
- **Zástupci:**
  - **Plazi:** hadi (krajty, užovky, hroznýši), suchozemské a vodní želvy, ještěři (agamy, gekoni, chameleoni, leguáni, varani).
  - **Obojživelníci:** žáby, axolotli, čolci, mloci.
  - **Velcí a chránění ptáci:** velcí papoušci (žako, ara, kakadu, amazoňan), sokolničtí dravci.
  - **Exotičtí savci:** ježci bělobřiší, vakoveverky, primáti, surikaty, kapybary.
  - **Bezobratlí:** sklípkani, štíři, strašilky.
- **Co karta eviduje navíc:** Přesný český i latinský název (řád/čeleď), **CITES dokumenty** (číslo registračního listu, výjimky, nesnímatelný kroužek či čip), poznámky k podmínkám chovu (teplota v teráriu, UV-B osvětlení, vlhkost, zimování) – což je u exotů často klíč k diagnóze.

#### E. Divoká a volně žijící zvířata
- **Zástupci:** Poranění dravci, sovy, čápi, labutě, ježci, veverky, zajíci, srnčí/černá zvěř, lišky, netopýři.
- **Co karta eviduje navíc:** Zvíře nemá soukromého majitele – jako „klient“ může být uvedena **záchranná stanice, obec, myslivecký spolek nebo nálezce**. Eviduje se **místo a datum nálezu** a **výsledek péče** (vypuštěno zpět do přírody / předáno záchranné stanici / uhynulo / eutanazie).

#### F. Vědecká taxonomie živočichů (ITIS / latinská hierarchie)
- Nad celým katalogem zvířat bude volitelně napojen **mezinárodní taxonomický strom (ITIS – Řád → Čeleď → Rod → Druh)** s českými i latinskými názvy.
- U běžných druhů (pes, kočka, kůň, kráva) stačí vybrat z rychlé nabídky; u vzácných **exotických, terarijních nebo divokých druhů** ale lékařka snadno dohledá přesný vědecký název i příbuznou čeleď (důležité pro CITES, protokoly a odbornou dokumentaci).

---

### 4.2 Dvě zásadní pravidla napříč všemi druhy zvířat

#### 1. Samostatný příznak „Potravinové vs. Nepotravinové zvíře“
U každého zvířete je jasně a viditelně označeno, zda spadá do potravinového řetězce (**ANO / NE**). Je to oddělené od druhu zvířete právě kvůli případům jako *kůň*, *králík* nebo *miniprase*. Jakmile je u zvířete zapnuto **Potravinové = ANO**, systém se přepne do přísného ochranného režimu (hlídá povolené léky, počítá ochranné lhůty, vyžaduje odůvodnění při výjimečném podání).

#### 2. Vlastní „rodné číslo“ pacienta v systému a QR karta (řešení zvířat bez čipu)
Řada zvířat (kočky, králíci, slepice, želvy, divoká zvířata) nemá čip ani ušní známku. Aby nikdy nevznikl zmatek:
- Každé zvíře (nebo evidovaná skupina/hejno) dostane při založení vlastní **neměnný kód v systému** – například `VET-KON-2600042` nebo `VET-PES-2600118`.
- Tento kód se **nikdy nemění** (ani když zvíře změní majitele) a je nezávislý na čipu či státních registrech (čip, pas, známka i CITES jsou k němu přiřazené zvlášť).
- Systém ke každému kódu vygeneruje **QR kód**, který můžete vytisknout na **kartičku zvířete** (majitel si ji nalepí do pasu, na stájové dvířka nebo na přepravku) a automaticky se tiskne i na každou účtenku a zprávu.
- Při příštím výjezdu stačí v mobilu namířit foťák na QR kód a **za vteřinu máte otevřenou celou historii zvířete**.

---

## 5. Česká legislativa a její napojení na druhy zvířat (stav 2026/2027)

Systém Vet360 je navržen přímo pro české prostředí. Jeho úkolem je **hlídat zákonné povinnosti za vás**, abyste nemusela mít v hlavě všechny vyhlášky a při případné kontrole měla vše připravené na dvě kliknutí.

### 5.1 Legislativa podle druhů zvířat

| Skupina zvířat | Zákonné povinnosti v ČR | Jak vám Vet360 pomůže |
| :--- | :--- | :--- |
| **Psi** | • Povinné očkování proti vzteklině (ze zákona platné jen u očipovaného psa).<br>• **Centrální evidence psů (CEP u KVL ČR)** – v ostrém provozu od **1. 7. 2026** (§ 5e veterinárního zákona). Samotný čip ani soukromý registr zápis do CEP nenahrazují; zápis provádí veterinář na žádost chovatele.<br>• Pravidla pro vystavení a evidenci EU Petpasu. | • Upozorní, pokud očkujete proti vzteklině psa bez zapsaného čipu.<br>• U každého psa vede jasný stav: *„Zapsán v CEP / Chovatel požádal / Neřešeno“*, pohlídá poplatek v ceníku a připraví podklady pro zápis.<br>• Hlídá termíny přeočkování vztekliny v kalendáři. |
| **Koně a lichokopytníci** | • Evidence **Pasu koňovitých (UELN)**.<br>• Přísné rozlišení potravinový vs. nevratně vyřazený kůň.<br>• U potravinových koní zápis léčiv do pasu a u tzv. nezbytných látek povinná **6měsíční ochranná lhůta**. | • Barevně zvýrazní status koně hned v hlavičce karty.<br>• Zablokuje omylem vybraný zakázaný lék u potravinového koně.<br>• Připomene zápis do papírového pasu a uloží 6měsíční ochrannou lhůtu do kalendáře. |
| **Hospodářská zvířata** *(skot, prasata, ovce, kozy, drůbež, králíci, ryby, včely)* | • **Ústřední evidence (ÚEHz / ČMSCH / Registr zvířat MZe)** – číslo hospodářství, ušní známky, skupinová evidence.<br>• **Záznam o použití/výdeji léčiv (Léková kniha)** podle zákona č. 378/2007 Sb., vyhl. č. 344/2008 Sb. a Nařízení (EU) 2019/6.<br>• Povinné **ochranné lhůty** (maso, mléko, vejce, med, stupňodny u ryb).<br>• Pravidlo **kaskády (off-label)**: při použití léku mimo schválený druh/indikaci platí minimální zákonné lhůty (např. min. 28 dní maso, 7 dní mléko/vejce) a povinné odůvodnění.<br>• **Archivace záznamů min. 5 let.** | • Automaticky dopočítá přesné datum konce ochranné lhůty a zapíše ho do kalendáře zvířete i farmáře.<br>• Při zaškrtnutí *off-label* sám pohlídá minimální zákonné dny a nepustí uložení bez krátkého odůvodnění.<br>• Jedním kliknutím vygeneruje zákonný **Záznam o použití léčiva** pro chovatele.<br>• Všechny záznamy léčiv bezpečně archivuje minimálně 5 let (nelze je zpětně potichu smazat). |
| **Exotická zvířata** | • **CITES** (evidence povinně registrovaných chráněných druhů – želvy, velcí papoušci, vybraní plazi).<br>• Zvířata vyžadující zvláštní péči (jedovatí a nebezpeční druhy – povolení KVS). | • Samostatná pole pro čísla CITES dokumentů, kroužků a povolení.<br>• Možnost vyfotit a uložit kopii CITES listu přímo ke kartě zvířete. |
| **Divoká zvířata** | • Povinná hlášení nebezpečných nákaz Krajské veterinární správě (např. ptačí chřipka, africký mor prasat, podezření na vzteklinu).<br>• Spolupráce se záchrannými stanicemi u zvláště chráněných živočichů. | • Šablona záznamu nálezového zvířete a předávacího protokolu pro záchrannou stanici nebo obec.<br>• Rychlý export podkladů pro KVS. |

### 5.2 Legislativa napříč celou praxí (léky, zásilky, finance, GDPR)
- **Zásilkový výdej veterinárních léčiv (pravidla ÚSKVBL):**
  - V ČR nelze posílat poštou libovolný lék na předpis bez splnění přísných zákonných podmínek. Systém proto u každé položky v ceníku rozlišuje 3 režimy:
    1. *Povolené pro zásilkový výdej* (volně prodejné / vyhrazené přípravky, krmné doplňky, antiparazitika dle platných pravidel),
    2. *Vázané na předpis / klinické vyšetření* (systém hlídá podmínky a upozorní na zákonné omezení),
    3. *Pouze k přímé aplikaci lékařem* (nelze zařadit do zásilky).
  - Systém hlídá i **teplotní režim** (upozorní, že termolabilní lék nelze poslat běžným balíkem bez chladicího řetězce), ukládá šarži v každém balíku, generuje příbalové pokyny a archivuje doklad o doručení.
- **EET 2.0 (zákon č. 180/2026 Sb., ostrý provoz od 1. 1. 2027):**
  - Systém sám pozná, kdy je platba **kontaktní** (hotovost, karta, QR kód placený při osobním setkání na výjezdu → automaticky se eviduje do EET 2.0) a kdy jde o **vzdálený bankovní převod** na fakturu (do EET 2.0 se neposílá).
  - Pokud spadáte do 1. pásma paušální daně a zvolíte zákonný režim **EET OFF**, stačí přepnout jedno nastavení.
  - Při výpadku signálu v terénu se tržba neztratí – odešle se sama v zákonné lhůtě, jakmile chytíte signál.
- **Ochrana osobních údajů (GDPR):**
  - Každý vidí jen to, co smí: vaše účetní vidí jen faktury (nikdy nevidí soukromé zdravotní poznámky), majitel zvířete v portálu vidí jen svá zvířata a klientské zprávy (nikdy vaše interní poznámky). Všechna data jsou šifrovaná a uložená v ČR/EU.

---

## 6. Jak vypadá běžný pracovní den s Vet360 (praktické workflow)

Pro lepší představu, jak systém skutečně změní vaši každodenní práci, si projděme jeden typický pracovní den od rána do večera.

### Ráno doma u kávy (5 minut)
1. Otevřete na počítači nebo mobilu **Dnešní kalendář**.
2. Vidíte všechny naplánované výjezdy seřazené na mapě v optimálním pořadí včetně vypočítaných časů přejezdu.
3. Systém vás v horní liště upozorní: *„V autě zbývají jen 2 dávky vakcíny a 1 lahvička analgetika. Chceš doplnit z domácího skladu?“* Vezmete krabičky z lednice a dvěma kliknutími je v systému přesunete do „Auta“.
4. Sednete do auta a v mobilu u prvního klienta klepnete na tlačítko **„Jedu za vámi“** – klientovi odejde krátká SMS s očekávaným časem příjezdu.

### Výjezd č. 1 – Stáj na samotě bez mobilního signálu (Offline režim)
1. Přijedete ke koni, signál nikde. Mobilní aplikace se sama přepne do klidného **Offline režimu** – vše normálně funguje.
2. Namíříte mobil na **QR kartičku** nalepenou na dvířkách boxu (nebo zadáte jméno koně). Ihned vidíte kartu: kůň je *potravinový*, loni měl koliku, alergie na penicilin (červený štítek).
3. Provedete vyšetření a podáte injekci. Aby vás v zimě nebo ve spěchu nezdržovalo ťukání do klávesnice, stisknete velké tlačítko **Nadiktovat záznam** *(pokud máte zapnutého AI asistenta)* a cestou k autu řeknete:  
   *„Vyšetření klisny Bety, mírná kolika, teplota 38,1, podáno 10 ml Buscopanu do žíly, šarže 25B14, kontrola za 24 hodin, výjezdné pásmo 2.“*  
   *(Pokud AI asistenta nechcete, jednoduše vyklikáte 3 položky z rychlých předvoleb.)*
4. Systém uloží nahrávku i záznam v mobilu, z „Auta“ si poznamená spotřebovaných 10 ml léku a spočítá ochrannou lhůtu.
5. Majitel chce platit převodem na fakturu – zaškrtnete *„Vystavit fakturu“*. Odjíždíte.

### Výjezd č. 2 – Rodinný dům (pes + 2 kočky, signál je)
1. Cestou ze stáje naskočil signál – systém na pozadí potichu sesynchronizoval předchozí výjezd, přepsal hlasovku na přehledný text a připravil fakturu ke kontrole.
2. U domu naočkujete psa a kočky. Vyberete šarži vakcíny ze seznamu v autě – systém **automaticky založí do kalendáře termín přeočkování za 1 rok** a za 11,5 měsíce majiteli sám připomene, že se blíží termín.
3. Majitel platí hned na místě **QR kódem z mobilu** (nebo v hotovosti). Na obrazovce vašeho mobilu se zobrazí platební QR kód, majitel pípne telefonem, zaplaceno. Systém sám odešle záznam do EET 2.0 a majiteli ihned přijde e-mailem (i do Klientského portálu) přehledná zpráva z ošetření a účtenka.

### Odpoledne – Rychlé vyřízení zásilky a laborky
1. Mezi výjezdy vidíte notifikaci: stálý klient si přes Klientský portál požádal o další balení antiparazitních tablet pro psy.
2. Doma na počítači požadavek jedním kliknutím schválíte, vyberete šarži ze skladu, systém vygeneruje štítek pro Zásilkovnu a odešle klientovi fakturu s QR kódem.
3. Přišel e-mail z laboratoře Laboklin s výsledky krve – přetáhnete PDF k pacientovi, připíšete dvě věty doporučení a kliknete na *„Poslat majiteli“*.

### Večer doma – Konec nočního papírování
1. Zkontrolujete 1–2 návrhy záznamů z dnešního diktování, jedním kliknutím potvrdíte a odešlete faktury.
2. Systém sám porovnal příchozí platby z vaší banky a označil zaplacené faktury zeleně.
3. Zavřete počítač za **10 minut** místo dvou hodin přepisování z bloku.

### Srovnání: Dnes s papírovým blokem vs. Zítra s Vet360

| Činnost | Dnes (papírový blok) | S Vet360 |
| :--- | :--- | :--- |
| **Zápis vyšetření a léků** | Ruční psaní do bloku, večer přepisování | Nadiktování v autě nebo pár kliků – hotovo na místě |
| **Účtenky a faktury** | Ruční počítání, riziko zapomenutých položek | Automaticky ze záznamu návštěvy (výjezd + výkon + materiál + léky) |
| **Šarže a expirace v autě** | Ruční kontrola krabiček, riziko prošlého léku | Kalendář expirací hlídá za vás, prošlou šarži systém nedovolí vydat |
| **Ochranné lhůty** | Ruční počítání v kalendáři, riziko chyby | Automatický výpočet vč. off-label kaskády + zápis do kalendáře farmáře |
| **Plánování výjezdů** | Telefonáty a hledání na mapě ručně | Trasa dne na mapě + automatické doby přejezdu + „kdo je po cestě“ |
| **Připomínky očkování** | Často se nestíhá, klienti zapomínají | Automatické SMS/e-maily → vracející se klienti a stabilnější příjem |
| **Podklady pro účetní a kontroly** | Krabice papírů a dohledávání | Jeden klik = export pro účetní nebo kompletní 5letá léková kniha |

---

## 7. Přehled všech modulů systému (stavební kostky)

Pro úplnost shrnutí toho, co všechno systém umí – a připomínka, že každý modul `M01` až `M13` je **samostatně zapnutelný a na ostatních nezávislý**:

- **JÁDRO (`CORE`):** Přihlášení (včetně volitelného dvoufázového ověření 2FA a **vzdáleného odhlášení ztraceného telefonu/tabletu**), klienti (fyzické osoby, firmy s načtením z ARES, farmy s číslem hospodářství, obce/stanice), katalog zvířat (včetně vědecké taxonomie ITIS) s QR kódy, ceník (odděleně výjezd, výkony, materiál, léčiva), kalendářová osa, správa lokací (auto / budoucí ordinace), 5letá auditní stopa, **šifrovaný offline provoz** v terénu, **plný export celé praxe na jeden klik** (*„Vaše data jsou vždy vaše“*), přepínač modulů.
- **M01 – Klinická dokumentace a návštěvy:** Zápis anamnézy, nálezu, diagnózy, terapie, **klinická upozornění podle závažnosti** (*Vysoká / Střední / Nízká* – alergie, rizikové léky, chronické stavy či agresivita přímo v hlavičce karty), **seskupování návštěv do dlouhodobých „Případů“** (u chronických nemocí či úrazů vidíte celou historii jedné diagnózy pohromadě bez míchání s běžným očkováním), podaných léků/injekcí se strukturovaným rozpisem dávkování (dávka, frekvence, délka podávání, poznámka, doporučené datum příští kontroly), **automatické upozornění na zmeškanou kontrolu po medikaci** a **fronta následných kontrol** na hlavní obrazovce, **plynulé uzavření návštěvy na jeden tok** (*zápis → termín kontroly → vyúčtování/platba*, aby se nic nezapomnělo naúčtovat), jasné stavy návštěvy (naplánováno / dokončeno / zrušeno / **marný výjezd – klient nebyl na místě**, s možností vyúčtovat výjezdné či storno), **samostatná galerie fotek pacienta** (porovnání hojení rány v čase) a **přehled prodělaných operací a narkóz**, očkovací kalendář, přehledná tisková/elektronická klientská zpráva, **knihovna šablon rad a pooperačních návodů** (přiložitelné jedním klikem ke zprávě – **editovatelné jak na úrovni celé platformy jako výchozí vzory, tak individuálně na úrovni každého veterináře**), soukromé poznámky lékařky.
- **M02 – Kalendáře, rezervace a optimalizace tras výjezdů:** Propojené vrstvy kalendářů, **nastavení pracovní doby a blokací nedostupnosti** (dovolená, školení, svátky), **schvalovací proces žádostí o výjezd s označením naléhavosti / priority** (*Akutní / Dnes / Běžné plánování*, aby naléhavé případy okamžitě svítily nad běžným očkováním; lékařka žádost jedním kliknutím potvrdí nebo navrhne jiný čas a klientovi odejde automatické upozornění), plánování na mapě, optimalizace pořadí zastávek, **bezplatný výpočet dojezdových časů a kilometrů přes OSRM** (bez nutnosti platit za mapová API; s orientační offline zálohou podle GPS souřadnic), dělení výjezdného mezi více majitelů v jedné stáji, kniha jízd.
- **M03 – Sklad léčiv, šarže, expirace a mobilní sklad (Auto):** **Přímé napojení na oficiální český registr veterinárních léčiv ÚSKVBL** (více než 2 200 registrovaných přípravků a 12 700 balení – žádné ruční přepisování názvů, registračních čísel, účinných látek, ATCvet kódů ani SPC; **automatické rozpoznání off-label podání** podle oficiálních cílových druhů zvířat a **hlídání zrušených registrací** z Věstníku ÚSKVBL) doplněné o volitelné napojení na **evropskou databázi veterinárních léčiv EMA UPD** (pro centrálně registrované evropské přípravky), rychlý příjem na sklad (ručně z registru, nebo při zapnutém modulu M11 automaticky vyfocením krabičky či dodacího listu), hlavní sklad + kufr auta (později další auta/ordinace), převodky, hlídání expirací i otevřených lahviček, **chytré plánování doobjednávek** (nejen podle pevného minima kusů, ale i podle reálného tempa spotřeby za poslední týdny), ochranné lhůty, léková kniha.
- **M04 – Účtenky, faktury, EET 2.0 a bankovní párování:** Rychlá účtenka, faktura, QR platby, automatické EET 2.0 (s offline frontou), párování došlých plateb z banky, export pro účetní programy (Pohoda, Money S3, Abra Flexi, iDoklad, Fakturoid).
- **M05 – Zásilkový výdej léčiv:** Objednávky zásilek, **automatická kontrola režimu výdeje podle oficiálního číselníku balení ÚSKVBL** (co je na předpis vs. volně prodejné/vyhrazené pro zásilkový výdej), kontrola teploty, přiřazení šarže, štítky dopravců (Zásilkovna, PPL, Česká pošta), evidence doručení.
- **M06 – Komunikace s klienty a automatické připomínky:** SMS / e-mail šablony (připomínka očkování, odčervení, kontroly, „Jedu za vámi“, konec ochranné lhůty), **zprávy a dotazy s majitelem svázané přímo s konkrétní návštěvou nebo případem** (aby se nemíchala komunikace k více zvířatům jednoho klienta dohromady).
- **M07 – Klientský portál pro majitele zvířat:** Samostatná webová zóna pro majitele – digitální očkovací průkaz, zprávy z návštěv, **knihovna rad a návodů od lékařky**, kalendář termínů a ochranných lhůt, faktury s QR platbou, možnost **sám předvyplnit kartu nového zvířete před prvním výjezdem** (lékařka údaje na místě jen zkontroluje a potvrdí), formulář pro **odeslání žádosti o výjezd** (respektuje nastavenou dostupnost a dovolené; termín je závazný až po schválení lékařkou) nebo žádost o opakovanou zásilku.
- **M08 – Laboratorní integrace:** Vytváření žádanek, vkládání a přehledné zobrazení výsledků z laboratoří (Laboklin, IDEXX, SVÚ apod.) přímo u zvířete.
- **M09 – Registry zvířat ČR:** Podpora evidence pro CEP (psi), ÚEHz (hospodářská zvířata), CITES a hlášení KVS (konektory tam, kde existují, a hotové přehledy/exporty tam, kde se zadává ručně do portálu).
- **M10 – Hospitalizace a lůžková péče** *(vypnuto, dokud nevznikne ordinace)*: **Vizuální mapa hospitalizačních boxů/klecí a vizity**, hodinový plán medikace, infuzí, krmení a vitálních funkcí.
- **M11 – AI asistent (plně vypínatelný modul):**
  - *Diktování v terénu (i offline)* → automatický přepis na text po připojení.
  - *Chytrý návrh záznamu a účtenky* → vždy jen jako návrh, který lékařka schválí (včetně auditní stopy schválených AI návrhů).
  - ***AI příjem léků a materiálu na sklad (vyfocením krabičky nebo dodacího listu)*** → přijde-li zásilka od distributora, lékařka krabičku jednoduše **vyfotí mobilem** (případně naskenuje 2D/čárový kód) nebo **vyfotí/nahraje celý dodací list či fakturu**; AI automaticky rozpozná přípravek, spáruje ho s oficiálním českým registrem ÚSKVBL a vytěží **číslo šarže, datum expirace, množství i nákupní cenu**. Lékařka jen jedním pohledem zkontroluje návrh a kliknutím naskladní zboží do *Hlavního skladu* či rovnou do *Auta* (čímž se ihned nastaví i hlídání v *Kalendáři skladu a expirací*).
  - ***AI import cizích zpráv z jiných klinik*** → přetažením PDF, Wordu (`.docx`) nebo fotky zprávy z jiného pracoviště AI vytěží anamnézu, alergie a chronická onemocnění a přehledně je zařadí do časové osy pacienta (s povinnou kontrolou lékařky).
  - *Klientský souhrn (překlad pro majitele)* → převod odborného zápisu do srozumitelného textu a pokynů bez latinských výrazů.
  - *Klinická doporučení pro veterináře* → oddělený odborný pohled: podpůrné podněty k diferenciálním diagnózám, upozornění na druhovou citlivost léků či dávkování, doporučená doba pozorování a **odkazy na skutečné ověřené odborné zdroje** (s možností přímého napojení na vědecké databáze typu Europe PMC / OpenAlex, aby AI nevymýšlelo neexistující citace).
- **M12 – Ekonomika a přehledy praxe:** Tržby, neuhrazené faktury, rentabilita výjezdů (výdělek na km a hodinu), spotřeba léčiv, přehledy podle druhů zvířat.
- **M13 – Tým, zaměstnanci, směny a zastupování** *(vypnuto, dokud pracujete sama)*:
  - Profily kolegů (další veterináři, sestřičky, asistenti, účetní) s přesným nastavením, kdo co smí vidět a dělat.
  - Každý kolega může mít **vlastní výjezdové auto (vlastní mobilní sklad)** a **vlastní kalendář**.
  - Plánování směn, pohotovostí, dovolených a snadné předávání rozjetých výjezdů mezi kolegy.
  - Přehled provedených výkonů a výjezdů za každého pracovníka jako podklad pro mzdy/odměny.

---

## 8. Čtyři samostatné aplikace a vzhled (styl Stripe)

### 8.1 Proč nestačí „jeden web zmenšený na mobil“
Práce v terénu jednou rukou u koně je úplně jiná než večerní kontrola skladu na velkém monitoru. Proto systém nabídne **4 samostatné webové aplikace** (každá si půjde uložit přímo na plochu mobilu/tabletu jako běžná aplikace, bez nutnosti instalace z App Store / Google Play):

1. **Aplikace pro Mobil (Terén):** Velká tlačítka pro ovládání palcem (i v chladu/rukavicích), vysoký kontrast čitelný na ostrém slunci. Okamžitý přístup k dnešní trase, navigaci, QR čtečce, diktování, lékům v autě a rychlé účtence.
2. **Aplikace pro Tablet (Vyšetření a stáj):** Dvousloupcový pohled (vlevo seznam zvířat, vpravo celá zdravotní karta). Ideální pro podrobný zápis, prohlížení fotek a výsledků z laboratoře a pro **podpis klienta prstem na obrazovce** (souhlasy se zákrokem, off-label léčbou apod.).
3. **Aplikace pro Počítač / Desktop (Řídicí centrum):** Přehledné tabulky, kompletní kalendáře všech vrstev, správa ceníku, příjem zboží na sklad, vyřizování zásilek, párování banky, exporty pro účetní a tisk QR karet.
4. **Klientský portál (Pro majitele):** Jednoduché a přívětivé webové prostředí určené čistě pro majitele zvířat.

### 8.2 Vzhled systému – čistota a přesnost ve stylu Stripe
- **Žádný laciný „AI vzhled“:** Žádné divoké fialové přechody, zbytečné efekty ani rozptylující obrázky.
- **Vzor Stripe:** Světlé, vzdušné, dokonale přehledné a profesionální rozhraní, kde na první pohled víte, kam kliknout. Čísla (ceny, dávky, šarže, data) pod sebou přesně lícují, texty dodržují čistou češtinu.
- **Barvy mají vždy jasný význam:**
  - **Červená** = pozor (prošlý lék, alergie zvířete, neuhrazená faktura po splatnosti).
  - **Oranžová** = hlídat (blíží se expirace, běží ochranná lhůta, záznamy čekají na signál).
  - **Zelená** = v pořádku (zaplaceno, platné očkování, vše odesláno).

---

## 9. Kde systém poběží: Dvě varianty k rozhodnutí

Pro provoz systému (kde budou bezpečně uložena vaše data a odkud se aplikace načítá) zvažujeme dvě velmi odlišné cesty:

### Varianta A (Doporučená pro maximální svobodu): Klasický český webhosting (např. Webglobe) s vlastní databází MySQL
*Přirovnání: Jako mít vlastní kancelář s vlastním archivem v Česku – kdykoliv si ji můžete zabalit a přestěhovat k jinému poskytovateli.*
- **Jak funguje:** Systém běží na běžném, prověřeném českém webhostingu (např. Webglobe) s klasickou databází MySQL/MariaDB. Pokud budete mít zapnutý modul AI asistenta, ten se bezpečně připojí k AI službě jen v okamžiku přepisu diktátu.
- **Výhody pro vás:**
  - **100 % nezávislost a přenositelnost:** Všechna data i celý systém jsou jen vaše. Kdykoliv je můžete přenést na jiný hosting nebo vlastní server.
  - **Data leží fyzicky v České republice** (ideální z pohledu GDPR a klidu při kontrolách).
  - **Velmi nízké a předvídatelné náklady** (řádově stokoruny měsíčně/ročně, žádné nečekané účty podle počtu kliknutí).
  - Klasická tabulková databáze (MySQL) je dlouhodobě nejspolehlivější řešení pro sklady, šarže, fakturaci a účetnictví.
  - **Bohatý český ekosystém:** Pro tuto variantu existují prověřené české open-source konektory (nový **ARES 2** pro automatické načítání IČO, **ÚSKVBL** i evropské **EMA UPD** pro léčiva a vzory pro českou fakturaci, DPH a QR platby), což zrychluje a zlevňuje vývoj.
- **Na co myslet:** Hosting nemá vlastní AI ani automatický cloudový servis na pozadí – tyhle části se napojují jako samostatné doplňky (což ale přesně odpovídá naší modulární stavebnici).

### Varianta B: Cloudové řešení od Googlu (Google Firebase / Google Cloud)
*Přirovnání: Jako pronájem v moderním servisovaném hotelu od Googlu – o budovu se nestaráte, ale jste vázáni na jejich pravidla a prostory.*
- **Jak funguje:** Celý systém i databáze běží přímo na serverech Googlu (v evropském datacentru) s přímým napojením na Google AI (Gemini).
- **Výhody pro vás:**
  - Nulová starost o server, automatické rozšiřování výkonu, velmi snadné napojení na Google AI.
- **Nevýhody pro vás:**
  - **Vázanost na jednoho dodavatele:** Systém nejde jen tak zkopírovat a přenést na běžný český hosting – je napsaný speciálně pro Google.
  - Složitější a nákladnější tvorba některých účetních a skladových přehledů oproti klasické databázi.
  - Cena se odvíjí od objemu operací (u jedné veterinářky je nízká, ale při růstu se hůře předvídá).

### Přehledné srovnání

| Co je pro vás důležité | Varianta A (Český webhosting – např. Webglobe + MySQL) ⭐ | Varianta B (Google Cloud / Firebase) |
| :--- | :---: | :---: |
| **Možnost systém kdykoliv přenést jinam** | **Ano, 100 %** | Obtížné (vázáno na Google) |
| **Data fyzicky v ČR** | **Ano** | EU (servery Googlu) |
| **Spolehlivost pro sklad, šarže a fakturaci** | **Vynikající** | Dobrá (složitější na reporty) |
| **Předvídatelná nízká cena pro 1 praxi** | **Ano (fixní paušál)** | Podle spotřeby |
| **Podpora offline režimu v terénu** | **Ano** | **Ano** |
| **Podpora vypínatelného AI asistenta** | **Ano (externí modul)** | **Ano (přímo od Googlu)** |

### 9.1 Zálohování, ochrana dat a krizová nezávislost (Vet360 LITE)
Aby vaše praxe nikdy nepřišla o data ani o možnost pracovat – ať se stane cokoliv (výpadek hostingu, ztráta telefonu nebo rozhodnutí přejít jinam) – počítá systém se **zálohováním na dvou úrovních**:

1. **Automatické zálohy provozu (pravidlo 3-2-1):**
   - Každý den probíhá automatická záloha celé databáze i všech příloh (fotky, PDF faktury, zprávy, laboratorní výsledky).
   - Šifrovaná kopie se vždy ukládá i **mimo hlavní hosting** na druhé nezávislé evropské úložiště (nikdy neleží vše jen na jednom disku).
   - Zálohy se uchovávají v historii (30 dní denně, 12 měsíců měsíčně + roční archivy pro splnění 5leté zákonné archivace) a pravidelně se ověřuje, že z nich lze systém skutečně obnovit.

2. **Vaše vlastní záloha a 100% nezávislost praxe (3 stupně jistoty):**
   - Kdykoliv si můžete jedním kliknutím stáhnout **kompletní zálohovací ZIP balíček své praxe** (případně se automaticky připravuje 1× měsíčně), který obsahuje:
     - **Okamžitý nouzový prohlížeč (`prohlizec.html`):** Samostatný soubor uvnitř balíčku, který otevřete dvojklikem na svém počítači **bez internetu a bez serveru** – do 10 vteřin si v něm vyhledáte karty všech klientů, zvířat, historii léčby i aktivní ochranné lhůty.
     - **Otevřená data pro odchod jinam:** Všechny tabulky v otevřených formátech (CSV/Excel, JSON, SQL) a všechny fotky a PDF přehledně roztříděné do složek podle klienta a zvířete.
     - **Krizová verze „Vet360 LITE“:** Kdyby z jakéhokoliv důvodu přestala fungovat centrální platforma, existuje zjednodušený samostatný balíček **Vet360 LITE** (základní Jádro + Návštěvy + Sklad + Fakturace), který nahrajete spolu se svou zálohou na jakýkoliv běžný český PHP hosting (nebo vlastní počítač) a můžete dál samostatně ordinovat.
   - *(Během běžného dne v terénu vás navíc při krátkém výpadku serveru chrání **offline režim v mobilu/tabletu**, takže v klidu dokončíte všechny naplánované výjezdy.)*

---

## 10. Plán zavádění po krocích (aby systém pomáhal co nejdříve)

Systém nebudeme stavět dva roky „do šuplíku“. Nasadíme ho po smysluplných krocích:

1. **Krok 1 – Základ pro terén (nejrychlejší úleva od papírování):**  
   Jádro (klienti, katalog zvířat + QR karty, ceník, základní kalendář, offline režim) + **Návštěvy (M01)** + **Sklad & Auto (M03)** + **Účtenky, faktury a EET 2.0 (M04)**. Aplikace pro **Mobil** a **Počítač**.
2. **Krok 2 – Plánování tras, připomínky a AI pomocník:**  
   **Plné kalendáře a optimalizace tras výjezdů (M02)** + **SMS/E-mail připomínky (M06)** + **Vypínatelný AI asistent – diktování a doporučení (M11)** + aplikace pro **Tablet**.
3. **Krok 3 – Komfort pro klienty, zásilky a registry:**  
   **Klientský portál pro majitele (M07)** + **Zásilkový výdej léčiv (M05)** + **Registry CEP / ÚEHz / CITES (M09)** + automatické párování s bankou.
4. **Krok 4 – Růst praxe (tým, ordinace, laboratoře):**  
   **Tým a zaměstnanci (M13)** + **Laboratoře (M08)** + **Hospitalizace (M10)** + **Ekonomika praxe (M12)**.

---

## 11. Otázky pro paní veterinářku (k doladění před startem)

Prosíme o krátké odpovědi (klidně jednou větou ke každému bodu). Pomůže nám to ušít systém přesně na míru vaší praxi:

### Vaše praxe a zvířata
1. **Jaké druhy zvířat dnes tvoří většinu vašich výjezdů** (např. koně, psi/kočky, hospodářská, exoti) a u kterých potřebujete nejpodrobnější zdravotní kartu?
2. **Co vás dnes při papírování v terénu a večer doma zdržuje nebo štve úplně nejvíc?**
3. **Skupiny a stáda:** Ošetřujete často celá hejna/stáda/vrhy bez čipů a jmen, kde potřebujete zapsat jeden společný zákrok pro více kusů?
4. **Koně v nájemních stájích:** Stává se často, že fakturu platí majitel, ale na místě jednáte se stájníkem / jinou kontaktní osobou?

### Kalendář, výjezdy a ceník
5. **Jak účtujete výjezdné?** (Pevná částka, cena za kilometr, vzdálenostní pásma? A dělíte výjezdné mezi více majitelů, když jedete do jedné stáje?)
6. **Jaké kalendáře ze sekce 3 vám přijdou nejužitečnější** a chybí vám tam nějaký další (např. hlídání konkrétního termínu ve vaší praxi)?
7. **Tisk v autě vs. elektronicky:** Potřebujete tisknout účtenku nebo kartu zvířete přímo v terénu (malá přenosná tiskárna), nebo klientům stačí poslání na e-mail / SMS / do Klientského portálu?

### Léky, šarže a zásilkový výdej
8. **Otevřené lahvičky:** Potřebujete, aby vám kalendář skladu hlídal i spotřebu po prvním propíchnutí vícedávkových lahviček (např. 28 dní od otevření)?
9. **Zásilková činnost:** Co přesně plánujete klientům posílat na adresu (antiparazitika, doplňky, pravidelná chronická medikace) a jakého dopravce preferujete (Zásilkovna, PPL, Česká pošta)?

### Finance, účetnictví a budoucí tým
10. **Platby a DPH:** Jste (nebo plánujete být) plátce DPH? Jaké způsoby placení v terénu chcete nabízet (hotovost, platební terminál, QR platba na mobilu, faktura převodem)?
11. **Účetní a banka:** Jaký účetní program používá vaše účetní (Pohoda, Money S3, Abra Flexi, iDoklad, Fakturoid...) a u které banky máte podnikatelský účet?
12. **Laboratoře:** Které laboratoře používáte nejčastěji (Laboklin, IDEXX, SVÚ, jiná)?
13. **AI asistent:** Která funkce by vám pomohla nejvíc – hlasové diktování záznamu v autě, automatický návrh účtenky/faktury z diktátu, psaní srozumitelných zpráv pro klienty, nebo odborná doporučení?
14. **Hosting (sekce 9):** Přikláníte se spíše k **Variantě A** (vlastní český webhosting typu Webglobe – plná nezávislost a přenositelnost), nebo k **Variantě B** (Google Cloud)?
15. **Chybí v dokumentu cokoliv**, co v praxi řešíte a bez čeho se neobejdete?
