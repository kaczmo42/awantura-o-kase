# Teleturnieje Online

Przeglądarkowy hub z grami wzorowanymi na teleturniejach, dla 2–5 graczy. W poczekalni host wybiera tryb:
- 📺 **Familiada**: zgadywanie najpopularniejszych odpowiedzi z ankiety,
- 🎡 **Koło Fortuny**: kręcenie kołem, odkrywanie liter i zgadywanie haseł,
- 💰 **Awantura o kasę**: licytacja o prawo do odpowiedzi na pytanie i zgarnianie puli.

Zasady każdego trybu są opisane w osobnej sekcji niżej. Host tworzy pokój, znajomi dołączają kodem, linkiem albo kodem QR. Nic nie trzeba instalować, wystarczy przeglądarka.

## Uruchomienie

```bash
npm install
npm start          # http://localhost:3000
npm test           # testy logiki gry
```

Żeby zagrać przez sieć lokalną, inni wchodzą na `http://<IP-twojego-komputera>:3000`. Żeby zagrać przez internet, wrzuć projekt na dowolny hosting Node.js (np. Render, Railway, Fly.io) albo wystaw go tunelem (`ngrok http 3000`).

## Publikacja w internecie (darmowo, na Render)

1. Załóż konto na github.com i utwórz nowe repozytorium, np. `familiada-online` (może być prywatne).
2. W repozytorium kliknij **Add file → Upload files** i przeciągnij **zawartość** folderu `familiada` (bez `node_modules`). Kliknij **Commit changes**.
3. Załóż konto na render.com, logując się przez GitHub.
4. Kliknij **New → Blueprint**, wybierz repozytorium i zatwierdź (**Apply**). Render sam odczyta plik `render.yaml`.
   (Możesz też wybrać **New → Web Service**: Build `npm install`, Start `npm start`, plan **Free**.)
5. Po 2–3 minutach dostaniesz adres w stylu `https://familiada-online.onrender.com`. Ten link wysyłasz znajomym.

Każda zmiana wrzucona do repozytorium automatycznie aktualizuje grę.
Darmowy serwer zasypia po 15 minutach bez ruchu. Pierwsze wejście potem trwa około minuty, a w trakcie gry serwer nie zasypia.

## Familiada – zasady

1. **Losowanie kategorii.** Każda kategoria ma 6 odpowiedzi, posortowanych od najczęściej udzielanej. Im wyżej na tablicy, tym więcej punktów.
2. **Zgłoszenie.** Przez 6 sekund gracze klikają „ZGŁASZAM SIĘ” (albo spację). Kolejność zgłoszeń ustala, kto odpowiada pierwszy. Kto się nie zgłosi, odpowiada na końcu.
3. **Pojedynek.** Każdy gracz podaje jedną odpowiedź. Trafienia odkrywają się na tablicy, a ich punkty trafiają do puli. **Kto trafi odpowiedź nr 1, od razu wygrywa pojedynek** i pozostali już nie odpowiadają.
4. **Kontrola.** Kategorię dostaje gracz, którego odpowiedź jest najwyżej na tablicy. Odpowiada dalej, dopóki nie zrobi 3 błędów. Jeśli odkryje całą tablicę, bierze pulę.
5. **Przejęcie.** Po 3 błędach kategoria przechodzi do gracza z drugą najlepszą odpowiedzią z pojedynku, potem do trzeciego itd. Na końcu kolejki są gracze, którzy w pojedynku spudłowali. Każdy ma **jedną** szansę. Pierwsza trafiona odpowiedź zabiera **całą pulę**. Jeśli nikt nie trafi, pulę dostaje gracz, który grał kategorię.
6. **Nikt nie trafił w pojedynku?** Jest druga próba, a jeśli i ona nie wyjdzie, losowana jest nowa kategoria.
7. Za błąd liczy się też: odpowiedź, której nie ma na tablicy, odpowiedź już odkryta oraz koniec czasu.
8. **Mnożniki** (ustawienie w poczekalni): *rosnące*, czyli przedostatnia runda ×2 i ostatnia ×3 (domyślnie), *podwójna ostatnia runda* albo *bez mnożników*.
9. **Finał** (można wyłączyć) grają **dwie osoby z najlepszym wynikiem**, jak w TV:
   - Najpierw lider odpowiada na 5 kategorii na czas (domyślnie 25 s). Może spasować.
   - Potem drugi finalista odpowiada na te same pytania (ma 5 s więcej). **Nie widzi odpowiedzi lidera, ale nie może ich powtórzyć.** Powtórka daje brzęczyk i napis „POWTÓRKA!”, a odpowiedź trzeba podać jeszcze raz, przy czym czas leci dalej.
   - Na koniec odpowiedzi obu finalistów odsłaniają się **naraz, pytanie po pytaniu**. Razem **200 pkt** to wygrana. Wynik finału widać na ekranie końcowym, ale nie zmienia klasyfikacji.

