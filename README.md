# Kalendarz 3-3-3

Przewodnik na pierwsze 3 dni, 3 tygodnie i 3 miesiące po adopcji psa ze schroniska.
PWA bez serwera, kont i analityki. Dane zostają w przeglądarce na telefonie.

## Pliki

| Plik | Co zawiera |
|---|---|
| `karty.md` | **Cała treść kart** ze źródłami. Ten plik można dać do przeczytania osobie ze schroniska. |
| `index.html`, `css/`, `js/` | Aplikacja |
| `sw.js` | Działanie offline |
| `manifest.webmanifest`, `icons/` | Ikona i instalacja na ekranie głównym (opcjonalna) |

## Publikacja na GitHub Pages

1. Wrzuć wszystkie pliki do repozytorium (w głównym katalogu, razem z `.nojekyll`).
2. Settings → Pages → Source: *Deploy from a branch*, gałąź `main`, katalog `/ (root)`.
3. Adres będzie mieć postać `https://<użytkownik>.github.io/<repozytorium>/`.
4. Z tego adresu zrób kod QR. Aplikacja otwiera się od razu w przeglądarce, bez instalacji.

## Zmiana treści kart

- Edytuj `karty.md`. Zasady formatu są opisane na górze pliku.
- Po każdej zmianie plików podbij `VERSION` w `sw.js` (np. `v1` → `v2`).
  Telefony pobiorą nową wersję przy kolejnym otwarciu (zmiana jest widoczna od następnego uruchomienia).

## Dane

- Imię psa, data i godzina przypomnienia: `localStorage`.
- Pierwsze razy ze zdjęciami (pomniejszonymi do 1280 px): IndexedDB.
- Eksport/import: jeden plik JSON, zdjęcia zapisane w nim jako `data:` URL.
- Przypomnienie: plik `.ics` z osobnym wydarzeniem na każdy dzień do dnia 90.

## Test lokalny

Aplikacja potrzebuje serwera HTTP (moduły JS i service worker nie działają z `file://`).
Dowolny serwer statyczny wystarczy, np. `npx serve` albo `python -m http.server`.
