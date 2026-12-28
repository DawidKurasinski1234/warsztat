# Warsztat

Aplikacja na iPhone'a do prowadzenia warsztatu: kalendarz, zlecenia, wyjazdy, faktury i podsumowanie miesiąca.
W tym repozytorium jest tylko kod. Dane klientów, faktury i klucze zostają na telefonie.

## 1. Adres aplikacji

Aplikacja działa pod adresem https://dawidkurasinski1234.github.io/warsztat/ (GitHub Pages).
Nie zmieniaj nazwy repozytorium ani konta: dane w telefonie są przypisane do adresu, więc po jego zmianie aplikacja będzie pusta.

## 2. Zainstaluj na iPhonie

1. Otwórz adres w Safari.
2. Dotknij Udostępnij, a potem „Do ekranu początkowego”.
3. Od teraz używaj tylko ikony. Dane wpisane w Safari i w ikonie są osobne.
4. Przy pierwszym otwarciu z ikony pojawi się okno, w którym podłączysz Kalendarz Google i klucz Gemini (punkty 3 i 4).
   Możesz dotknąć „Później” i zrobić to w ustawieniach.

## 3. Połącz z Kalendarzem Google

1. Wejdź na https://console.cloud.google.com i utwórz projekt, na przykład „Warsztat”.
2. Wyszukaj „Google Calendar API” i włącz je.
3. Otwórz „Google Auth Platform”, uzupełnij nazwę aplikacji i swój e-mail, wybierz odbiorców „External” (zewnętrzni).
4. W zakładce „Audience” dodaj swój adres Gmail jako użytkownika testowego.
5. W zakładce „Clients” utwórz klienta typu „Web application”.
   W „Authorized redirect URIs” wklej adres pokazany w oknie pierwszego uruchomienia i w ustawieniach aplikacji, razem z ukośnikiem na końcu.
6. Skopiuj identyfikator klienta (kończy się na `.apps.googleusercontent.com`), wklej go w aplikacji i dotknij „Zatwierdź”
   (w ustawieniach: „Zaloguj do Google”). Google ostrzeże, że aplikacja jest niezweryfikowana. To Twoja własna aplikacja, więc możesz przejść dalej.
7. Zainstaluj na iPhonie aplikację Kalendarz Google i zezwól jej na powiadomienia. To ona pokaże przypomnienia.

Dobrze wiedzieć:
- Logowanie do Google jest ważne godzinę. Potem nad kalendarzem pojawi się pasek „Do wysłania do Google”; dotknij go, żeby wysłać zaległe zlecenia.
- Zlecenia idą tylko z aplikacji do Google. Zmiany zrobione w Kalendarzu Google nie wracają do aplikacji.
- Dzwonek przy zleceniu ustawia osobne przypomnienie. Trafia ono do Google jako krótkie wydarzenie i o wybranej godzinie pokazuje powiadomienie na telefonie.

## 4. Włącz odczyt faktur (Gemini, za darmo)

1. Wejdź na https://aistudio.google.com/apikey i zaloguj się kontem Google.
2. Utwórz klucz API. **Nie włączaj płatności** w tym projekcie: bez nich działa tylko darmowy limit i nic nie zapłacisz.
3. Wklej klucz w oknie pierwszego uruchomienia albo w ustawieniach aplikacji na telefonie. Nie wysyłaj go nikomu. Nowy klucz zaczyna działać po około minucie.

Dobrze wiedzieć:
- Google ogranicza liczbę darmowych odczytów na dobę. Aktualny limit zobaczysz w Google AI Studio.
  Po jego wykorzystaniu zapisz fakturę ze zdjęciem i odczytaj ją później.
- Darmowy klucz jest do Twojego użytku. Regulamin Google wymaga płatnej wersji, gdy udostępniasz aplikację innym osobom w Unii Europejskiej.
- Bez klucza też można robić zdjęcia i PDF, a pozycje wpisywać ręcznie.

## 5. Rób kopie

Wszystkie dane są tylko w telefonie. Usunięcie ikony aplikacji kasuje je.
W ustawieniach dotknij „Zapisz kopię” i wybierz iCloud Drive, najlepiej co tydzień. Klucz Gemini nie trafia do kopii.

## Zmiany w aplikacji

Po zmianie plików zwiększ numer w pliku `sw.js` (na przykład `warsztat-16` na `warsztat-17`) i wyślij zmiany na GitHuba.
Strona odświeży się po minucie lub dwóch, a nowa wersja włączy się po zamknięciu i ponownym otwarciu aplikacji.