## Paczki kategorii

Host wybiera w poczekalni jedną lub kilka paczek: 📺 Klasyczny (80), 🎄 Święta i zima, 🚗 PRL, 💍 Wesele, 🎮 Gry wideo, ⚽ Sport (po 20) oraz 🦸 Marvel, 🐺 Wiedźmin, 🍿 Seriale, ⚡ Harry Potter (po 15). Razem 240 kategorii. Niektóre kategorie z natury mają mniej niż 6 odpowiedzi (np. 4 domy Hogwartu) i wtedy tablica jest krótsza. Kategorie do rund i finału losowane są z wybranych paczek bez powtórzeń.

## Koło Fortuny – zasady

1. Na tablicy (4 rzędy po 14 pól) jest zakryte hasło, a nad nią kategoria (przysłowie, powiedzenie, miejsce, jedzenie, film…).
2. Gracz w swojej turze może:
   - **zakręcić kołem:** przy kwocie wybiera spółgłoskę, a każde jej wystąpienie dopisuje kwotę do konta rundy. Jeśli litery nie ma, tura przechodzi dalej.
   - **kupić samogłoskę** za 200 zł z konta rundy. Jeśli jej nie ma, tura przechodzi dalej.
   - **odgadnąć hasło:** dobrze, to zgarnia pieniądze z rundy (minimum 500 zł); źle, to tura przechodzi dalej. Polskie znaki i wielkość liter nie mają znaczenia przy odgadywaniu.
3. **BANKRUT** zeruje konto rundy i oddaje turę, a **STOP** tylko oddaje turę.
4. Polskie litery są osobnymi literami (Ą to nie A).
5. Pieniądze z wygranych rund się sumują. Każdą rundę zaczyna kolejny gracz.
6. **Finał** (można wyłączyć): lider dostaje hasło z odkrytymi literami R S T N E, wybiera 3 spółgłoski i 1 samogłoskę, a potem ma 15 sekund na odgadnięcie i może próbować wiele razy. Nagroda to 10 000 zł.

Na komputerze można grać z klawiatury: litery to litery, a spacja kręci kołem. Hasła są w `data/puzzles.json` (118 haseł; każde musi zmieścić się na tablicy 4×14, a test to sprawdza).

## Awantura o kasę – zasady

1. Każdy gracz zaczyna z **5000 zł**.
2. Na początku rundy każdy, kto ma co najmniej 200 zł, wpłaca **200 zł wpisowego** do puli.
3. Losujemy kategorię i zaczyna się **licytacja na żywo**: przebicia +100, +200, +500 i +1000 albo **VA BANQUE** (cała kasa). Wszystkie postawione pieniądze trafiają do puli.
4. Po każdym przebiciu pozostali mają 6 sekund. Na ekranie pojawia się „po raz pierwszy… po raz drugi…”, a potem „SPRZEDANE!”. Jeśli nikt nie jest w stanie przebić, licytacja kończy się od razu.
5. Zwycięzca licytacji dostaje pytanie i **30 sekund** na odpowiedź. Może **kupić podpowiedź**, czyli 4 warianty, za 25% puli (minimum 300 zł). Pieniądze za podpowiedź przepadają.
6. **Dobra odpowiedź** daje całą pulę. **Zła odpowiedź** albo koniec czasu oznacza, że pula przechodzi do następnej rundy (kumulacja).
7. Czasem zamiast pytania jest **CZARNA SKRZYNKA**. Kto ją wylicytuje, dostaje niespodziankę: pustą skrzynkę, 1000, 2500 albo 5000 zł albo całą pulę.
8. **Finał va banque** (można wyłączyć): lider stawia dowolną część swoich pieniędzy na ostatnie pytanie. Dobra odpowiedź podwaja stawkę, zła oznacza, że ją traci.

Odpowiedzi są sprawdzane ostrzej niż w Familiadzie: liczby muszą się zgadzać dokładnie, a „tenis stołowy” to nie „tenis”. Literówki, brak polskich znaków i samo nazwisko („Mickiewicz”) są zaliczane. Pytania są w `data/questions.json` (150 pytań w 10 kategoriach). Każde ma poprawną odpowiedź, aliasy i 3 błędne warianty do podpowiedzi.

## Gracze i host

- Każdy wybiera w poczekalni **avatar emoji**. Dwie osoby nie mogą mieć tego samego.
- Host może **przekazać hosta** (👑) i **usunąć gracza** (✕). Oba przyciski wymagają drugiego kliknięcia jako potwierdzenia. Usunięty gracz nie może wrócić do tego pokoju. Jeśli w trakcie gry zostanie mniej niż 2 graczy, wszyscy wracają do poczekalni.
- Kto wejdzie w trakcie gry, zostaje **widzem**. Widzi tablicę na żywo i automatycznie dołącza jako gracz w następnej grze.

## Oprawa

