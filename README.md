# KickBack — od WheresTheApp

Gauč režim pre Windows PC: konzolový launcher hier ovládaný gamepadom a ovládacie centrum namiesto Xbox Game Baru.

## Čo vie (v0.8)

- **Pocit ako na konzole:** focus ring, ktorý plynulo „pretečie“ medzi prvkami (pružinová fyzika s jemným prekmitom), jelly stlačenie, menu a panely, ktoré sa rozvinú priamo z dlaždice alebo karty, pružný indikátor sekcií a sklo so svetlom na hranách.
- **Farby ako na PS5:** celé pozadie, lišty a karty sa jemne prefarbia podľa artworku vybranej hry.
- **v0.8:** focus ring ako na PS5 (lesk obieha okraj), nové spustenie hry (dlaždica sa otvorí do artworku hry, potom prechod do čiernej), Spotify centrum s *Ďalej v poradí* a *Naposledy počúvané*, prepnutie hudby z mobilu na PC, obal albumu na domove aj v ovládacom centre, hľadanie hudby aj v ovládacom centre, skutočné názvy Xbox hier zo Štartu (namiesto skratiek ako „DSDC“), plynulý pohyb po dlaždiciach (veľké artworky sa jednorazovo zmenšia a čítajú sa vopred), čitateľnejšie Nastavenia a Knižnica.
- **Spotify centrum:** na domove stlač kartu Spotify (A). Veľký prehrávač s obalom albumu, posunom v skladbe, náhodne/opakovať, hlasitosťou Spotify, tvojimi playlistmi a **vyhľadávaním hudby** (skladby, interpreti, playlisty) cez klávesnicu na obrazovke. V pozadí beží animácia, ktorá reaguje na hudbu, a vypne sa hneď, ako centrum zavrieš alebo okno nie je vidieť.
- **Spustenie hry bez myši:** KickBack sleduje hru od kliknutia až po jej zatvorenie a sám rieši, čo sa deje medzi tým:
  - Hru pozná podľa priečinka, pri Xbox / Game Pass hrách podľa balíka (aj keď bežia z `C:\XboxGames`), podľa názvu exe a aj podľa procesov, ktoré hra sama spustí.
  - Obrazovka spustenia zmizne, až keď je hore skutočné okno hry, a hra dostane fokus, takže ovládač ide hneď do hry.
  - Malé okno hry (pred-launcher, úvod, EULA), ktoré nezmizne do 8 s, alebo nové okno Steamu, Xbox appky či EA (cloud konflikt, prihlásenie, aktualizácia), ktoré tam ostane: KickBack ustúpi, dá tomu oknu fokus a zapne myš na ovládači (A klikne). Keď sa hra ukáže, myš sa sama vypne.
  - Keď sa nič nespustí do 30 s: *Ukázať Steam/Xbox*, *Skúsiť znova*, *Čakať ďalej* alebo *Späť do menu* (B kedykoľvek). Keď hra beží, ale okno neukáže: *Ukázať okno hry*.
  - Po zatvorení hry sa KickBack vráti do popredia aj s fokusom a zapíše čas hrania (už aj pri Xbox hrách).
  - Každé spustenie si zapíše, čo videl, do `%APPDATA%\KickBack\launch-logs` (posledných 15), aby sa dalo zistiť, prečo niečo nevyšlo.
