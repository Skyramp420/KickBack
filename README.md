# KickBack — od WheresTheApp

Gauč režim pre Windows PC. Konzolový launcher hier ovládaný gamepadom, prepínanie na projektor jedným tlačidlom a overlay namiesto Xbox Game Baru.

## Čo vie (v0.3)

- **Knižnica hier:** Steam (aj s odohraným časom a dátumom poslednej hry), Epic a Xbox / Game Pass. Filtre (Všetko, Obľúbené, Nedávno hrané, podľa obchodu) a zoradenie (naposledy hrané, A–Z, najviac hrané).
- **Artworky:** Steam hry majú obrázky hneď (lokálna cache Steamu alebo Steam CDN). Pre Epic a Xbox hry vlož v Nastaveniach bezplatný kľúč zo [SteamGridDB](https://www.steamgriddb.com/profile/preferences/api).
- **Režim projektora:** jedným tlačidlom (Y, `Ctrl+Alt+P` alebo ikona v lište) prepne obraz na uložené rozloženie projektora a zvuk na zvolené zariadenie. Pri návrate vráti monitory, **pozície ikon na ploche** aj zvuk presne tak, ako boli.
- **Animácie:** živé pozadie s artworkom hry, dýchajúca žiara na vybranej hre, animácia spustenia hry, šetrič obrazovky s hodinami. Všetko sa zastaví, keď okno nie je vidieť, takže počas hrania nežerie GPU.
- **Overlay** (predvolene *podržať* tlačidlo Xbox, alebo View + Menu, prípadne `Ctrl+Alt+O`): čas, ako dlho hráš, GPU/VRAM/CPU/RAM s teplotou, stlmenie mikrofónu, prepnutie projektor/stôl, návrat do KickBacku a ukončenie hry (s potvrdením). Ovládač v ňom ide cez natívny helper, takže funguje aj vtedy, keď Windows nepustí overlayu fokus.
- **Spotify v overlayi:** aktuálna skladba, play/pauza, ďalšia/predošlá (aj skratky X, LB, RB).
- **Skrývanie hier:** v knižnici tlačidlo View (alebo H) skryje hru, napríklad nástroje ako Godot. V Nastaveniach ich vrátiš.
- Steam hry: keď hru zavrieš, KickBack sa sám vráti.
- **Automatické aktualizácie** z GitHub Releases.

## Prvé spustenie

1. Zapoj projektor (ideálne natrvalo, napr. monitory cez DisplayPort a projektor do HDMI).
2. Vo Windows si nastav obraz tak, ako ho chceš na projektore: *Nastavenia → Systém → Obrazovka*, projektor ako jediný displej („Zobraziť iba na 2“), 3840×2160, 60 Hz.
3. V KickBacku choď do **Nastavenia → Uložiť aktuálne rozloženie ako projektor**.
4. Vráť Windows do bežného stolového rozloženia. Odteraz to za teba robí KickBack.
5. Voliteľne nastav **Zvuk v režime projektora** (napr. HDMI výstup projektora alebo slúchadlá).

Tip: sprav si zástupcu `KickBack.exe --projector`, ktorý rovno zapne režim projektora.

## Ovládanie

| Gamepad | Klávesnica | Čo robí |
|---|---|---|
| D-pad / ľavá páčka | šípky | pohyb |
| A | Enter | vybrať / hrať |
| B | Esc | späť |
| Y | Y | projektor ↔ stôl (v knižnici: obľúbená) |
| X | X | zoradenie v knižnici |
| LB / RB | Q / E | prepínanie sekcií |
| podržať Xbox (nastaviteľné) alebo View + Menu | Ctrl+Alt+O | overlay |
| View | H | skryť hru v knižnici |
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

1. Zvýš `version` v `package.json` (napr. `0.3.0`) a commitni.
2. `git tag v0.3.0 && git push --tags`
3. CI overí, že tag sedí s verziou, postaví inštalátor a vydá GitHub Release aj s `latest.yml`.

Nainštalovaný KickBack kontroluje aktualizácie pri štarte a potom každé 4 hodiny. Novú verziu stiahne na pozadí a nainštaluje ju pri zatvorení, alebo hneď z *Nastavenia → Aktualizácie*. Aktualizovať sa vie iba nainštalovaná verzia (Setup), nie spustená z rozbaleného zipu.

## Ako je to postavené

- `main.js`: Electron, okná (launcher na celú obrazovku a priehľadný overlay), IPC, tray, skratky.
- `native/KickBackHelper.cs`: malý natívny proces (C# 5 / .NET Framework). Robí prepínanie displejov cez Windows CCD API (vrátane opravy ID grafickej karty, ktoré sa mení po reštarte), ukladá a obnovuje ikony na ploche, prepína zvukové zariadenia a mikrofón a číta XInput vrátane tlačidla Xbox. S appkou sa rozpráva cez JSON riadky na stdin/stdout.
- `src/main/library/`: Steam (VDF parser), Epic (manifesty), Xbox (Appx + MicrosoftGame.config), SteamGridDB.
- `src/renderer/`: UI bez frameworku, iba HTML/CSS/JS moduly. Téma Čistá (Inter, oranžový akcent, sklo, spring pohyb).

## Známe obmedzenia

- Overlay sa nezobrazí nad hrou v **exkluzívnom** fullscreene. Väčšina moderných hier beží v borderless/„optimalizovanom“ fullscreene, tam funguje. Ak nie, prepni hru na *Borderless*.
- **Steam overlay a Game Bar** reagujú na krátke stlačenie tlačidla Xbox. KickBack preto predvolene čaká na *podržanie* (Nastavenia → Overlay otvára). Ak chceš úplný pokoj: v Steame *Nastavenia → Ovládač → „Tlačidlo Guide zameria Steam“* vypni, Game Bar vypni v *Nastavenia Windows → Hry → Game Bar*, alebo v KickBacku nastav „Iba View + Menu“.
- Spotify: názov skladby sa číta z okna Spotify. Počas pauzy ho Spotify neukazuje, preto KickBack zobrazí poslednú známu skladbu.
- Návrat po zavretí hry funguje automaticky iba pri Steam hrách. Pri ostatných použi overlay → KickBack.
- Ikony na ploche sa vrátia iba vtedy, keď nemáš zapnuté „Automaticky usporiadať ikony“.
- Discord ešte nie je napojený (plán: hlasový kanál cez lokálne RPC, správy cez Jarvis bota).