Plansza „RUNDA X” z kategorią wpisywaną litera po literze, rozkładanie tablicy, obracanie trafionych odpowiedzi, trzęsienie tablicy i wielki czerwony X przy błędzie, napisy „NAJLEPSZA ODPOWIEDŹ!” i „PRZEJĘCIE!”, nabijanie punktów, konfetti po rundzie i na koniec gry.
Dźwięki są generowane w przeglądarce (Web Audio), więc nie ma plików mp3: dzwonek przy trafieniu, brzęczyk przy błędzie, werbel przy przejęciu, fanfary, tykanie ostatnich 5 sekund. Przycisk 🔊 w prawym dolnym rogu wycisza grę.

**Muzyka w tle** (🎵) to trzy oryginalne, zapętlone utwory generowane w przeglądarce: luźny groove w poczekalni, cichy podkład w trakcie rundy i napięty utwór w finale. Przy zmianie etapu przechodzą płynnie jeden w drugi i ściszają się, gdy mówi prowadzący. Tak jak głos, domyślnie grają tylko u hosta.

**Głos prowadzącego** (🗣️) korzysta z syntezy mowy w przeglądarce po polsku. Zapowiada rundy i kategorie, komentuje odpowiedzi („Jest!”, „Nie ma takiej odpowiedzi!”), przejęcia i finał. Domyślnie mówi tylko u hosta, żeby przy grze w jednym pokoju nie gadało kilka telefonów naraz. Każdy może go włączyć lub wyłączyć u siebie. Brzmienie głosu zależy od systemu: najlepiej wypada w Chrome i Edge.

## Struktura

```
server.js              serwer HTTP + Socket.io, pokoje, kody, kod QR (/qr/KOD)
game.js                pokój, poczekalnia i logika Familiady (klasa Room), niezależne od sieci
wheel.js               logika Koła Fortuny (klasa WheelGame)
awantura.js            logika Awantury o kasę (klasa AuctionGame)
quizcheck.js           sprawdzanie odpowiedzi w quizach
data/questions.json    pytania do Awantury o kasę
data/puzzles.json      hasła do Koła Fortuny
matcher.js             dopasowywanie odpowiedzi: wielkość liter, polskie znaki, literówki, aliasy
data/packs.json        paczki kategorii (każda: id, nazwa, emoji, lista kategorii)
public/fonts/          czcionki Rubik i VT323 (licencja SIL OFL), bez zależności od Google Fonts
public/                klient: index.html, style.css, app.js, sound.js (dźwięki), fx.js (efekty), voice.js (głos prowadzącego), music.js (muzyka), wheel-ui.js (ekran Koła Fortuny), aw-ui.js (ekran Awantury)
test/                  testy logiki obu trybów (npm test)
```

## Dodawanie kategorii

Dopisz kategorię do wybranej paczki w `data/packs.json` (do tablicy `categories`). Możesz też dodać całą nową paczkę: `{ "id": "moja", "name": "Moja paczka", "emoji": "⭐", "categories": [...] }`. Format kategorii:

```json
{ "name": "Coś, co jest w piórniku", "answers": [
  { "text": "Długopis", "points": 30, "aliases": ["dlugopisy"] },
  { "text": "Ołówek",   "points": 25, "aliases": [] }
]}
```

`aliases` to inne nazwy tej samej odpowiedzi (synonimy, skróty). Polskich znaków nie trzeba w nich powtarzać, bo „maslo” i „masło” są traktowane tak samo.

Gra sama radzi sobie z:
- **literówkami:** „mlelo” = „Mleko” (pierwsza litera musi się zgadzać),
- **odmianą i innymi formami słów:** „wychodzić z psem” = „Wyprowadzanie psa”, „podnoszenie ciężarów” = „Dźwiga ciężary”, „mycie zębów” = „Myję zęby”. Liczy się kluczowe słowo odpowiedzi, czyli zwykle ostatnie,
- **dopiskami:** „żółty ser” = „Ser”.

Nie zalicza natomiast:
- **wyliczanek:** „mleko masło jajka”, „kawa i prysznic”,
- **zaprzeczeń:** „nie śpię” to nie „Śpię”,
- **innych rzeczy z tym samym czasownikiem:** „piję herbatę” to nie „Piję kawę”.

> Punkty w startowych kategoriach są **szacunkowe**, a nie z prawdziwej ankiety. Po rozgrywkach możesz je poprawiać. Najprościej zbierać odpowiedzi graczy i co jakiś czas przeliczać ranking.

## Pomysły na dalszy rozwój

- Ekran „TV”: osobny widok samej tablicy na duży ekran (jak w grze dla par).
- Generowanie kategorii przez AI albo z ankiet wypełnianych przez graczy.
- Dźwięki (gong przy błędzie, dzwonek przy trafieniu).
- Runda finałowa jak w prawdziwej Familiadzie (5 pytań, 200 pkt).
- Panel hosta do zatwierdzania spornych odpowiedzi („Uznaj”).