- **Steam na inom účte:** KickBack vie, na ktorom Steam účte je hra nainštalovaná, a pri spustení upozorní, ak si v Steame prihlásený na inom (vtedy sa hra často nespustí). Hra je v knižnici aj tak, len s upozornením.
- **Konzolový launcher:** intro pri štarte, živé pozadie s artworkom hry, dýchajúca žiara na vybranej hre, šetrič obrazovky s hodinami a notifikácie v rohu. Animácie sa zastavia, keď okno nie je vidieť, takže počas hrania nežerú GPU.
- **Knižnica:** Steam (s herným časom), Epic a Xbox / Game Pass. **LB/RB** prepínajú kategórie, **X** otvorí vyhľadávanie s klávesnicou na obrazovke, **≡** mení zoradenie a **Y** otvorí možnosti hry (obľúbená, priečinok hry, skryť).
- **Koniec hry sa rozpozná sám:** KickBack sleduje procesy z priečinka hry (Steam, Epic aj Xbox). Keď hru zavrieš, vráti sa a ukáže, koľko si hral. Pri Epic a Xbox hrách sa herný čas aj počíta.
- **Ovládacie centrum** namiesto Game Baru (predvolene *podržať* tlačidlo Xbox, alebo View + Menu, prípadne `Ctrl+Alt+O`). Ovládač v ňom ide cez natívny helper, takže funguje aj nad hrou. Obsahuje:
  - **Hudba:** Spotify skladba s obalom a posunom, play/pauza/ďalšia, hlasitosť Spotify, výber playlistov (po prepojení účtu) a animácia do hudby v pozadí panelu.
  - **Zvuk:** hlasitosť celého PC a každej appky zvlášť (hra, Spotify, Discord…), aj keď appka hrá cez iné zariadenie (Sonar, MixItUp, VoiceMeeter). **LT/RT** menia hlasitosť kdekoľvek v ovládacom centre.
  - **Mikrofón**, **Snímka obrazovky** (do Obrázky › KickBack), **Myš ovládačom**, **Ukončiť hru**.
  - **Klipy:** most do LookAtThis (uložiť klip, krátky klip, nahrávanie, značka).
  - **Napájanie:** uspať, reštartovať, vypnúť PC.
- **Klip kedykoľvek:** View + X uloží klip v LookAtThis, ako tlačidlo Create na PS5.
- **Vibrácie ovládača** pri spustení hry, otvorení ovládacieho centra a uložení klipu.
- Automatické **aktualizácie** z GitHub Releases.

## Spotify playlisty a vyhľadávanie

Ovládanie prehrávania a hlasitosti funguje bez prihlásenia. Na playlisty, vyhľadávanie, posun v skladbe, náhodne/opakovať a obal albumu treba Spotify Web API. Od februára 2026 to vyžaduje Spotify Premium a vlastnú „Development Mode“ appku:

1. Na [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) vytvor appku.
2. Ako Redirect URI zadaj `http://127.0.0.1:43821/callback` a zaškrtni **Web API**.
3. Client ID vlož do KickBack › Nastavenia › Spotify a stlač **Prepojiť Spotify**.

Prihlásenie ide cez PKCE, takže v appke nie je uložené žiadne heslo ani tajný kľúč.

## LookAtThis

KickBack si prečíta skratky z nastavení LookAtThis (`%APPDATA%\LookAtThis\settings.json`) a pošle ich. LookAtThis netreba nijako upravovať, stačí, aby bežal.

## Ovládanie

| Gamepad | Klávesnica | Čo robí |
|---|---|---|
| D-pad / ľavá páčka | šípky | pohyb |
| A | Enter | vybrať / hrať |
| B | Esc | späť |
| LT / RT | PageUp / PageDown | sekcie (Hry, Knižnica, Nastavenia) · v ovládacom centre hlasitosť |
| LB / RB | Q / E | kategórie v knižnici, inde sekcie |
| X | X alebo `/` | hľadať v knižnici · na domove hudba ⏯ |
| A na karte Spotify | Enter | Spotify centrum (LB/RB skladba, LT/RT hlasitosť, Y hľadať, X pauza, ←/→ na posuvníku skladby posun o 10 s) |
| Y | Y | možnosti hry |
| ≡ (Menu) | M | zoradenie v knižnici |
| podržať Xbox alebo View + Menu | Ctrl+Alt+O | ovládacie centrum |
| View + X | | uložiť klip (LookAtThis) |
| | Ctrl+Alt+K | otvoriť KickBack |

## Vývoj

Potrebuješ Node 22+ a Windows (helper sa kompiluje pomocou `csc.exe`, ktorý je súčasťou Windows).

