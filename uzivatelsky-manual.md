# Vetivo — Uživatelský manuál pro veterinární praxi

**Webová aplikace:** [https://vetivo.cz/](https://vetivo.cz/)  
**Verze dokumentu:** 1.0 (pro ostrý provoz)  
**Správce a podpora:** **Petr Homolka** · tel.: [+420 608 101 002](tel:+420608101002) · e-mail: [petr.homolka@gmail.com](mailto:petr.homolka@gmail.com)

---

## Obsah
1. [Rychlý start — prvních 10 minut ve Vetivu](#1-rychlý-start--prvních-10-minut-ve-vetivu)
2. [Přehled obrazovek a modulů](#2-přehled-obrazovek-a-modulů)
3. [Typizovaná každodenní workflow (krok za krokem)](#3-typizovaná-každodenní-workflow-krok-za-krokem)
4. [Nejčastější dotazy (FAQ)](#4-nejčastější-dotazy-faq)
5. [Řešení krizových situací](#5-řešení-krizových-situací)
6. [Kontakty a technická podpora](#6-kontakty-a-technická-podpora)

---

## 1. Rychlý start — prvních 10 minut ve Vetivu

### 1.1 Kde aplikaci otevřete
Vetivo běží v prohlížeči bez nutnosti cokoliv instalovat. Používá jeden společný účet a data se okamžitě synchronizují mezi všemi zařízeními:

| Zařízení | Adresa | K čemu slouží |
| :--- | :--- | :--- |
| **Počítač / notebook** | `https://vetivo.cz/` | Kompletní správa praxe, kartotéka, kalendář, trasy, sklad, fakturace, ÚSKVBL, nastavení |
| **Mobil v terénu** | `https://vetivo.cz/mobile/` | Rychlý zápis výjezdu, diktování hlasem, focení faktur a dodacích listů, sklad v autě |
| **Tablet v ordinaci** | `https://vetivo.cz/tablet/` | Přehledná ordinace na dotyk, rychlé zobrazení pacienta a fotodokumentace |
| **Portál pro majitele** | `https://vetivo.cz/portal/` | Samostatný bezpečný přístup pro klienty (přehled zvířat, zpráv a dokladů) |

> **Tip pro mobil (ikona na ploše):** Otevřete `https://vetivo.cz/mobile/` v telefonu:
> - **iPhone (Safari):** klepněte na ikonu **Sdílet** (čtvereček se šipkou nahoru) → **Přidat na plochu**.
> - **Android (Chrome):** klepněte na menu **⋮** vpravo nahoře → **Přidat na plochu / Nainstalovat aplikaci**.

### 1.2 První přihlášení a nastavení ordinace
1. Otevřete `https://vetivo.cz/` a přihlaste se svým e-mailem a heslem.
2. V levém menu klikněte na **Nastavení** (ozubené kolečko dole) a projděte 4 základní sekce:
   - **Můj profil:** Zkontrolujte své jméno (Vetivo vás pak na Přehledu osloví v 5. pádě, např. *„Dobrý den, Lado“*), e-mail a údaje praxe (název, IČO, DIČ, sídlo, telefon).
   - **Provozovny a pracoviště:** Upravte nebo přidejte svá pracoviště (*Kamenná ordinace*, *Mobilní ordinace* nebo vlastní typ).
   - **Fakturace, banky a DPH:** Zadejte **IBAN** (slouží pro automatické QR platby SPAYD na fakturách), výchozí splatnost (např. 14 dní) a v záložce **Sazby DPH** nastavte, zda je praxe plátcem DPH.
   - **Vzhled a předvolby:** Můžete si kdykoli změnit hlavní barvu aplikace, velikost písma (`− / + %`) i vysoký kontrast pro práci venku na slunci.

### 1.3 Volitelné zapnutí AI asistenta (vlastní bezplatný Google Gemini klíč)
Vetivo má vestavěného AI asistenta pro **čtení vyfocených faktur a dodacích listů**, **strukturování nadiktovaných SOAP zpráv** a **klinického poradce nad registrem ÚSKVBL**. Aby měla každá ordinace plnou kontrolu nad svými daty i náklady, připojuje si vlastní klíč Google AI Studio (bezplatný tarif Gemini 2.5 Flash běžné praxi plně stačí):
1. Otevřete [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey) a přihlaste se svým Google účtem.
2. Klikněte na **Create API key** a vygenerovaný klíč zkopírujte.
3. Ve Vetivu otevřete **Nastavení → AI asistent**, vložte klíč do pole **Vlastní Google Gemini API klíč (BYOK)** a klikněte na **Uložit klíč** → **Otestovat připojení**.
4. Nahoře zapněte přepínač **Zapnout AI asistenta**. Klíč je bezpečně uložen na serveru a v prohlížeči se už nikdy nezobrazí celý.

---

## 2. Přehled obrazovek a modulů

- **Přehled:** Denní rozcestník — hlídání dnešních událostí, expirací šarží a ochranných lhůt, rychlé odkazy přímo na *Dnešní kalendář*, *hlídání lhůt* a *rychlé akce*.
- **Klienti a farmy:** Kartotéka majitelů, stájí, farem (čísla hospodářství ÚEHz), obcí i záchranných stanic. Podporuje automatické doplnění firmy z **ARES 2** podle IČO i hromadný **Import CSV**.
- **Pacienti:** Evidence rozdělená do **5 kategorií** (*Společenská*, *Koně*, *Hospodářská*, *Exotická*, *Volně žijící*). Každý pacient má vlastní unikátní UID, **QR kartu**, taxonomii druhu/plemene, fotogalerii, klinická upozornění a hlídání ochranných lhůt.
- **Návštěvy:** Klinická dokumentace v přehledné struktuře **SOAP** (Subjektivní / Objektivní / Hodnocení / Plán), diktování hlasem přes ikonu mikrofonu, rychlé šablony příkazem `/`, předpis léčiv a automatické hlídání kontrol.
- **Kalendář:** Celoobrazovkový kalendář ve stylu Google Kalendáře s barevnými vrstvami (výjezdy, ordinace, soukromé, lhůty, hlídání) a exportem/synchronizací přes ICS.
- **Plánování tras:** Celoobrazovková mapa pro výjezdovou praxi. Levý panel sestaví trasu dne, vyhledá libovolnou českou adresu, optimalizuje pořadí zastávek a jedním kliknutím předá celou trasu do **Google Maps** k navigaci.
- **Sklad:** Hlavní sklad + sklad v **Autě**, evidence šarží, expirací, ochranných lhůt, léková kniha a **rychlé naskladnění vyfocením faktury / dodacího listu**.
- **Ceníky:** Vlastní ceník výkonů, léčiv a materiálu s přímým napojením na registr ÚSKVBL, cenotvorbou (pevná cena nebo přirážka k nákupu v %) a historií cen k datu.
- **Seznamy (ÚSKVBL):** Kompletní český registr veterinárních léčiv rozdělený do přehledných záložek: **Léčiva**, **Látky**, **Indikace**, **Kontraindikace**, **Druhy zvířat** + plnotextové **SPC příbalové letáky** a AI poradce.
- **Pokladna a fakturace:** Účtenky, faktury, přímé natažení položek z návštěvy, řádkové i celkové slevy, **SPAYD QR platba**, odeslání dokladu e-mailem klientovi a účetní exporty (**ISDOC 6.0.2**, **Pohoda XML**, **CSV**).

---

## 3. Typizovaná každodenní workflow (krok za krokem)

### Workflow 1: Nový klient a pacient (např. při telefonické objednávce)
1. V levém menu klikněte na **Klienti a farmy → + Nový klient**.
2. Pokud jde o firmu, stáj nebo farmu, zadejte **IČO** a klikněte na **Načíst z ARES 2** — název, DIČ i adresa se vyplní automaticky.
3. Vyplňte telefon a e-mail (e-mail se později předvyplní při posílání faktur a zpráv) a klikněte na **Uložit**.
4. Otevřete kartu klienta a klikněte na **+ Přidat pacienta** (nebo v sekci **Pacienti → + Nový pacient**; klienta lze založit i přímo z formuláře nového pacienta).
5. Vyberte kategorii zvířete (např. *Společenská* / *Koně* / *Hospodářská*), druh z našeptávače, plemeno, pohlaví, případně čip nebo číslo pasu.
6. Po uložení má pacient automaticky vygenerovanou **QR kartu**, kterou můžete vytisknout na stájový box nebo očkovací průkaz.

### Workflow 2: Výjezdová návštěva v terénu (kone / skot / malá zvířata doma)
1. **Ráno před výjezdem (Plánování tras):** Otevřete **Plánování tras**. Z kalendáře se automaticky načtou dnešní výjezdy. Pokud potřebujete přidat neplánovanou zastávku (např. nákup, lékárna, nový klient), vyhledejte adresu v levém panelu nebo klikněte **pravým tlačítkem přímo do mapy**.
2. Klikněte na **Optimalizovat trasu** a následně **Otevřít v Google Maps** — navigace v telefonu převezme všechny zastávky ve správném pořadí.
3. **Na místě u pacienta (`https://vetivo.cz/mobile/`):** Otevřete návštěvu (nebo klikněte **+ Nová návštěva**), vyberte pacienta a pomocí **ikony mikrofonu** v textovém poli nadiktujte nález a terapii.
4. Přidejte podaná/vydaná léčiva. U potravinových zvířat (skot, ovce, kozy, prasata, koně s nevyloučeným masem) Vetivo automaticky hlídá **ochranné lhůty masa/mléka/vajec** (včetně minimálních lhůt kaskády EU 2019/6 při off-label podání).
5. Vyfoťte případný nález (rána, kopyto, RTG obrazovka) přímo do **Fotogalerie pacienta**.
6. **Vyúčtování na místě:** Přejděte do **Pokladna a fakturace → Vystavit doklad**, vyberte klienta a jedním kliknutím natáhněte položky z právě zapsané návštěvy. Klient naskenuje **QR kód (SPAYD)** ze displeje nebo mu doklad jedním kliknutím odešlete na e-mail (**Odeslat e-mailem**).

### Workflow 3: Rychlé naskladnění z fotky faktury nebo dodacího listu (bez velkého skladu)
Ideální postup, když léčiva objednáváte až podle potřeby a chcete je hned vydat nebo prodat bez ručního opisování:
1. Otevřete **Sklad** (nebo **Ceníky**, případně záložku **Sklad** v mobilní aplikaci) a klikněte na **Vyfotit fakturu / dodací list**.
2. Na mobilu klepněte na **Vyfotit** (otevře se přímo fotoaparát) nebo na počítači přetáhněte PDF/fotku dokladu do rámečku.
3. AI přečte dodavatele, číslo dokladu, jednotlivé položky, množství, šarže, expirace a nákupní ceny a automaticky je spáruje s vaším **Ceníkem** a registrem **ÚSKVBL**.
4. **Ochrana marže při změně nákupní ceny:** Pokud dodavatel lék *zdražil*, prodejní cena se přepočítá nahoru. Pokud ho *zlevnil*, ale na skladě máte ještě starší dráž nakoupené kusy, výchozí režim **Chránit marži** zabrání prodeji se ztrátou (případně si můžete zvolit *Vážený průměr*, *Vždy přepsat* nebo *Ceny neměnit*).
5. Pokud lék rovnou předáváte konkrétnímu majiteli, můžete dole zaškrtnout **Rovnou vydat / prodat klientovi** a vybrat klienta.
6. Klikněte na **Naskladnit a aktualizovat ceny** — sklad, šarže i ceník se aktualizují najednou.

### Workflow 4: Klinické vyšetření v ordinaci → faktura e-mailem
1. V sekci **Návštěvy** klikněte na **+ Nová návštěva**, vyberte pacienta a zapište SOAP (můžete použít `/` pro rychlé vložení šablony vyšetření).
2. V záložce **Pokladna a fakturace** klikněte na **Vystavit doklad**, zvolte typ dokladu (*Pokladní účtenka* nebo *Faktura*) a vyberte klienta.
3. V modrém boxu **Převzít položky z návštěvy** vyberte dnešní návštěvu — výkony a léčiva se přenesou do položek dokladu.
4. Podle potřeby přidejte řádkovou nebo celkovou slevu (`%` nebo `Kč`), zkontrolujte rekapitulaci DPH a klikněte na **Vystavit**.
5. Klikněte na vystavený doklad v tabulce, zkontrolujte předvyplněný e-mail klienta a stiskněte **Odeslat e-mailem**.

### Workflow 5: Rychlá orientace v registru léčiv (Seznamy ÚSKVBL)
1. V levém menu otevřete **Seznamy**.
2. Přepínejte mezi záložkami **Léčiva**, **Látky**, **Indikace**, **Kontraindikace** a **Druhy zvířat**.
3. Kliknutím na konkrétní přípravek otevřete jeho kartu: nahoře ihned vidíte, **na co se přípravek používá** (s proklikem na *Podobné přípravky*), klikatelné **léčivé látky**, cílové druhy a dole kompletní strukturovaný **Příbalový leták (SPC)** s vyhledáváním uvnitř textu.
4. Pokud máte aktivního AI asistenta, můžete v horním panelu položit i přirozený klinický dotaz (např. kombinace druhu zvířete a diagnózy) a získat návrh registrovaných přípravků s odkazem přímo na jejich SPC.

### Workflow 6: Měsíční podklady pro účetní a záloha dat
1. **Podklady pro účetní:** V **Pokladna a fakturace** použijte tlačítka pro stažení **CSV**, **Pohoda XML** nebo u konkrétní faktury **Stáhnout ISDOC 6.0.2** (elektronický fakturační formát akceptovaný všemi českými účetními programy).
2. **Záloha celé praxe:** Jednou za měsíc otevřete **Nastavení → Zabezpečení a zálohy** a klikněte na **Stáhnout zálohu (JSON)** nebo **Offline prohlížeč (HTML)** — soubor si uložte např. na externí disk nebo Google Disk.

---

## 4. Nejčastější dotazy (FAQ)

**1. Mohu pracovat z více zařízení najednou (počítač v ordinaci + mobil v autě)?**  
Ano. Všechna data jsou uložena v zabezpečené cloudové databázi na `vetivo.cz` a jsou ihned dostupná na všech zařízeních.

**2. Co když v nějakém výběrovém poli chybí hodnota (např. typ pracoviště, jednotka, důvod slevy)?**  
Číselníky ve Vetivu nejsou uzavřené — u většiny výběrových polí najdete na konci seznamu možnost **+ Přidat**, kde si jednorázově nebo trvale dopíšete vlastní hodnotu.

**3. Jak změním sazbu DPH nebo přejdu z neplátce na plátce DPH?**  
Otevřete **Nastavení → Fakturace, banky a DPH → Sazby DPH**. Přepínačem zvolíte, zda je praxe plátcem DPH. Pokud stát změní sazbu k určitému datu, přidáte nový záznam s datem **Platnost od** — od tohoto dne se nová sazba začne automaticky používat a stará zůstane v historii pro dřívější doklady.

**4. Musím platit za AI asistenta?**  
Ne. Vetivo samo za AI nic neúčtuje. Připojíte si vlastní klíč z Google AI Studio (model Gemini 2.5 Flash má štědrý bezplatný tarif). Pokud klíč nevložíte, AI funkce zůstanou bezpečně vypnuté a zbytek systému funguje zcela bez omezení.

**5. Jak funguje hlasové diktování?**  
V každém delším textovém poli je vpravo ikona **mikrofonu**. Po kliknutí mluvte česky — text se průběžně přepisuje a automaticky upravuje interpunkci. Nejlépe funguje v prohlížečích **Google Chrome**, **Microsoft Edge** a na moderních mobilech. Na Windows lze kdykoli použít i systémovou zkratku `Win + H`.

**6. Co znamená „Ochrana marže“ při naskladnění z fotky faktury?**  
Pokud máte na skladě 5 kusů léku nakoupeného dříve za 200 Kč a dnes přijde nová dodávka levněji za 150 Kč, snížení prodejní ceny by znamenalo prodej starších kusů se ztrátou. Výchozí volba **Chránit marži** ponechá vyšší cenu, dokud se starší zásoba nevydá, a na rozdíl vás přehledně upozorní.

**7. Mohu upravit texty GDPR souhlasů pro klienty?**  
Ano. V **Nastavení → Kartotéka a ordinace → GDPR souhlasy** můžete každý souhlas otevřít, upravit jeho plné znění, verzi, dobu uchování v letech i to, zda je povinný, nebo přidat nový.

**8. Správce systému nemusí být veterinář (a naopak) — jak fungují role?**  
V **Nastavení → Uživatelé a role** lze samostatně přidávat *Veterinární lékaře*, *Správce systému*, *Veterinární lékaře + správce*, *Sestry / asistenty* i *Účetní (pouze čtení)*. Účty na sebe nemusí mít žádnou vazbu.

**9. Jak mohu vypnout nebo zapnout jednotlivé moduly v menu?**  
V **Nastavení → Moduly systému** si zapnete jen moduly, které praxe opravdu používá (např. *Hospitalizace*, *Zásilkový výdej*, *AI asistent*). Nevyužívané moduly nezabírají místo v levém menu.

**10. Kde si mohu přizpůsobit velikost písma nebo barevné ladění aplikace?**  
V **Nastavení → Vzhled a předvolby**. Nastavení se projeví okamžitě a pamatuje si ho prohlížeč na daném zařízení (včetně mobilu a tabletu).

**11. Jsou data na `vetivo.cz` oddělená od jiných webů a zabezpečená?**  
Ano. Přenos je šifrován přes **HTTPS (TLS)**, hesla jsou jednosměrně hashována, API klíče a SMTP heslo se nevracejí do prohlížeče a databáze je přísně izolovaná pouze pro Vetivo.

---

## 5. Řešení krizových situací

### 5.1 Jsem v terénu / ve stáji bez mobilního signálu
- **Co dělat:** Nezavírejte rozpracovaný formulář a klidně uložte změny. Vetivo detekuje výpadek signálu, zobrazí v horní liště žlutý indikátor **Offline** a změny bezpečně uloží do místní fronty v telefonu.
- **Jakmile chytíte signál:** Fronta se automaticky odešle na server (případně klepněte na ikonu **Synchronizovat** v horní liště). Zkontrolujte, že svítí zelené **Online · vše synchronizováno**.

### 5.2 Zapomenuté heslo nebo zablokovaný přístup
- **Nejrychlejší cesta (samoobsluha):** Na přihlašovací stránce `https://vetivo.cz/` klikněte na **Zapomněli jste heslo?**, zadejte svůj e-mail a klikněte na **Odeslat odkaz pro obnovení hesla**. Do 1 minuty přijde e-mail z `info@vetivo.cz` s odkazem platným **30 minut** (zkontrolujte případně i složku *Spam / Hromadné*).
- **Pomoc správce:** Správce může komukoli okamžitě nastavit nové dočasné heslo v **Nastavení → Uživatelé a role → Nastavit heslo** (včetně generátoru silného hesla).
- **Když si nevíte rady:** Zavolejte nebo napište správci (kontakt níže).

### 5.3 Nechodí e-maily (faktury klientům nebo reset hesla)
1. Otevřete **Nastavení → E-mail, API a registry → SMTP a e-maily**.
2. Zkontrolujte, že svítí zelený štítek **SMTP aktivní (heslo uloženo)** a hostitel je `smtp.webglobe.cz`, port `465`, šifrování `SSL/TLS`.
3. V dolní kartě **Odeslat testovací e-mail** zadejte svou adresu a klikněte na **Odeslat testovací e-mail**.
4. Pokud systém vypíše červenou chybu, opište nebo vyfoťte přesné znění chyby a pošlete ho správci.

### 5.4 Nefunguje mikrofon (diktování) nebo fotoaparát na mobilu
1. Zkontrolujte, že v adresním řádku prohlížeče je **`https://vetivo.cz`** (se zámečkem — bez HTTPS prohlížeč mikrofon a kameru z bezpečnostních důvodů blokuje).
2. Klikněte na ikonu **zámečku / nastavení webu** vedle adresy a ověřte, že **Mikrofon** i **Fotoaparát** jsou nastaveny na **Povolit**.
3. Obnovte stránku (`F5` / potažení dolů na mobilu).
4. **Záložní řešení:** Na Windows stiskněte klávesy `Win + H` (vestavěné české diktování Windows), na mobilu použijte ikonu mikrofonu přímo na klávesnici telefonu.

### 5.5 AI asistent nefunguje nebo hlásí chybu klíče
1. Otevřete **Nastavení → AI asistent** a klikněte na **Otestovat připojení**.
2. Pokud test hlásí vyčerpanou kvótu (kód `429`), počkejte pár minut — bezplatný tarif Google AI Studio má minutový limit požadavků.
3. Pokud test hlásí neplatný klíč (`401`/`403`), vygenerujte nový klíč v [Google AI Studio](https://aistudio.google.com/apikey) a uložte ho v Nastavení.
4. **Vše ostatní ve Vetivu funguje dál i bez AI:** faktury, návštěvy i sklad lze kdykoli vyplnit standardně ručně.

### 5.6 Ztráta nebo krádež telefonu / notebooku
1. Okamžitě se přihlaste do `https://vetivo.cz/` z jiného zařízení.
2. Otevřete **Nastavení → Zabezpečení a zálohy** a klikněte na **Odhlásit všechna zařízení** — ztracené zařízení bude během vteřiny odpojeno.
3. V **Nastavení → Můj profil → Změna hesla** si pro jistotu nastavte nové heslo.

### 5.7 Stránka se po aktualizaci chová podivně nebo ukazuje starou verzi
- Na počítači stiskněte **`Ctrl + F5`** (Mac: `Cmd + Shift + R`) pro vynucené načtení nejnovější verze aplikace bez staré mezipaměti.
- Na mobilu zavřete kartu prohlížeče a znovu otevřete `https://vetivo.cz/mobile/`.

### 5.8 Chybné zadání na faktuře nebo ve skladu
- **Sklad:** Otevřete **Sklad**, najděte konkrétní šarži a použijte funkci **Odpis / korekce** s poznámkou (vše zůstane dohledatelné v auditním záznamu a lékové knize).
- **Faktura:** Pokud ještě nebyla odeslána klientovi, vystavte opravený doklad; pokud už odešla, konzultujte s účetní vystavení opravného daňového dokladu (dobropisu).

---

## 6. Kontakty a technická podpora

Potřebujete pomoci s nastavením, přidáním uživatele, obnovou přístupu nebo máte nápad na vylepšení Vetiva? Ozvěte se kdykoli:

**Petr Homolka**  
Telefon: **+420 608 101 002**  
E-mail: **petr.homolka@gmail.com**  
Web aplikace: **https://vetivo.cz/**