```bash
npm install
npm run build:native   # skompiluje native/KickBackHelper.cs → native/bin/KickBackHelper.exe
npm start
npm test               # testy parserov knižnice
npm run dist           # inštalátor + portable .exe do dist/
```

UI sa dá pozerať aj v obyčajnom prehliadači s ukážkovými dátami: spusti statický server v koreni projektu a otvor `src/renderer/launcher/index.html` (alebo `overlay/index.html`).

GitHub Actions (`.github/workflows/build.yml`) pri každom pushi postaví `.exe` (Artifacts).

### Vydanie novej verzie (automatické aktualizácie)

Stačí zvýšiť `version` v `package.json` a pushnúť na `main`. CI zistí, že táto verzia ešte nemá Release, postaví inštalátor a vydá ho aj s `latest.yml`. Tag `v…` vytvorí samo. Push bez zmeny verzie iba postaví `.exe` (Artifacts).

Nainštalovaný KickBack kontroluje aktualizácie pri štarte a potom každé 4 hodiny. Novú verziu stiahne na pozadí a nainštaluje ju pri zatvorení, alebo hneď z *Nastavenia → Aktualizácie*. Aktualizovať sa vie iba nainštalovaná verzia (Setup), nie spustená z rozbaleného zipu.

## Ako je to postavené

- `main.js`: Electron, okná (launcher na celú obrazovku a priehľadný overlay), IPC, tray, skratky.
- `native/KickBackHelper.cs`: malý natívny proces (C# 5 / .NET Framework). Robí mixér appiek (Core Audio), mikrofón, XInput vrátane tlačidla Xbox, myš ovládačom, vibrácie, sledovanie procesov hry, Spotify cez okno appky a posielanie skratiek. S appkou sa rozpráva cez JSON riadky na stdin/stdout.
- `src/main/spotify.js`: Spotify Web API (PKCE), `src/main/lookatthis.js`: most do LookAtThis.
- `src/main/library/`: Steam (VDF parser), Epic (manifesty), Xbox (Appx + MicrosoftGame.config), SteamGridDB.
- `src/renderer/`: UI bez frameworku, iba HTML/CSS/JS moduly. Téma Čistá (Inter, oranžový akcent, sklo, spring pohyb).

## Známe obmedzenia

- Overlay sa nezobrazí nad hrou v **exkluzívnom** fullscreene. Väčšina moderných hier beží v borderless/„optimalizovanom“ fullscreene, tam funguje. Ak nie, prepni hru na *Borderless*.
- **Myš ovládačom:** ľavá páčka hýbe kurzorom (rýchlosť sa prispôsobí rozlíšeniu), A je klik, B pravé tlačidlo, pravá páčka plynulo scrolluje, RT zrýchľuje. Ukončíš ju tlačidlom ovládacieho centra (rovno sa otvorí) alebo cez View + Menu.
- **Steam overlay a Game Bar** reagujú na krátke stlačenie tlačidla Xbox. KickBack preto predvolene čaká na *podržanie* (Nastavenia → Overlay otvára). Ak chceš úplný pokoj: v Steame *Nastavenia → Ovládač → „Tlačidlo Guide zameria Steam“* vypni, Game Bar vypni v *Nastavenia Windows → Hry → Game Bar*, alebo v KickBacku nastav „Iba View + Menu“.
- Animácia do hudby počúva, čo hrá PC (loopback), takže reaguje na zvuk z predvoleného výstupu. Keď je ticho (pauza, alebo Spotify hrá cez iné zariadenie), animácia sa plynulo prepne do pokojného režimu.
- Spotify bez prepojenia: názov skladby sa číta z okna Spotify. Počas pauzy ho Spotify neukazuje, preto KickBack zobrazí poslednú známu skladbu.
- Hry, ktoré sa spúšťajú cez iný launcher (EA app, Ubisoft Connect), nemusia byť rozpoznané ako ukončené. Vtedy použi ovládacie centrum → KickBack.
- Uspanie PC: ak máš zapnutú hibernáciu, Windows môže namiesto spánku hibernovať.
- Discord ešte nie je napojený.
